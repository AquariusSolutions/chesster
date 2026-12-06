import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, View } from "react-native";

import { SecondaryButton } from "@/components/auth-ui";
import { Segmented } from "@/components/segmented";
import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { Spacing } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { Period, periodKey, periodLabel } from "@/lib/periods";
import { ScoreEntry, subscribeMyScore, subscribeScoreboard } from "@/lib/scoreboard";
import { useAppSelector } from "@/store/hooks";

const TOP = 50;

const PERIOD_OPTIONS: { value: Period; label: string }[] = [
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
  { value: "year", label: "Year" },
  { value: "all", label: "All time" },
];

const HEADLINE: Record<Period, string> = {
  week: "Highest score this week",
  month: "Highest score this month",
  year: "Highest score this year",
  all: "All-time best",
};

const MEDALS = ["#E6B422", "#A8B2BD", "#C07A43"];

interface Board {
  period: Period;
  label: string;
  entries: ScoreEntry[] | null; // null: couldn't load
}

export default function ScoreboardScreen() {
  const user = useAppSelector((s) => s.auth.user);
  const uid = user?.uid;
  const isGuest = !user || user.isAnonymous;
  const [period, setPeriod] = useState<Period>("week");
  const [board, setBoard] = useState<Board | undefined>(undefined);
  const [mine, setMine] = useState<{ period: Period; entry: ScoreEntry | null } | undefined>(
    undefined,
  );

  useEffect(() => {
    if (!uid) return;
    const now = Date.now();
    const bucket = periodKey(period, now);
    const label = periodLabel(period, now);
    const stopBoard = subscribeScoreboard(
      period,
      bucket,
      TOP,
      (entries) => setBoard({ period, label, entries }),
      () => setBoard({ period, label, entries: null }),
    );
    const stopMine = isGuest
      ? undefined
      : subscribeMyScore(period, bucket, uid, (entry) => setMine({ period, entry }));
    return () => {
      stopBoard();
      stopMine?.();
    };
  }, [period, uid, isGuest]);

  // A board for another period is stale while the new one loads.
  const current = board?.period === period ? board : undefined;
  const myEntry = mine?.period === period ? mine.entry : null;
  const entries = current?.entries;
  const leader = entries?.[0];
  const myRank = entries ? entries.findIndex((e) => e.uid === uid) + 1 : 0;

  return (
    <ThemedView style={styles.container}>
      <ScrollView contentContainerStyle={styles.content}>
        <Segmented label="Best of the" value={period} options={PERIOD_OPTIONS} onChange={setPeriod} />

        {!current || entries === undefined ? (
          <View style={styles.loading}>
            <ActivityIndicator />
          </View>
        ) : entries === null ? (
          <ThemedText type="small" style={styles.error}>
            Couldn&apos;t load the scoreboard. Check your connection.
          </ThemedText>
        ) : (
          <>
            <ThemedView type="backgroundElement" style={styles.hero}>
              <Ionicons name="trophy" size={32} color={MEDALS[0]} />
              <ThemedText type="small" themeColor="textSecondary">
                {HEADLINE[period]}
              </ThemedText>
              {leader ? (
                <>
                  <ThemedText themeColor="gold" style={styles.heroScore}>
                    {leader.score.toLocaleString()}
                  </ThemedText>
                  <View style={styles.heroName}>
                    <Avatar entry={leader} size={28} />
                    <ThemedText type="smallBold" numberOfLines={1}>
                      {leader.name}
                      {leader.uid === uid ? " (you)" : ""}
                    </ThemedText>
                  </View>
                </>
              ) : (
                <ThemedText type="smallBold" style={styles.empty}>
                  No scores yet — finish a game to take the top spot.
                </ThemedText>
              )}
              <ThemedText type="small" themeColor="textSecondary">
                {current.label}
              </ThemedText>
            </ThemedView>

            {entries.length > 1 ? (
              <View style={styles.list}>
                {entries.slice(1).map((entry, i) => (
                  <Row key={entry.uid} entry={entry} rank={i + 2} isMe={entry.uid === uid} />
                ))}
              </View>
            ) : null}

            {isGuest ? (
              <ThemedView type="backgroundElement" style={styles.card}>
                <ThemedText type="small" themeColor="textSecondary">
                  Guests don&apos;t appear on the scoreboard. Create a free account and your
                  games start earning points.
                </ThemedText>
                <SecondaryButton label="Create account" onPress={() => router.push("/sign-up")} />
              </ThemedView>
            ) : myRank === 0 ? (
              <ThemedView type="backgroundElement" style={styles.card}>
                <ThemedText type="smallBold">
                  {myEntry
                    ? `Your score: ${myEntry.score.toLocaleString()} (${myEntry.games} games)`
                    : "You haven't scored in this period yet."}
                </ThemedText>
                {myEntry ? (
                  <ThemedText type="small" themeColor="textSecondary">
                    Outside the top {TOP} — keep playing to climb.
                  </ThemedText>
                ) : null}
              </ThemedView>
            ) : null}

            <ThemedText type="small" themeColor="textSecondary" style={styles.rules}>
              Every finished game earns points. Against the computer a win is worth 55–100
              depending on the level, a draw half that, and a loss up to 20. Online: win 100,
              draw 50, loss 10. Weeks start Monday (UTC).
            </ThemedText>
          </>
        )}
      </ScrollView>
    </ThemedView>
  );
}

function Row({ entry, rank, isMe }: { entry: ScoreEntry; rank: number; isMe: boolean }) {
  const theme = useTheme();
  const medal = MEDALS[rank - 1];
  return (
    <ThemedView type="backgroundElement" style={[styles.row, isMe && [styles.rowMine, { borderColor: theme.primary }]]}>
      <ThemedText type="smallBold" style={[styles.rank, medal ? { color: medal } : null]}>
        {rank}
      </ThemedText>
      <Avatar entry={entry} size={32} />
      <View style={styles.flex}>
        <ThemedText type="smallBold" numberOfLines={1}>
          {entry.name}
          {isMe ? " (you)" : ""}
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {entry.games} {entry.games === 1 ? "game" : "games"}
        </ThemedText>
      </View>
      <ThemedText type="smallBold">{entry.score.toLocaleString()}</ThemedText>
    </ThemedView>
  );
}

function Avatar({ entry, size }: { entry: ScoreEntry; size: number }) {
  const theme = useTheme();
  const style = { width: size, height: size, borderRadius: size / 2 };
  if (entry.photoURL) {
    return <Image source={{ uri: entry.photoURL }} style={style} contentFit="cover" />;
  }
  return (
    <View style={[style, styles.initial, { backgroundColor: theme.primary }]}>
      <ThemedText type="smallBold" themeColor="onPrimary">
        {entry.name.charAt(0).toUpperCase()}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    padding: Spacing.three,
    gap: Spacing.three,
    maxWidth: 560,
    width: "100%",
    alignSelf: "center",
  },
  loading: {
    paddingVertical: Spacing.five,
  },
  error: {
    color: "#E24242",
    textAlign: "center",
  },
  hero: {
    alignItems: "center",
    gap: Spacing.one,
    padding: Spacing.four,
    borderRadius: Spacing.three,
  },
  heroScore: {
    fontSize: 44,
    lineHeight: 52,
    fontWeight: "700",
  },
  heroName: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    maxWidth: "100%",
  },
  empty: {
    textAlign: "center",
    marginVertical: Spacing.two,
  },
  list: {
    gap: Spacing.two,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three,
    padding: Spacing.three,
    borderRadius: Spacing.two,
  },
  rowMine: {
    borderWidth: 1,
  },
  rank: {
    width: 24,
    textAlign: "center",
  },
  flex: {
    flex: 1,
  },
  initial: {
    alignItems: "center",
    justifyContent: "center",
  },
  card: {
    padding: Spacing.three,
    borderRadius: Spacing.two,
    gap: Spacing.two,
  },
  rules: {
    textAlign: "center",
  },
});
