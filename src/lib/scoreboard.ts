/**
 * Scoreboard, app side. Points are awarded by Cloud Functions
 * (functions/src/scoreboard.ts); the app only reads the boards.
 */
import {
  getDatabase,
  limitToLast,
  onValue,
  orderByChild,
  query,
  ref,
} from '@react-native-firebase/database';

import { Period } from '@/lib/periods';

export interface ScoreEntry {
  uid: string;
  name: string;
  photoURL: string | null;
  score: number;
  games: number;
}

type RawEntry = Partial<Omit<ScoreEntry, 'uid'>>;

const toEntry = (uid: string, raw: RawEntry): ScoreEntry => ({
  uid,
  name: raw.name ?? 'Player',
  photoURL: raw.photoURL ?? null,
  score: raw.score ?? 0,
  games: raw.games ?? 0,
});

/** The top `limit` players of one bucket, highest score first. */
export function subscribeScoreboard(
  period: Period,
  bucket: string,
  limit: number,
  cb: (entries: ScoreEntry[]) => void,
  onError: () => void,
) {
  return onValue(
    query(ref(getDatabase(), `leaderboard/${period}/${bucket}`), orderByChild('score'), limitToLast(limit)),
    (snap) => {
      const val = (snap.val() ?? {}) as Record<string, RawEntry>;
      cb(
        Object.entries(val)
          .map(([uid, raw]) => toEntry(uid, raw))
          .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)),
      );
    },
    onError,
  );
}

/** One player's entry in a bucket; null until they score in it. */
export function subscribeMyScore(
  period: Period,
  bucket: string,
  uid: string,
  cb: (entry: ScoreEntry | null) => void,
) {
  return onValue(ref(getDatabase(), `leaderboard/${period}/${bucket}/${uid}`), (snap) =>
    cb(snap.exists() ? toEntry(uid, snap.val()) : null),
  );
}
