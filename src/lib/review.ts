/**
 * Game review: replays a finished (or unfinished) game and, for every move,
 * compares what was played with what the engine prefers. Each move gets a
 * classification (best → blunder), the better move when there was one, and a
 * one-line explanation built from simple, checkable patterns — a missed mate,
 * a piece left hanging, a capture that was there for the taking.
 *
 * Analysis is CPU-heavy, so `analyzeGame` works one move at a time and yields
 * to the event loop between moves, reporting progress as it goes.
 */
import { MATE_THRESHOLD, pieceValue, rankMoves } from '@/lib/ai';
import {
  applyMove,
  GameState,
  Move,
  moveToSan,
  PieceColor,
  PieceType,
  PlayedMove,
  replayMoves,
  squareName,
} from '@/lib/chess';

/** Bump when the analysis changes enough that cached results should be redone. */
export const ANALYSIS_VERSION = 1;

/** Search depth in plies, plus quiescence. Deeper is slower on a phone. */
const DEPTH = 3;

export type MoveQuality = 'best' | 'good' | 'inaccuracy' | 'mistake' | 'blunder';

export interface MoveReview {
  quality: MoveQuality;
  /** Centipawns the played move gave away versus the best move (≥ 0). */
  loss: number;
  /** Evaluation after the move, in centipawns from White's view. */
  eval: number;
  /** The engine's preferred move, when it differs from the one played. */
  best?: PlayedMove;
  bestSan?: string;
  /** What went wrong, for inaccuracies and worse. */
  note?: string;
}

export interface GameAnalysis {
  version: number;
  /** One entry per move, in order. */
  moves: MoveReview[];
}

export interface SideSummary {
  inaccuracies: number;
  mistakes: number;
  blunders: number;
  /** Average centipawn loss per move. */
  averageLoss: number;
  /** 0–100, higher is better — a friendlier read of `averageLoss`. */
  accuracy: number;
}

/** Losses are capped so one missed mate doesn't swamp the averages. */
const LOSS_CAP = 1000;

function classify(loss: number): MoveQuality {
  if (loss <= 20) return 'best';
  if (loss < 50) return 'good';
  if (loss < 100) return 'inaccuracy';
  if (loss < 300) return 'mistake';
  return 'blunder';
}

const PIECE_NAME: Record<PieceType, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
};

const isMate = (score: number) => Math.abs(score) >= MATE_THRESHOLD;
const pawns = (cp: number) => `${cp >= 0 ? '+' : '−'}${(Math.abs(cp) / 100).toFixed(1)}`;

/** Explain a weak move from the scores and the positions around it. */
function explain(
  before: GameState,
  played: Move,
  playedScore: number,
  best: Move,
  bestScore: number,
): string {
  const bestSan = moveToSan(before, best);

  if (bestScore >= MATE_THRESHOLD && playedScore < MATE_THRESHOLD) {
    return `Missed a forced checkmate starting with ${bestSan}.`;
  }

  const after = applyMove(before, played);
  if (playedScore <= -MATE_THRESHOLD) {
    const reply = rankMoves(after, 2)[0];
    return reply
      ? `This lets your opponent force checkmate, starting with ${moveToSan(after, reply.move)}.`
      : 'This lets your opponent force checkmate.';
  }

  // The opponent's best answer wins material the played move left exposed.
  const reply = rankMoves(after, 2)[0]?.move;
  if (reply?.captured && pieceValue(reply.captured.type) >= 300 && !played.captured) {
    return (
      `Leaves your ${PIECE_NAME[reply.captured.type]} on ${squareName(reply.to)} ` +
      `undefended — ${moveToSan(after, reply)} wins it. ${bestSan} was better.`
    );
  }

  if (best.captured && !played.captured && pieceValue(best.captured.type) >= 300) {
    return `Missed winning the ${PIECE_NAME[best.captured.type]} on ${squareName(best.to)} with ${bestSan}.`;
  }

  return `${bestSan} was stronger (${pawns(bestScore - playedScore)} for you).`;
}

function reviewMove(before: GameState, played: Move): MoveReview {
  const ranked = rankMoves(before, DEPTH);
  const top = ranked[0];
  const mine = ranked.find(
    (r) =>
      r.move.from === played.from &&
      r.move.to === played.to &&
      (r.move.promotion ?? null) === (played.promotion ?? null),
  );
  // Both exist for any legal move in a position with legal moves.
  const playedScore = mine?.score ?? top.score;
  const bestScore = top.score;

  // Mates are scored by distance; a slower mate is not a mistake.
  const loss =
    isMate(bestScore) && isMate(playedScore) && Math.sign(bestScore) === Math.sign(playedScore)
      ? 0
      : Math.min(LOSS_CAP, Math.max(0, bestScore - playedScore));
  const quality = classify(loss);
  const whiteEval = before.turn === 'w' ? playedScore : -playedScore;

  const review: MoveReview = { quality, loss, eval: whiteEval };
  if (quality !== 'best') {
    review.best = top.move.promotion
      ? { from: top.move.from, to: top.move.to, promotion: top.move.promotion }
      : { from: top.move.from, to: top.move.to };
    review.bestSan = moveToSan(before, top.move);
  }
  if (quality === 'inaccuracy' || quality === 'mistake' || quality === 'blunder') {
    review.note = explain(before, played, playedScore, top.move, bestScore);
  }
  return review;
}

const nextTick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/**
 * Analyse every move of a game. Calls `onProgress(done, total)` after each
 * move; resolves null if `isCancelled()` turns true part-way through.
 */
export async function analyzeGame(
  moves: readonly PlayedMove[],
  onProgress?: (done: number, total: number) => void,
  isCancelled?: () => boolean,
): Promise<GameAnalysis | null> {
  const steps = replayMoves(moves);
  const total = steps.length - 1;
  const reviews: MoveReview[] = [];
  for (let i = 1; i < steps.length; i++) {
    await nextTick();
    if (isCancelled?.()) return null;
    reviews.push(reviewMove(steps[i - 1].state, steps[i].move!));
    onProgress?.(i, total);
  }
  return { version: ANALYSIS_VERSION, moves: reviews };
}

/** Totals for one side's moves (White plays the even indices). */
export function summarize(analysis: GameAnalysis, color: PieceColor): SideSummary {
  const mine = analysis.moves.filter((_, i) => (i % 2 === 0 ? 'w' : 'b') === color);
  const count = (q: MoveQuality) => mine.filter((m) => m.quality === q).length;
  const averageLoss = mine.length
    ? Math.round(mine.reduce((sum, m) => sum + m.loss, 0) / mine.length)
    : 0;
  return {
    inaccuracies: count('inaccuracy'),
    mistakes: count('mistake'),
    blunders: count('blunder'),
    averageLoss,
    // Roughly: 0 cp/move → 100, 50 → ~78, 150 → ~47.
    accuracy: Math.round(100 * Math.exp(-averageLoss / 200)),
  };
}
