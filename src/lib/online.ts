/**
 * Online play, app side. Matches are refereed by Cloud Functions
 * (functions/src/online.ts): the app reads match state live from the Realtime
 * Database and asks the server to change it through callables — it never
 * writes a match itself.
 */
import {
  endAt,
  get,
  getDatabase,
  limitToFirst,
  onDisconnect,
  onValue,
  orderByKey,
  query,
  ref,
  remove,
  set,
  startAt,
} from '@react-native-firebase/database';
import { getFunctions, httpsCallable } from '@react-native-firebase/functions';

import { PieceColor, PieceType, PlayedMove } from '@/lib/chess';

/** Where shared invite links point (the web app; Android opens the app). */
export const INVITE_BASE_URL = 'https://chesster.aquariussolutions.com.do/invite/';

export type MatchStatus = 'waiting' | 'active' | 'finished' | 'cancelled';

export interface PlayerInfo {
  name: string;
  photoURL: string | null;
  rating: number;
  guest: boolean;
}

export interface Match {
  id: string;
  code: string | null;
  white: string | null;
  black: string | null;
  host: string;
  invitee: string | null;
  inviteeName: string | null;
  players: Record<string, PlayerInfo>;
  status: MatchStatus;
  moves: PlayedMove[];
  result: string | null;
  winner: PieceColor | 'draw' | null;
  createdAt: number;
  startedAt: number | null;
  finishedAt: number | null;
}

export interface LobbyEntry {
  matchId: string;
  status: MatchStatus;
  color: PieceColor | null;
  opponentName: string | null;
  yourTurn: boolean;
  updatedAt: number;
}

export interface InboxEntry {
  matchId: string;
  code: string;
  from: string;
  fromName: string;
  fromPhotoURL: string | null;
  createdAt: number;
}

export interface Invite {
  code: string;
  matchId: string;
  from: string;
  fromName: string;
  hostColor: PieceColor;
  expiresAt: number;
}

export interface Profile {
  uid: string;
  username: string | null;
  photoURL: string | null;
  rating: number;
}

const db = () => getDatabase();

// The database drops nulls and turns arrays into keyed objects; normalize.
function toMatch(id: string, raw: Record<string, unknown>): Match {
  const moves = raw.moves;
  return {
    id,
    code: (raw.code as string) ?? null,
    white: (raw.white as string) ?? null,
    black: (raw.black as string) ?? null,
    host: raw.host as string,
    invitee: (raw.invitee as string) ?? null,
    inviteeName: (raw.inviteeName as string) ?? null,
    players: (raw.players as Record<string, PlayerInfo>) ?? {},
    status: raw.status as MatchStatus,
    moves: Array.isArray(moves)
      ? (moves as PlayedMove[])
      : moves
        ? Object.values(moves as Record<string, PlayedMove>)
        : [],
    result: (raw.result as string) ?? null,
    winner: (raw.winner as Match['winner']) ?? null,
    createdAt: raw.createdAt as number,
    startedAt: (raw.startedAt as number) ?? null,
    finishedAt: (raw.finishedAt as number) ?? null,
  };
}

export const colorOf = (match: Match, uid: string): PieceColor | null =>
  match.white === uid ? 'w' : match.black === uid ? 'b' : null;

export const opponentOf = (match: Match, uid: string): PlayerInfo | null => {
  const opp = match.white === uid ? match.black : match.white;
  return opp ? match.players[opp] ?? null : null;
};

export const inviteUrl = (code: string) => `${INVITE_BASE_URL}${code}`;

/** Callable errors carry the server's message; surface just that. */
export function onlineErrorMessage(e: unknown): string {
  const message = e && typeof e === 'object' && 'message' in e ? String(e.message) : '';
  // RN Firebase prefixes "[functions/<code>] ".
  return message.replace(/^\[[^\]]+\]\s*/, '') || 'Something went wrong. Try again.';
}

function call<Req, Res>(name: string) {
  return async (data: Req): Promise<Res> => {
    const result = await httpsCallable<Req, Res>(getFunctions(), name)(data);
    return result.data;
  };
}

export const createInvite = call<
  { color?: PieceColor | 'random'; toUsername?: string },
  { matchId: string; code: string }
>('createInvite');
export const acceptInvite = call<{ code: string }, { matchId: string }>('acceptInvite');
export const cancelInvite = call<{ matchId: string }, { ok: true }>('cancelInvite');
export const declineInvite = call<{ matchId: string }, { ok: true }>('declineInvite');
export const sendMove = call<
  { matchId: string; from: number; to: number; promotion?: PieceType },
  { ok: true }
>('makeMove');
export const resign = call<{ matchId: string }, { ok: true }>('resign');
export const joinQueue = call<Record<string, never>, { matchId: string | null }>('joinQueue');
export const setUsername = call<{ username: string }, { username: string }>('setUsername');

/** Leave the queue now, and make sure the entry goes if the app drops offline. */
export async function leaveQueue(uid: string) {
  await remove(ref(db(), `queue/${uid}`));
}

export async function armQueueDisconnect(uid: string) {
  await onDisconnect(ref(db(), `queue/${uid}`)).remove();
}

export function subscribeMatch(id: string, cb: (match: Match | null) => void) {
  return onValue(
    ref(db(), `matches/${id}`),
    (snap) => cb(snap.exists() ? toMatch(id, snap.val()) : null),
    () => cb(null),
  );
}

export function subscribeLobby(uid: string, cb: (entries: LobbyEntry[]) => void) {
  return onValue(ref(db(), `users/${uid}/activeMatches`), (snap) => {
    const val = (snap.val() ?? {}) as Record<string, Omit<LobbyEntry, 'matchId'>>;
    cb(
      Object.entries(val)
        .map(([matchId, e]) => ({ ...e, matchId, opponentName: e.opponentName ?? null }))
        .sort((a, b) => b.updatedAt - a.updatedAt),
    );
  });
}

export function subscribeInbox(uid: string, cb: (entries: InboxEntry[]) => void) {
  return onValue(ref(db(), `users/${uid}/inbox`), (snap) => {
    const val = (snap.val() ?? {}) as Record<string, Omit<InboxEntry, 'matchId'>>;
    cb(
      Object.entries(val)
        .map(([matchId, e]) => ({ ...e, matchId, fromPhotoURL: e.fromPhotoURL ?? null }))
        .sort((a, b) => b.createdAt - a.createdAt),
    );
  });
}

/** Fires with a match id when the queue pairs this player. */
export function subscribeMatchFound(uid: string, cb: (matchId: string) => void) {
  return onValue(ref(db(), `users/${uid}/matchFound`), (snap) => {
    const val = snap.val() as { matchId?: string } | null;
    if (val?.matchId) cb(val.matchId);
  });
}

export async function clearMatchFound(uid: string) {
  await remove(ref(db(), `users/${uid}/matchFound`));
}

export async function loadInvite(code: string): Promise<Invite | null> {
  const snap = await get(ref(db(), `invites/${code.toUpperCase()}`));
  if (!snap.exists()) return null;
  const val = snap.val();
  // A bare `{ matchId }` is a code reserved mid-creation, not an invite yet.
  if (!val.expiresAt) return null;
  return { ...val, code: code.toUpperCase() } as Invite;
}

export function subscribeProfile(uid: string, cb: (profile: Profile) => void) {
  return onValue(ref(db(), `profiles/${uid}`), (snap) => {
    const val = (snap.val() ?? {}) as Partial<Profile>;
    cb({
      uid,
      username: val.username ?? null,
      photoURL: val.photoURL ?? null,
      rating: val.rating ?? 1200,
    });
  });
}

/** Players whose username starts with `prefix` (case-insensitive). */
export async function searchPlayers(prefix: string, limit = 8): Promise<Profile[]> {
  const key = prefix.trim().toLowerCase();
  if (key.length < 2) return [];
  const snap = await get(
    query(ref(db(), 'usernames'), orderByKey(), startAt(key), endAt(`${key}`), limitToFirst(limit)),
  );
  const uids: string[] = [];
  snap.forEach((child) => {
    uids.push(child.val() as string);
    return undefined;
  });
  const profiles = await Promise.all(
    uids.map(async (uid) => {
      const p = (await get(ref(db(), `profiles/${uid}`))).val() ?? {};
      return {
        uid,
        username: p.username ?? null,
        photoURL: p.photoURL ?? null,
        rating: p.rating ?? 1200,
      };
    }),
  );
  return profiles.filter((p) => p.username);
}

export async function savePushToken(uid: string, token: string) {
  await set(ref(db(), `users/${uid}/pushToken`), token);
}
