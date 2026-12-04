import { useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { PrimaryButton } from "@/components/auth-ui";
import { ChessBoard } from "@/components/chess-board";
import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { BOARD_THEMES } from "@/constants/board-themes";
import { Primary, Spacing } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { findKing, getStatus, PieceColor, PlayedMove, replayMoves } from "@/lib/chess";
import { loadAnalysis, loadGame, saveAnalysis, toPlayedMove } from "@/lib/realtime-db";
import {
  analyzeGame,
  ANALYSIS_VERSION,
  GameAnalysis,
  MoveQuality,
  summarize,
} from "@/lib/review";
import { useAppSelector } from "@/store/hooks";

const QUALITY: Record<MoveQuality, { label: string; color: string; symbol: string }> = {
  best: { label: "Best move", color: "#2E9E5B", symbol: "" },
  good: { label: "Good move", color: "#8894A3", symbol: "" },
  inaccuracy: { label: "Inaccuracy", color: "#E5B53A", symbol: "?!" },
  mistake: { label: "Mistake", color: "#E8873A", symbol: "?" },
  blunder: { label: "Blunder", color: "#E24242", symbol: "??" },
};

interface LoadedGame {
  moves: PlayedMove[];
  humanColor: PieceColor;
  opponentName: string;
}

const formatEval = (cp: number) =>
  Math.abs(cp) >= 100000
    ? cp > 0
      ? "White mates"
      : "Black mates"
    : `${cp >= 0 ? "+" : "−"}${(Math.abs(cp) / 100).toFixed(1)}`;

export default function ReviewScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const uid = useAppSelector((s) => s.auth.user?.uid);
  const palette = useAppSelector((s) => BOARD_THEMES[s.settings.boardTheme]);
  // The game on the board may not have reached the database yet (saves are
  // debounced), so review it straight from the store.
  const liveGame = useAppSelector((s) => s.game);
  const liveColor = useAppSelector((s) => s.settings.humanColor);
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const boardSize = Math.min(width - Spacing.three * 2, 440);

  const [game, setGame] = useState<LoadedGame | null | undefined>(undefined);
  const [analysis, setAnalysis] = useState<GameAnalysis | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [ply, setPly] = useState(0);
  const [showBest, setShowBest] = useState(false);
  const cancelled = useRef(false);

  useEffect(() => {
    if (!uid || !id) return;
    cancelled.current = false;
    let live = true;
    (async () => {
      let loaded: LoadedGame | null = null;
      if (id === liveGame.id) {
        loaded = {
          moves: liveGame.history.flatMap((h) => (h.move ? [toPlayedMove(h.move)] : [])),
          humanColor: liveColor,
          opponentName: "Computer",
        };
      } else {
        const saved = await loadGame(uid, id);
        if (saved) {
          loaded = {
            moves: saved.moves,
            humanColor: saved.humanColor,
            opponentName: saved.opponent?.name ?? "Computer",
          };
        }
      }
      const cached = await loadAnalysis(uid, id).catch(() => null);
      if (!live) return;
      setGame(loaded);
      if (
        loaded &&
        cached?.version === ANALYSIS_VERSION &&
        (cached.moves?.length ?? 0) === loaded.moves.length
      ) {
        setAnalysis(cached);
      }
      if (loaded) setPly(loaded.moves.length);
    })().catch(() => live && setGame(null));
    return () => {
      live = false;
      cancelled.current = true;
    };
    // Load once per game; later store changes are not this screen's concern.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, id]);

  const steps = useMemo(() => (game ? replayMoves(game.moves) : []), [game]);

  if (game === undefined) {
    return (
      <ThemedView style={styles.center}>
        <ActivityIndicator />
      </ThemedView>
    );
  }
  if (!game || steps.length <= 1) {
    return (
      <ThemedView style={styles.center}>
        <ThemedText themeColor="textSecondary">
          {game ? "No moves to review yet." : "Couldn't find this game."}
        </ThemedText>
      </ThemedView>
    );
  }

  const last = steps.length - 1;
  const review = ply > 0 ? analysis?.moves[ply - 1] : undefined;
  const bestShown = showBest && review?.best;
  // "Show better move" rewinds to the position before the move and marks it.
  const viewStep = bestShown ? steps[ply - 1] : steps[ply];
  const state = viewStep.state;
  const status = getStatus(state);
  const checkSquare =
    status === "check" || status === "checkmate" ? findKing(state.board, state.turn) : null;

  const go = (next: number) => {
    setShowBest(false);
    setPly(Math.max(0, Math.min(last, next)));
  };

  const runAnalysis = async () => {
    setProgress(0);
    const result = await analyzeGame(
      game.moves,
      (done, total) => setProgress(done / total),
      () => cancelled.current,
    );
    setProgress(null);
    if (!result) return;
    setAnalysis(result);
    if (uid) saveAnalysis(uid, id, result).catch((e) => console.warn("[review] save failed:", e));
  };

  const summary = analysis ? summarize(analysis, game.humanColor) : null;
  const moverColor: PieceColor = ply % 2 === 1 ? "w" : "b";
  const mine = moverColor === game.humanColor;

  return (
    <ThemedView style={styles.container}>
      <ScrollView contentContainerStyle={styles.content}>
        <ChessBoard
          board={state.board}
          size={boardSize}
          palette={palette}
          orientation={game.humanColor}
          selected={bestShown ? review!.best!.from : null}
          targets={bestShown ? [review!.best!.to] : []}
          movable={{}}
          lastMove={
            !bestShown && viewStep.move
              ? { from: viewStep.move.from, to: viewStep.move.to }
              : null
          }
          checkSquare={checkSquare}
          animatedMove={null}
          interactive={false}
          onSquarePress={() => {}}
          onDrop={() => {}}
        />

        <View style={[styles.controls, { width: boardSize }]}>
          <NavButton icon="play-skip-back" onPress={() => go(0)} disabled={ply === 0} />
          <NavButton icon="chevron-back" onPress={() => go(ply - 1)} disabled={ply === 0} />
          <ThemedText type="small" themeColor="textSecondary" style={styles.counter}>
            {ply === 0 ? "Start" : `Move ${Math.ceil(ply / 2)}${ply % 2 ? "" : "…"}`}
          </ThemedText>
          <NavButton icon="chevron-forward" onPress={() => go(ply + 1)} disabled={ply === last} />
          <NavButton icon="play-skip-forward" onPress={() => go(last)} disabled={ply === last} />
        </View>

        <View style={[styles.panel, { width: boardSize }]}>
          {ply > 0 ? (
            <ThemedView type="backgroundElement" style={styles.card}>
              <View style={styles.cardHeader}>
                <ThemedText type="smallBold">
                  {mine ? "You" : game.opponentName} played {steps[ply].san}
                </ThemedText>
                {review ? (
                  <ThemedText type="small" themeColor="textSecondary">
                    {formatEval(review.eval)}
                  </ThemedText>
                ) : null}
              </View>
              {review ? (
                <>
                  <ThemedText
                    type="smallBold"
                    style={{ color: QUALITY[review.quality].color }}
                  >
                    {QUALITY[review.quality].label}
                  </ThemedText>
                  {review.note ? (
                    <ThemedText type="small">{review.note}</ThemedText>
                  ) : review.bestSan ? (
                    <ThemedText type="small" themeColor="textSecondary">
                      Engine preferred {review.bestSan}.
                    </ThemedText>
                  ) : null}
                  {review.best ? (
                    <Pressable onPress={() => setShowBest((v) => !v)} hitSlop={8}>
                      <ThemedText type="smallBold" style={{ color: Primary }}>
                        {showBest ? "Back to the game" : `Show ${review.bestSan} on the board`}
                      </ThemedText>
                    </Pressable>
                  ) : null}
                </>
              ) : null}
            </ThemedView>
          ) : null}

          {summary ? (
            <ThemedView type="backgroundElement" style={styles.card}>
              <ThemedText type="smallBold">Your game</ThemedText>
              <View style={styles.summaryRow}>
                <Stat label="Accuracy" value={`${summary.accuracy}%`} color={theme.text} />
                <Stat label="Inaccuracies" value={summary.inaccuracies} color={QUALITY.inaccuracy.color} />
                <Stat label="Mistakes" value={summary.mistakes} color={QUALITY.mistake.color} />
                <Stat label="Blunders" value={summary.blunders} color={QUALITY.blunder.color} />
              </View>
            </ThemedView>
          ) : progress !== null ? (
            <ThemedView type="backgroundElement" style={styles.card}>
              <ThemedText type="small">
                Analysing… {Math.round(progress * 100)}%
              </ThemedText>
              <View style={styles.progressTrack}>
                <View style={[styles.progressFill, { width: `${progress * 100}%` }]} />
              </View>
            </ThemedView>
          ) : (
            <PrimaryButton label="Analyse this game" onPress={runAnalysis} />
          )}

          <View style={styles.moveList}>
            {steps.slice(1).map((step, i) => {
              const q = analysis?.moves[i]?.quality;
              const active = ply === i + 1;
              return (
                <Pressable key={i} onPress={() => go(i + 1)} style={styles.moveChip}>
                  <ThemedView
                    type={active ? "backgroundSelected" : "backgroundElement"}
                    style={styles.moveChipInner}
                  >
                    {i % 2 === 0 ? (
                      <ThemedText type="small" themeColor="textSecondary">
                        {i / 2 + 1}.
                      </ThemedText>
                    ) : null}
                    <ThemedText
                      type="small"
                      style={q && QUALITY[q].symbol ? { color: QUALITY[q].color } : undefined}
                    >
                      {step.san}
                      {q ? QUALITY[q].symbol : ""}
                    </ThemedText>
                  </ThemedView>
                </Pressable>
              );
            })}
          </View>
        </View>
      </ScrollView>
    </ThemedView>
  );
}

function NavButton({
  icon,
  onPress,
  disabled,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
  disabled: boolean;
}) {
  const theme = useTheme();
  return (
    <Pressable onPress={onPress} disabled={disabled} hitSlop={6} style={styles.navButton}>
      <Ionicons name={icon} size={22} color={theme.text} style={disabled && styles.dim} />
    </Pressable>
  );
}

function Stat({ label, value, color }: { label: string; value: string | number; color: string }) {
  return (
    <View style={styles.stat}>
      <ThemedText style={[styles.statValue, { color }]}>{value}</ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        {label}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: Spacing.four,
  },
  content: {
    alignItems: "center",
    padding: Spacing.three,
    gap: Spacing.three,
  },
  controls: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  navButton: {
    padding: Spacing.two,
  },
  dim: {
    opacity: 0.3,
  },
  counter: {
    flex: 1,
    textAlign: "center",
  },
  panel: {
    gap: Spacing.three,
  },
  card: {
    padding: Spacing.three,
    borderRadius: Spacing.two,
    gap: Spacing.one,
  },
  cardHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: Spacing.two,
  },
  summaryRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: Spacing.one,
  },
  stat: {
    alignItems: "center",
  },
  statValue: {
    fontSize: 20,
    fontWeight: "800",
  },
  progressTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: "rgba(127, 127, 127, 0.25)",
    overflow: "hidden",
    marginTop: Spacing.one,
  },
  progressFill: {
    height: 6,
    backgroundColor: Primary,
  },
  moveList: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: Spacing.one,
  },
  moveChip: {},
  moveChipInner: {
    flexDirection: "row",
    gap: Spacing.one,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.one,
    borderRadius: Spacing.one,
  },
});
