/**
 * Online play. Every change to a match goes through these callables — clients
 * can read the matches they play in but never write them — so the server is
 * the referee: it checks turns, replays the move list with the same engine the
 * app uses (src/chess.ts, copied from the app at build time) and decides when
 * a game is over.
 *
 * Realtime Database layout:
 *
 *   matches/{id}                    the game itself (players, moves, result)
 *   invites/{code}                  short code → match, for shareable links
 *   queue/{uid}                     players waiting for a random opponent
 *   usernames/{lowercase}           → uid, for finding players by name
 *   profiles/{uid}                  public card: username, photo, rating
 *   users/{uid}/activeMatches/{id}  the player's open games, for the lobby
 *   users/{uid}/inbox/{id}          invitations addressed to the player
 *   users/{uid}/matchFound          set when the queue pairs the player
 *   users/{uid}/games/{id}          finished online games join the history
 */
import * as admin from "firebase-admin";
import { CallableRequest, HttpsError, onCall } from "firebase-functions/v2/https";
import * as logger from "firebase-functions/logger";

import {
  applyMove,
  findLegalMove,
  getStatus,
  PieceColor,
  PieceType,
  PlayedMove,
  replayMoves,
} from "./chess";
import { awardPoints, onlinePoints, renameOnScoreboard } from "./scoreboard";

const db = () => admin.database();

const DEFAULT_RATING = 1200;
const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** Queue entries older than this are treated as gone (app closed mid-search). */
const QUEUE_STALE_MS = 2 * 60 * 1000;
/** Widest rating gap the queue will pair across. */
const QUEUE_RATING_GAP = 400;
const USERNAME_RE = /^[a-zA-Z0-9_]{3,20}$/;
// No 0/O or 1/I/L, so a code read aloud or typed by hand comes out right.
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

type MatchStatus = "waiting" | "active" | "finished" | "cancelled";
type Winner = PieceColor | "draw";

interface PlayerInfo {
  name: string;
  photoURL: string | null;
  rating: number;
  guest: boolean;
}

interface MatchRecord {
  id: string;
  /** Invite code while waiting; removed once the match starts. */
  code?: string;
  white?: string;
  black?: string;
  host: string;
  /** Set for in-app invites: only this player may accept. */
  invitee?: string;
  inviteeName?: string;
  players: Record<string, PlayerInfo>;
  status: MatchStatus;
  moves?: PlayedMove[];
  result?: string;
  winner?: Winner;
  source: "link" | "invite" | "queue";
  createdAt: number;
  startedAt?: number;
  updatedAt: number;
  finishedAt?: number;
}

interface Caller {
  uid: string;
  guest: boolean;
}

function caller(request: CallableRequest): Caller {
  if (!request.auth) throw new HttpsError("unauthenticated", "Sign in to play online.");
  const provider = request.auth.token.firebase?.sign_in_provider;
  return { uid: request.auth.uid, guest: provider === "anonymous" };
}

function requireAccount(c: Caller) {
  if (c.guest) {
    throw new HttpsError(
      "failed-precondition",
      "Create an account (it's free) to find opponents and invite players.",
    );
  }
}

/** Public card for a player, from their profile or, failing that, auth. */
async function playerInfo(uid: string, guest: boolean): Promise<PlayerInfo> {
  const [profileSnap, user] = await Promise.all([
    db().ref(`profiles/${uid}`).get(),
    admin.auth().getUser(uid).catch(() => null),
  ]);
  const profile = profileSnap.val() as {
    username?: string;
    rating?: number;
    photoURL?: string;
  } | null;
  return {
    name: profile?.username ?? user?.displayName ?? (guest ? "Guest" : "Player"),
    photoURL: profile?.photoURL ?? user?.photoURL ?? null,
    rating: profile?.rating ?? DEFAULT_RATING,
    guest,
  };
}

const other = (c: PieceColor): PieceColor => (c === "w" ? "b" : "w");
const colorOf = (m: MatchRecord, uid: string): PieceColor | null =>
  m.white === uid ? "w" : m.black === uid ? "b" : null;
const uidOf = (m: MatchRecord, color: PieceColor) => (color === "w" ? m.white : m.black);

function randomCode(length = 6): string {
  let code = "";
  for (let i = 0; i < length; i++) {
    code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
  return code;
}

/**
 * Run a transaction on one match. `update` returns the new record, or a
 * string explaining why the change is refused; the refusal becomes the
 * callable's error. Resolves the committed record.
 */
async function updateMatch(
  matchId: string,
  update: (m: MatchRecord) => MatchRecord | string,
): Promise<MatchRecord> {
  let refusal = null as string | null;
  const result = await db()
    .ref(`matches/${matchId}`)
    .transaction((current: MatchRecord | null) => {
      // The first pass may see an empty local cache; returning null lets the
      // server's copy come back for a second pass.
      if (current === null) return null;
      refusal = null;
      const next = update(current);
      if (typeof next === "string") {
        refusal = next;
        return undefined; // abort
      }
      return next;
    });
  if (refusal) throw new HttpsError("failed-precondition", refusal);
  const match = result.snapshot.val() as MatchRecord | null;
  if (!match) throw new HttpsError("not-found", "That game no longer exists.");
  return match;
}

/** A lobby row for `uid` describing `match`. */
function lobbyEntry(match: MatchRecord, uid: string) {
  const color = colorOf(match, uid);
  const opponentUid = color ? uidOf(match, other(color)) : undefined;
  const moves = match.moves?.length ?? 0;
  return {
    status: match.status,
    color: color ?? null,
    opponentName: opponentUid
      ? match.players[opponentUid]?.name ?? null
      : match.inviteeName ?? null,
    yourTurn: match.status === "active" && color === (moves % 2 === 0 ? "w" : "b"),
    updatedAt: match.updatedAt,
  };
}

async function writeLobby(match: MatchRecord) {
  const updates: Record<string, unknown> = {};
  for (const uid of [match.white, match.black]) {
    if (uid) updates[`users/${uid}/activeMatches/${match.id}`] = lobbyEntry(match, uid);
  }
  if (Object.keys(updates).length) await db().ref().update(updates);
}

// ---------------------------------------------------------------------------
// Push notifications (Android, via FCM). Tokens are saved by the app at
// users/{uid}/pushToken. A failed push never fails the action that caused it.
// ---------------------------------------------------------------------------

async function push(uid: string, title: string, body: string, data: Record<string, string>) {
  try {
    const token = (await db().ref(`users/${uid}/pushToken`).get()).val() as string | null;
    if (!token) return;
    await admin.messaging().send({
      token,
      notification: { title, body },
      data,
      android: { priority: "high", notification: { channelId: "default" } },
    });
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === "messaging/registration-token-not-registered") {
      await db().ref(`users/${uid}/pushToken`).remove();
    } else {
      logger.warn(`push to ${uid} failed`, e);
    }
  }
}

// ---------------------------------------------------------------------------
// Profiles
// ---------------------------------------------------------------------------

/** Claim a unique username, releasing the player's previous one. */
export const setUsername = onCall(async (request) => {
  const c = caller(request);
  requireAccount(c);
  const username = String(request.data?.username ?? "").trim();
  if (!USERNAME_RE.test(username)) {
    throw new HttpsError(
      "invalid-argument",
      "Use 3–20 letters, numbers or underscores.",
    );
  }
  const key = username.toLowerCase();

  const claim = await db()
    .ref(`usernames/${key}`)
    .transaction((current: string | null) =>
      current === null || current === c.uid ? c.uid : undefined,
    );
  if (!claim.committed) throw new HttpsError("already-exists", "That username is taken.");

  const previous = (await db().ref(`profiles/${c.uid}/username`).get()).val() as string | null;
  const info = await playerInfo(c.uid, false);
  const updates: Record<string, unknown> = {
    [`profiles/${c.uid}/username`]: username,
    [`profiles/${c.uid}/photoURL`]: info.photoURL,
    [`profiles/${c.uid}/rating`]: info.rating,
  };
  if (previous && previous.toLowerCase() !== key) {
    updates[`usernames/${previous.toLowerCase()}`] = null;
  }
  await db().ref().update(updates);
  if (previous !== username) await renameOnScoreboard(c.uid, username);
  return { username };
});

// ---------------------------------------------------------------------------
// Invitations — by link (anyone with the code) or in-app (one named player)
// ---------------------------------------------------------------------------

export const createInvite = onCall(async (request) => {
  const c = caller(request);
  const toUsername = request.data?.toUsername as string | undefined;
  const choice = request.data?.color as "w" | "b" | "random" | undefined;

  let invitee: string | undefined;
  let inviteeName: string | undefined;
  if (toUsername) {
    requireAccount(c);
    const found = (await db().ref(`usernames/${toUsername.trim().toLowerCase()}`).get())
      .val() as string | null;
    if (!found) throw new HttpsError("not-found", `No player is called ${toUsername}.`);
    if (found === c.uid) throw new HttpsError("invalid-argument", "You can't invite yourself.");
    invitee = found;
    inviteeName = (await playerInfo(found, false)).name;
  }

  const hostColor: PieceColor =
    choice === "w" || choice === "b" ? choice : Math.random() < 0.5 ? "w" : "b";
  const host = await playerInfo(c.uid, c.guest);
  const now = Date.now();
  const id = db().ref("matches").push().key!;

  // Reserve a code nobody holds (collisions are rare; retry a few times).
  let code = "";
  for (let attempt = 0; attempt < 5 && !code; attempt++) {
    const candidate = randomCode();
    const reserved = await db()
      .ref(`invites/${candidate}`)
      .transaction((current) => (current === null ? { matchId: id } : undefined));
    if (reserved.committed) code = candidate;
  }
  if (!code) throw new HttpsError("unavailable", "Couldn't create an invite. Try again.");

  const match: MatchRecord = {
    id,
    code,
    host: c.uid,
    ...(invitee ? { invitee, inviteeName } : {}),
    [hostColor === "w" ? "white" : "black"]: c.uid,
    players: { [c.uid]: host },
    status: "waiting",
    source: invitee ? "invite" : "link",
    createdAt: now,
    updatedAt: now,
  };
  const updates: Record<string, unknown> = {
    [`matches/${id}`]: match,
    [`invites/${code}`]: {
      matchId: id,
      from: c.uid,
      fromName: host.name,
      hostColor,
      createdAt: now,
      expiresAt: now + INVITE_TTL_MS,
    },
    [`users/${c.uid}/activeMatches/${id}`]: lobbyEntry(match, c.uid),
  };
  if (invitee) {
    updates[`users/${invitee}/inbox/${id}`] = {
      code,
      from: c.uid,
      fromName: host.name,
      fromPhotoURL: host.photoURL,
      createdAt: now,
    };
  }
  await db().ref().update(updates);

  if (invitee) {
    await push(invitee, "New challenge", `${host.name} invited you to a game of chess.`, {
      type: "invite",
      matchId: id,
    });
  }
  return { matchId: id, code };
});

export const acceptInvite = onCall(async (request) => {
  const c = caller(request);
  const code = String(request.data?.code ?? "").toUpperCase();
  const invite = (await db().ref(`invites/${code}`).get()).val() as {
    matchId: string;
    expiresAt?: number;
  } | null;
  if (!invite?.expiresAt) {
    throw new HttpsError("not-found", "This invite has expired or was already used.");
  }
  if (invite.expiresAt < Date.now()) {
    await db().ref(`invites/${code}`).remove();
    throw new HttpsError("not-found", "This invite has expired.");
  }

  const me = await playerInfo(c.uid, c.guest);
  const now = Date.now();
  const match = await updateMatch(invite.matchId, (m) => {
    if (m.status !== "waiting") return "This game has already started or was cancelled.";
    if (m.host === c.uid) return "Send this invite to a friend — you're already in the game.";
    if (m.invitee && m.invitee !== c.uid) return "This invite was sent to another player.";
    const seat = m.white ? "black" : "white";
    // The code has done its job; drop it (the database rejects `undefined`).
    const { code: _used, ...rest } = m;
    return {
      ...rest,
      [seat]: c.uid,
      players: { ...m.players, [c.uid]: me },
      status: "active",
      startedAt: now,
      updatedAt: now,
    };
  });

  await db().ref().update({
    [`invites/${code}`]: null,
    [`users/${c.uid}/inbox/${match.id}`]: null,
  });
  await writeLobby(match);

  const hostColor = colorOf(match, match.host);
  await push(
    match.host,
    `${me.name} accepted`,
    hostColor === "w" ? "Your game has started — it's your move." : "Your game has started.",
    { type: "match", matchId: match.id },
  );
  return { matchId: match.id };
});

/** Close a game that never started, from either side of the invite. */
async function closeWaiting(matchId: string, uid: string, as: "host" | "invitee") {
  const match = await updateMatch(matchId, (m) => {
    if (m.status !== "waiting") return "This game has already started.";
    if (as === "host" && m.host !== uid) return "Only the player who invited can cancel.";
    if (as === "invitee" && m.invitee !== uid) return "This invite isn't for you.";
    return { ...m, status: "cancelled", updatedAt: Date.now() };
  });
  const updates: Record<string, unknown> = {
    [`users/${match.host}/activeMatches/${matchId}`]: null,
  };
  if (match.code) updates[`invites/${match.code}`] = null;
  if (match.invitee) updates[`users/${match.invitee}/inbox/${matchId}`] = null;
  await db().ref().update(updates);
}

export const cancelInvite = onCall(async (request) => {
  const c = caller(request);
  await closeWaiting(String(request.data?.matchId), c.uid, "host");
  return { ok: true };
});

export const declineInvite = onCall(async (request) => {
  const c = caller(request);
  await closeWaiting(String(request.data?.matchId), c.uid, "invitee");
  return { ok: true };
});

// ---------------------------------------------------------------------------
// Playing
// ---------------------------------------------------------------------------

const PROMOTIONS: PieceType[] = ["q", "r", "b", "n"];

export const makeMove = onCall(async (request) => {
  const c = caller(request);
  const matchId = String(request.data?.matchId);
  const from = Number(request.data?.from);
  const to = Number(request.data?.to);
  const promotion = request.data?.promotion as PieceType | undefined;
  if (
    !Number.isInteger(from) || !Number.isInteger(to) ||
    from < 0 || from > 63 || to < 0 || to > 63 ||
    (promotion !== undefined && !PROMOTIONS.includes(promotion))
  ) {
    throw new HttpsError("invalid-argument", "That isn't a move.");
  }
  const played: PlayedMove = promotion ? { from, to, promotion } : { from, to };

  const match = await updateMatch(matchId, (m) => {
    if (m.status !== "active") return "This game is over.";
    const color = colorOf(m, c.uid);
    if (!color) return "You're not playing in this game.";
    const moves = m.moves ?? [];
    if (color !== (moves.length % 2 === 0 ? "w" : "b")) return "It's not your turn.";

    const steps = replayMoves(moves);
    if (steps.length - 1 !== moves.length) return "This game's moves are corrupt.";
    const before = steps[steps.length - 1].state;
    const move = findLegalMove(before, played);
    if (!move) return "That move isn't legal.";

    const after = applyMove(before, move);
    const status = getStatus(after, [...steps.map((s) => s.state), after]);
    const now = Date.now();
    const next: MatchRecord = { ...m, moves: [...moves, played], updatedAt: now };
    if (status !== "playing" && status !== "check") {
      next.status = "finished";
      next.result = status;
      next.winner = status === "checkmate" ? color : "draw";
      next.finishedAt = now;
    }
    return next;
  });

  if (match.status === "finished") {
    await finish(match, c.uid);
  } else {
    await writeLobby(match);
    const opponent = uidOf(match, other(colorOf(match, c.uid)!));
    if (opponent) {
      await push(opponent, "Your move", `${match.players[c.uid]?.name ?? "Your opponent"} moved.`, {
        type: "match",
        matchId: match.id,
      });
    }
  }
  return { ok: true };
});

export const resign = onCall(async (request) => {
  const c = caller(request);
  const match = await updateMatch(String(request.data?.matchId), (m) => {
    if (m.status !== "active") return "This game is over.";
    const color = colorOf(m, c.uid);
    if (!color) return "You're not playing in this game.";
    const now = Date.now();
    return {
      ...m,
      status: "finished",
      result: "resignation",
      winner: other(color),
      finishedAt: now,
      updatedAt: now,
    };
  });
  await finish(match, c.uid);
  return { ok: true };
});

/** Expected score of `a` against `b`, and the standard Elo update. */
function elo(a: number, b: number, score: number, k = 32) {
  const expected = 1 / (1 + 10 ** ((b - a) / 400));
  return Math.round(a + k * (score - expected));
}

/**
 * A game just ended: move it from both lobbies into both histories, adjust
 * ratings when both players have accounts, and tell the other player.
 */
async function finish(match: MatchRecord, actor: string) {
  const white = match.white!;
  const black = match.black!;
  const updates: Record<string, unknown> = {
    [`users/${white}/activeMatches/${match.id}`]: null,
    [`users/${black}/activeMatches/${match.id}`]: null,
  };

  const start = match.startedAt ?? match.createdAt;
  for (const [uid, color, opp] of [
    [white, "w", black],
    [black, "b", white],
  ] as const) {
    updates[`users/${uid}/games/${match.id}`] = {
      id: match.id,
      result: match.result,
      moves: match.moves ?? [],
      humanColor: color,
      difficulty: 0,
      elapsed: Math.max(0, Math.round(((match.finishedAt ?? Date.now()) - start) / 1000)),
      createdAt: start,
      opponent: { uid: opp, name: match.players[opp]?.name ?? "Player" },
      // A draw is stored as null, which the database drops; the app reads a
      // missing winner on an online game as a draw.
      winner: match.winner === "draw" ? null : match.winner,
    };
  }

  const pw = match.players[white];
  const pb = match.players[black];
  if (pw && pb && !pw.guest && !pb.guest) {
    const scoreW = match.winner === "w" ? 1 : match.winner === "b" ? 0 : 0.5;
    updates[`profiles/${white}/rating`] = elo(pw.rating, pb.rating, scoreW);
    updates[`profiles/${black}/rating`] = elo(pb.rating, pw.rating, 1 - scoreW);
  }
  await db().ref().update(updates);

  const finishedAt = match.finishedAt ?? Date.now();
  await Promise.all(
    ([
      [white, "w"],
      [black, "b"],
    ] as const).map(([uid, color]) =>
      awardPoints(uid, match.id, onlinePoints(match.winner, color), finishedAt).catch((e) =>
        logger.error(`Could not score match ${match.id} for ${uid}`, e),
      ),
    ),
  );

  const notify = actor === white ? black : white;
  const notifyColor: PieceColor = notify === white ? "w" : "b";
  const outcome =
    match.winner === "draw"
      ? "It's a draw."
      : match.winner === notifyColor
        ? match.result === "resignation"
          ? `${match.players[actor]?.name ?? "Your opponent"} resigned — you win!`
          : "Checkmate — you win!"
        : "Checkmate — you lost. Review the game to see what went wrong.";
  await push(notify, "Game over", outcome, { type: "review", matchId: match.id });
}

// ---------------------------------------------------------------------------
// Matchmaking queue
// ---------------------------------------------------------------------------

interface QueueEntry {
  rating: number;
  joinedAt: number;
}

/**
 * Join the queue. If a compatible player is already waiting, the two are
 * paired at once and the match id comes back; otherwise the caller waits and
 * learns of the pairing through users/{uid}/matchFound. Clients re-join every
 * minute while searching, which keeps their entry fresh.
 */
export const joinQueue = onCall(async (request) => {
  const c = caller(request);
  requireAccount(c);
  const me = await playerInfo(c.uid, false);
  const now = Date.now();

  let opponent = null as string | null;
  await db()
    .ref("queue")
    .transaction((current: Record<string, QueueEntry> | null) => {
      const queue = { ...(current ?? {}) };
      opponent = null;
      delete queue[c.uid];
      let bestGap = Infinity;
      for (const [uid, entry] of Object.entries(queue)) {
        if (entry.joinedAt < now - QUEUE_STALE_MS) {
          delete queue[uid];
          continue;
        }
        const gap = Math.abs(entry.rating - me.rating);
        if (gap <= QUEUE_RATING_GAP && gap < bestGap) {
          bestGap = gap;
          opponent = uid;
        }
      }
      if (opponent) delete queue[opponent];
      else queue[c.uid] = { rating: me.rating, joinedAt: now };
      return queue;
    });

  if (!opponent) return { matchId: null };
  const opp: string = opponent;

  const them = await playerInfo(opp, false);
  const meWhite = Math.random() < 0.5;
  const id = db().ref("matches").push().key!;
  const match: MatchRecord = {
    id,
    host: opp,
    white: meWhite ? c.uid : opp,
    black: meWhite ? opp : c.uid,
    players: { [c.uid]: me, [opp]: them },
    status: "active",
    source: "queue",
    createdAt: now,
    startedAt: now,
    updatedAt: now,
  };
  await db().ref().update({
    [`matches/${id}`]: match,
    [`users/${opp}/matchFound`]: { matchId: id, at: now },
  });
  await writeLobby(match);
  await push(opp, "Opponent found", `You're playing ${me.name}.`, {
    type: "match",
    matchId: id,
  });
  return { matchId: id };
});

/** Remove every trace of a deleted account from the online data. */
export async function cleanUpOnlineData(uid: string) {
  const username = (await db().ref(`profiles/${uid}/username`).get()).val() as string | null;
  const updates: Record<string, unknown> = {
    [`profiles/${uid}`]: null,
    [`queue/${uid}`]: null,
  };
  if (username) updates[`usernames/${username.toLowerCase()}`] = null;
  await db().ref().update(updates);
}
