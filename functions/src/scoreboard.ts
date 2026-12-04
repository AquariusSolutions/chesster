/**
 * Scoreboard. Every finished game earns points, and the server adds them to
 * the player's total for the current week, month, year and all time.
 *
 *   leaderboard/{period}/{bucket}/{uid}  { score, games, name, photoURL, updatedAt }
 *   scoreAwards/{uid}/{gameId}           { points, at } — each game scores once
 *
 * Games against the computer are written by the app, so they are scored by a
 * database trigger that replays the move list and only accepts a legal game
 * whose recorded result matches the final position. Online games are scored
 * by the online referee when they finish (see finish() in online.ts). Guests
 * (anonymous accounts) don't appear on the scoreboard.
 */
import * as admin from "firebase-admin";
import { onValueWritten } from "firebase-functions/v2/database";
import * as logger from "firebase-functions/logger";

import { getStatus, PieceColor, PlayedMove, replayMoves } from "./chess";
import { PERIODS, periodKey, periodKeys } from "./periods";

const db = () => admin.database();

type Outcome = "win" | "draw" | "loss";

/** Levels 1–10; older games stored a named difficulty. */
const LEGACY_LEVELS: Record<string, number> = { easy: 2, medium: 5, hard: 9 };
function level(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.min(10, Math.max(1, Math.round(value)));
  }
  if (typeof value === "string" && value in LEGACY_LEVELS) return LEGACY_LEVELS[value];
  return 5;
}

/**
 * Points for a game against the computer — the same per-game points the app's
 * Chess IQ uses: a win is worth 55 (level 1) to 100 (level 10), a draw half
 * that, and a loss a little for the strength faced.
 */
export function botPoints(difficulty: unknown, outcome: Outcome): number {
  const strength = level(difficulty) / 10;
  switch (outcome) {
    case "win":
      return Math.round(50 + 50 * strength);
    case "draw":
      return Math.round(25 + 25 * strength);
    case "loss":
      return Math.round(20 * strength);
  }
}

/** Points for an online game: beating a person is worth a top-level win. */
export function onlinePoints(winner: PieceColor | "draw" | undefined, color: PieceColor) {
  if (!winner || winner === "draw") return 50;
  return winner === color ? 100 : 10;
}

/**
 * Add a finished game's points to the player's boards. Idempotent per game:
 * the award is claimed first, so a retried trigger or a rewritten game never
 * counts twice.
 */
export async function awardPoints(uid: string, gameId: string, points: number, at: number) {
  const user = await admin.auth().getUser(uid).catch(() => null);
  // Anonymous guests have no linked provider; deleted users have no record.
  if (!user || user.providerData.length === 0) return;

  const claim = await db()
    .ref(`scoreAwards/${uid}/${gameId}`)
    .transaction((current) => (current === null ? { points, at } : undefined));
  if (!claim.committed) return;

  const profile = (await db().ref(`profiles/${uid}`).get()).val() as {
    username?: string;
    photoURL?: string;
  } | null;
  const name = profile?.username ?? user.displayName ?? "Player";
  const photoURL = profile?.photoURL ?? user.photoURL ?? null;

  const keys = periodKeys(at);
  const updates: Record<string, unknown> = {};
  for (const period of PERIODS) {
    const base = `leaderboard/${period}/${keys[period]}/${uid}`;
    updates[`${base}/score`] = admin.database.ServerValue.increment(points);
    updates[`${base}/games`] = admin.database.ServerValue.increment(1);
    updates[`${base}/name`] = name;
    updates[`${base}/photoURL`] = photoURL;
    updates[`${base}/updatedAt`] = at;
  }
  await db().ref().update(updates);
}

/** Show a new username on the boards the player is on right now. */
export async function renameOnScoreboard(uid: string, name: string) {
  const keys = periodKeys(Date.now());
  const updates: Record<string, unknown> = {};
  await Promise.all(
    PERIODS.map(async (period) => {
      const path = `leaderboard/${period}/${keys[period]}/${uid}`;
      if ((await db().ref(`${path}/score`).get()).exists()) {
        updates[`${path}/name`] = name;
      }
    }),
  );
  if (Object.keys(updates).length) await db().ref().update(updates);
}

/** Remove a deleted account from every board it scored on. */
export async function cleanUpScores(uid: string) {
  const awards = (await db().ref(`scoreAwards/${uid}`).get()).val() as Record<
    string,
    { at: number }
  > | null;
  const updates: Record<string, unknown> = { [`scoreAwards/${uid}`]: null };
  for (const award of Object.values(awards ?? {})) {
    for (const period of PERIODS) {
      updates[`leaderboard/${period}/${periodKey(period, award.at)}/${uid}`] = null;
    }
  }
  await db().ref().update(updates);
}

interface StoredGame {
  result?: string;
  moves?: PlayedMove[] | Record<string, PlayedMove>;
  humanColor?: PieceColor;
  difficulty?: unknown;
  opponent?: unknown;
}

/**
 * The human's result in a game against the computer, or null unless the game
 * is legal, over, and recorded with the result its final position shows.
 */
function verifiedOutcome(game: StoredGame): Outcome | null {
  if (game.humanColor !== "w" && game.humanColor !== "b") return null;
  const moves = Array.isArray(game.moves)
    ? game.moves
    : game.moves
      ? Object.values(game.moves)
      : [];
  if (moves.length === 0) return null;

  const steps = replayMoves(moves);
  if (steps.length !== moves.length + 1) return null; // an illegal move
  const final = steps[steps.length - 1].state;
  const status = getStatus(
    final,
    steps.map((s) => s.state),
  );
  if (status === "playing" || status === "check" || status !== game.result) return null;

  if (status === "checkmate") {
    // The side to move at mate is the side mated.
    return final.turn === game.humanColor ? "loss" : "win";
  }
  return "draw";
}

/** Score a game against the computer the moment it's saved as finished. */
export const scoreFinishedGame = onValueWritten("/users/{uid}/games/{gameId}", async (event) => {
  const after = event.data.after.val() as StoredGame | null;
  // Deleted, unfinished, or online (scored by the referee, never by the app).
  if (!after || after.opponent || !after.result || after.result === "unfinished") return;
  const before = event.data.before.val() as StoredGame | null;
  if (before?.result && before.result !== "unfinished") return; // already finished

  const outcome = verifiedOutcome(after);
  if (!outcome) {
    logger.warn(`Unscored game ${event.params.gameId} for ${event.params.uid}`);
    return;
  }
  await awardPoints(
    event.params.uid,
    event.params.gameId,
    botPoints(after.difficulty, outcome),
    Date.now(),
  );
});
