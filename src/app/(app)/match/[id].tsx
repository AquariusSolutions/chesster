import { router, useLocalSearchParams } from "expo-router";
import { useMemo, useState } from "react";
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";

import { PrimaryButton, SecondaryButton } from "@/components/auth-ui";
import { ChessBoard } from "@/components/chess-board";
import { PromotionPicker } from "@/components/promotion-picker";
import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { BOARD_THEMES } from "@/constants/board-themes";
import { Spacing } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { useMatch } from "@/hooks/use-online";
import { useRegisterPush } from "@/hooks/use-push-notifications";
import {
  allLegalMoves,
  findKing,
  getStatus,
  legalMovesFrom,
  Move,
  PlayedMove,
  replayMoves,
} from "@/lib/chess";
import {
  cancelInvite,
  colorOf,
  inviteUrl,
  Match,
  onlineErrorMessage,
  opponentOf,
  resign,
  sendMove,
} from "@/lib/online";
import { shareLink } from "@/lib/share";
import { toPlayedMove } from "@/lib/realtime-db";
import { useAppSelector } from "@/store/hooks";

function resultText(match: Match, uid: string): string {
  const mine = colorOf(match, uid);
  if (match.winner === "draw" || !match.winner) {
    const why: Record<string, string> = {
      stalemate: "stalemate",
      "draw-fifty-moves": "50-move rule",
      "draw-insufficient-material": "insufficient material",
      "draw-repetition": "threefold repetition",
    };
    return `Draw — ${why[match.result ?? ""] ?? "game drawn"}`;
  }
  const won = match.winner === mine;
  if (match.result === "resignation") {
    return won ? "Your opponent resigned — you win!" : "You resigned";
  }
  return won ? "Checkmate — you win!" : "Checkmate — you lost";
}

export default function MatchScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const uid = useAppSelector((s) => s.auth.user?.uid);
  const palette = useAppSelector((s) => BOARD_THEMES[s.settings.boardTheme]);
  const match = useMatch(id);
  const { width } = useWindowDimensions();
  const boardSize = Math.min(width - Spacing.three * 2, 440);

  useRegisterPush(uid);

  // A move sent to the server but not yet echoed back, shown optimistically.
  const [pending, setPending] = useState<{ base: number; move: PlayedMove } | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [promotion, setPromotion] = useState<Move[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmResign, setConfirmResign] = useState(false);
  const [lastWasDrag, setLastWasDrag] = useState(false);

  const serverMoves = match?.moves;
  // Only while the server's list still ends where the move was sent from; once
  // it grows, the move has landed (or the server refused it) and it's stale.
  const waitingOnServer = !!pending && pending.base === (serverMoves?.length ?? 0);
  const moves = useMemo(() => {
    const list = serverMoves ?? [];
    return waitingOnServer && pending ? [...list, pending.move] : list;
  }, [serverMoves, pending, waitingOnServer]);

  const steps = useMemo(() => replayMoves(moves), [moves]);
  const current = steps[steps.length - 1];
  const state = current.state;

  if (match === undefined || !uid) {
    return (
      <ThemedView style={styles.center}>
        <ActivityIndicator />
      </ThemedView>
    );
  }
  if (match === null) {
    return (
      <ThemedView style={styles.center}>
        <ThemedText themeColor="textSecondary">This game doesn&apos;t exist anymore.</ThemedText>
      </ThemedView>
    );
  }

  const myColor = colorOf(match, uid) ?? "w";
  const opponent = opponentOf(match, uid);
  const me = match.players[uid];
  const active = match.status === "active";
  const myTurn = active && !waitingOnServer && state.turn === myColor;

  const status = getStatus(state, steps.map((s) => s.state));
  const checkSquare =
    status === "check" || status === "checkmate" ? findKing(state.board, state.turn) : null;
  const selectedMoves = selected !== null ? legalMovesFrom(state, selected) : [];
  const movable: Record<number, number[]> = {};
  if (myTurn) for (const m of allLegalMoves(state)) (movable[m.from] ??= []).push(m.to);

  // Slide the opponent's moves (and tapped ones) into place; drags already moved.
  const lastMover = current.move?.piece.color;
  const animatedMove =
    current.move && (lastMover !== myColor || !lastWasDrag)
      ? { from: current.move.from, to: current.move.to }
      : null;

  const play = (move: Move, dragged: boolean) => {
    setLastWasDrag(dragged);
    setSelected(null);
    setPromotion(null);
    setError(null);
    const played = toPlayedMove(move);
    const base = match.moves.length;
    setPending({ base, move: played });
    sendMove({ matchId: match.id, ...played }).catch((e) => {
      setPending(null);
      setError(onlineErrorMessage(e));
    });
  };

  const tryMove = (from: number, to: number, dragged: boolean) => {
    const candidates = legalMovesFrom(state, from).filter((m) => m.to === to);
    setSelected(null);
    if (candidates.length === 1) play(candidates[0], dragged);
    else if (candidates.length > 1) setPromotion(candidates);
  };

  const onSquarePress = (sq: number) => {
    if (!myTurn || promotion) return;
    if (selected !== null && selectedMoves.some((m) => m.to === sq)) {
      tryMove(selected, sq, false);
      return;
    }
    const piece = state.board[sq];
    setSelected(piece && piece.color === myColor && sq !== selected ? sq : null);
  };

  const statusLine =
    match.status === "waiting"
      ? match.invitee
        ? `Waiting for ${match.inviteeName ?? "your opponent"} to accept…`
        : "Waiting for your friend to open the invite link…"
      : match.status === "cancelled"
        ? "This invite was cancelled."
        : match.status === "finished"
          ? resultText(match, uid)
          : myTurn
            ? status === "check"
              ? "Your move — you're in check"
              : "Your move"
            : waitingOnServer
              ? "Sending…"
              : `${opponent?.name ?? "Opponent"} is thinking…`;

  return (
    <ThemedView style={styles.container}>
      <ScrollView contentContainerStyle={styles.content}>
        <PlayerBar
          name={opponent?.name ?? match.inviteeName ?? "Waiting for opponent"}
          rating={opponent?.rating}
          active={active && state.turn !== myColor}
        />
        <ChessBoard
          board={state.board}
          size={boardSize}
          palette={palette}
          orientation={myColor}
          selected={selected}
          targets={selectedMoves.map((m) => m.to)}
          movable={movable}
          lastMove={current.move ? { from: current.move.from, to: current.move.to } : null}
          checkSquare={checkSquare}
          animatedMove={animatedMove}
          interactive={myTurn}
          onSquarePress={onSquarePress}
          onDrop={(from, to) => {
            if (myTurn && !promotion) tryMove(from, to, true);
          }}
        />
        <PlayerBar
          name={me?.name ?? "You"}
          rating={me?.rating}
          active={active && state.turn === myColor}
        />

        <ThemedText type="smallBold" style={styles.status}>
          {statusLine}
        </ThemedText>
        {error ? (
          <ThemedText type="small" style={styles.error}>
            {error}
          </ThemedText>
        ) : null}

        <View style={[styles.actions, { width: boardSize }]}>
          {match.status === "waiting" && match.host === uid ? (
            <>
              {match.code && !match.invitee ? (
                <PrimaryButton
                  label="Share invite link"
                  onPress={async () => {
                    const outcome = await shareLink(
                      inviteUrl(match.code!),
                      "Play chess with me on Chesster:",
                    );
                    if (outcome === "copied") setError("Link copied — send it to a friend.");
                  }}
                />
              ) : null}
              <SecondaryButton
                label="Cancel invite"
                onPress={() =>
                  cancelInvite({ matchId: match.id })
                    .then(() => router.replace("/online"))
                    .catch((e) => setError(onlineErrorMessage(e)))
                }
              />
            </>
          ) : null}

          {active ? (
            <SecondaryButton
              label={confirmResign ? "Tap again to resign" : "Resign"}
              onPress={() => {
                if (!confirmResign) {
                  setConfirmResign(true);
                  setTimeout(() => setConfirmResign(false), 3000);
                  return;
                }
                setConfirmResign(false);
                resign({ matchId: match.id }).catch((e) => setError(onlineErrorMessage(e)));
              }}
            />
          ) : null}

          {match.status === "finished" ? (
            <>
              <PrimaryButton
                label="Review this game"
                onPress={() =>
                  router.push({ pathname: "/review/[id]", params: { id: match.id } })
                }
              />
              <SecondaryButton label="Back to online play" onPress={() => router.replace("/online")} />
            </>
          ) : null}
        </View>
      </ScrollView>

      <PromotionPicker
        moves={promotion}
        onPick={(move) => play(move, false)}
        onCancel={() => setPromotion(null)}
      />
    </ThemedView>
  );
}

function PlayerBar({
  name,
  rating,
  active,
}: {
  name: string;
  rating?: number;
  active: boolean;
}) {
  const theme = useTheme();
  return (
    <View style={styles.playerBar}>
      <View style={[styles.turnDot, { backgroundColor: active ? theme.primary : "transparent" }]} />
      <ThemedText type="smallBold" numberOfLines={1} style={styles.flex}>
        {name}
      </ThemedText>
      {rating ? (
        <ThemedText type="small" themeColor="textSecondary">
          {rating}
        </ThemedText>
      ) : null}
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
    gap: Spacing.two,
  },
  playerBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    width: "100%",
    maxWidth: 440,
    paddingHorizontal: Spacing.one,
  },
  turnDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  flex: {
    flex: 1,
  },
  status: {
    marginTop: Spacing.two,
    textAlign: "center",
  },
  error: {
    color: "#E24242",
    textAlign: "center",
  },
  actions: {
    gap: Spacing.two,
    marginTop: Spacing.two,
  },
});
