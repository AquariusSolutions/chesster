import { router } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";

import { Field, PrimaryButton, SecondaryButton } from "@/components/auth-ui";
import { ThemedText } from "@/components/themed-text";
import { UsernameEditor } from "@/components/username-editor";
import { ThemedView } from "@/components/themed-view";
import { Spacing } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { useInbox, useLobby, useProfile } from "@/hooks/use-online";
import { useRegisterPush } from "@/hooks/use-push-notifications";
import {
  acceptInvite,
  armQueueDisconnect,
  cancelInvite,
  clearMatchFound,
  createInvite,
  declineInvite,
  InboxEntry,
  inviteUrl,
  joinQueue,
  leaveQueue,
  LobbyEntry,
  onlineErrorMessage,
  Profile,
  searchPlayers,
  subscribeMatchFound,
} from "@/lib/online";
import { shareLink } from "@/lib/share";
import { useAppSelector } from "@/store/hooks";

/** While searching, re-join this often so the queue entry never goes stale. */
const QUEUE_REFRESH_MS = 60_000;

const openMatch = (matchId: string) =>
  router.push({ pathname: "/match/[id]", params: { id: matchId } });

export default function OnlineScreen() {
  const user = useAppSelector((s) => s.auth.user);
  const uid = user?.uid;
  const isGuest = !user || user.isAnonymous;
  const profile = useProfile(isGuest ? undefined : uid);
  const lobby = useLobby(uid);
  const inbox = useInbox(uid);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [editingName, setEditingName] = useState(false);

  useRegisterPush(uid);

  /** Run a server action, showing a spinner on `key` and any error inline. */
  const run = useCallback(async (key: string, action: () => Promise<void>) => {
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      await action();
    } catch (e) {
      setError(onlineErrorMessage(e));
    } finally {
      setBusy(null);
    }
  }, []);

  const inviteByLink = () =>
    run("link", async () => {
      const { code, matchId } = await createInvite({ color: "random" });
      const outcome = await shareLink(inviteUrl(code), "Play chess with me on Chesster:");
      if (outcome === "copied") setNotice("Invite link copied — send it to a friend.");
      openMatch(matchId);
    });

  return (
    <ThemedView style={styles.container}>
      <ScrollView contentContainerStyle={styles.content}>
        {isGuest ? (
          <Card>
            <ThemedText type="smallBold">Playing as a guest</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              You can play friends with an invite link. Create a free account to
              find opponents and challenge players by name.
            </ThemedText>
            <SecondaryButton
              label="Create account"
              onPress={() => router.push("/sign-up")}
            />
          </Card>
        ) : profile === undefined ? (
          <Card>
            <ActivityIndicator />
          </Card>
        ) : profile.username && !editingName ? (
          <Card>
            <View style={styles.cardRow}>
              <View style={styles.flex}>
                <ThemedText type="smallBold">@{profile.username}</ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  Rating {profile.rating}
                </ThemedText>
              </View>
              <SmallButton label="Change" onPress={() => setEditingName(true)} />
            </View>
          </Card>
        ) : (
          <Card>
            <ThemedText type="smallBold">
              {profile.username ? "Change your username" : "Pick a username"}
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              Other players find and challenge you by it.
            </ThemedText>
            <UsernameEditor
              current={profile.username}
              onDone={(name) => {
                setEditingName(false);
                setNotice(`You're now @${name}.`);
              }}
              onCancel={profile.username ? () => setEditingName(false) : undefined}
            />
          </Card>
        )}

        {error ? <Message text={error} tone="error" /> : null}
        {notice ? <Message text={notice} tone="info" /> : null}

        <Section title="Play">
          {!isGuest && uid ? (
            <MatchmakingButton uid={uid} onError={setError} />
          ) : null}
          <SecondaryButton
            label={busy === "link" ? "Creating invite…" : "Invite a friend with a link"}
            onPress={inviteByLink}
            disabled={busy !== null}
          />
        </Section>

        <Section title="Have an invite code?">
          <JoinByCode />
        </Section>

        {!isGuest && profile?.username ? (
          <Section title="Challenge a player">
            <PlayerSearch
              selfUid={uid}
              onChallenge={(p) =>
                run(`challenge:${p.uid}`, async () => {
                  const { matchId } = await createInvite({
                    color: "random",
                    toUsername: p.username!,
                  });
                  setNotice(`Challenge sent to @${p.username}.`);
                  openMatch(matchId);
                })
              }
              busyUid={busy?.startsWith("challenge:") ? busy.slice(10) : null}
            />
          </Section>
        ) : null}

        {inbox && inbox.length > 0 ? (
          <Section title="Invitations">
            {inbox.map((entry) => (
              <InboxRow
                key={entry.matchId}
                entry={entry}
                busy={busy === `inbox:${entry.matchId}`}
                onAccept={() =>
                  run(`inbox:${entry.matchId}`, async () => {
                    const { matchId } = await acceptInvite({ code: entry.code });
                    openMatch(matchId);
                  })
                }
                onDecline={() =>
                  run(`inbox:${entry.matchId}`, async () => {
                    await declineInvite({ matchId: entry.matchId });
                  })
                }
              />
            ))}
          </Section>
        ) : null}

        <Section title="Your games">
          {lobby === undefined ? (
            <ActivityIndicator />
          ) : lobby.length === 0 ? (
            <ThemedText type="small" themeColor="textSecondary">
              No games in progress.
            </ThemedText>
          ) : (
            lobby.map((entry) => (
              <LobbyRow
                key={entry.matchId}
                entry={entry}
                onOpen={() => openMatch(entry.matchId)}
                onCancel={() =>
                  run(`cancel:${entry.matchId}`, async () => {
                    await cancelInvite({ matchId: entry.matchId });
                  })
                }
              />
            ))
          )}
        </Section>
      </ScrollView>
    </ThemedView>
  );
}

/** Open an invite by its code — for friends who installed the app from the link. */
function JoinByCode() {
  const [code, setCode] = useState("");
  const clean = code.replace(/[^a-z0-9]/gi, "").toUpperCase();
  return (
    <View style={[styles.cardRow, styles.joinRow]}>
      <View style={styles.flex}>
        <Field
          label="Invite code"
          value={code}
          onChangeText={setCode}
          autoCapitalize="characters"
          autoCorrect={false}
          placeholder="e.g. K7QX2M"
          maxLength={8}
        />
      </View>
      <SmallButton
        label="Join"
        disabled={clean.length !== 6}
        onPress={() => {
          setCode("");
          router.push({ pathname: "/invite/[code]", params: { code: clean } });
        }}
      />
    </View>
  );
}

/**
 * "Find an opponent": joins the queue and waits to be paired, either straight
 * away (someone was waiting) or later through `users/{uid}/matchFound`.
 */
function MatchmakingButton({
  uid,
  onError,
}: {
  uid: string;
  onError: (e: string) => void;
}) {
  const [searching, setSearching] = useState(false);
  const searchingRef = useRef(false);

  const stop = useCallback(() => {
    searchingRef.current = false;
    setSearching(false);
    leaveQueue(uid).catch(() => {});
  }, [uid]);

  const found = useCallback(
    (matchId: string) => {
      searchingRef.current = false;
      setSearching(false);
      clearMatchFound(uid).catch(() => {});
      openMatch(matchId);
    },
    [uid],
  );

  const join = useCallback(async () => {
    const { matchId } = await joinQueue({});
    if (matchId) found(matchId);
  }, [found]);

  const start = async () => {
    try {
      await clearMatchFound(uid);
      searchingRef.current = true;
      setSearching(true);
      await armQueueDisconnect(uid);
      await join();
    } catch (e) {
      stop();
      onError(onlineErrorMessage(e));
    }
  };

  // While searching: listen for a pairing and keep the queue entry fresh.
  useEffect(() => {
    if (!searching) return;
    const unsubscribe = subscribeMatchFound(uid, (matchId) => {
      if (searchingRef.current) found(matchId);
    });
    const refresh = setInterval(() => {
      if (searchingRef.current) join().catch(() => {});
    }, QUEUE_REFRESH_MS);
    return () => {
      unsubscribe();
      clearInterval(refresh);
    };
  }, [searching, uid, found, join]);

  // Leaving the screen ends the search.
  useEffect(() => () => {
    if (searchingRef.current) leaveQueue(uid).catch(() => {});
  }, [uid]);

  if (!searching) return <PrimaryButton label="Find an opponent" onPress={start} />;
  return (
    <ThemedView type="backgroundElement" style={styles.searching}>
      <ActivityIndicator />
      <ThemedText type="small" style={styles.flex}>
        Looking for an opponent near your rating…
      </ThemedText>
      <Pressable onPress={stop} hitSlop={8}>
        <ThemedText type="smallBold">Cancel</ThemedText>
      </Pressable>
    </ThemedView>
  );
}

function PlayerSearch({
  selfUid,
  onChallenge,
  busyUid,
}: {
  selfUid: string | undefined;
  onChallenge: (p: Profile) => void;
  busyUid: string | null;
}) {
  const [text, setText] = useState("");
  const [results, setResults] = useState<Profile[]>([]);

  useEffect(() => {
    let live = true;
    const timer = setTimeout(() => {
      searchPlayers(text)
        .then((r) => live && setResults(r.filter((p) => p.uid !== selfUid)))
        .catch(() => live && setResults([]));
    }, 300);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [text, selfUid]);

  return (
    <View style={styles.gap}>
      <Field
        label="Username"
        value={text}
        onChangeText={setText}
        autoCapitalize="none"
        autoCorrect={false}
        placeholder="Search by username"
      />
      {results.map((p) => (
        <ThemedView key={p.uid} type="backgroundElement" style={styles.row}>
          <View style={styles.flex}>
            <ThemedText type="smallBold">@{p.username}</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              Rating {p.rating}
            </ThemedText>
          </View>
          <SmallButton
            label={busyUid === p.uid ? "Sending…" : "Challenge"}
            onPress={() => onChallenge(p)}
            disabled={busyUid !== null}
          />
        </ThemedView>
      ))}
      {text.trim().length >= 2 && results.length === 0 ? (
        <ThemedText type="small" themeColor="textSecondary">
          No players found.
        </ThemedText>
      ) : null}
    </View>
  );
}

function InboxRow({
  entry,
  busy,
  onAccept,
  onDecline,
}: {
  entry: InboxEntry;
  busy: boolean;
  onAccept: () => void;
  onDecline: () => void;
}) {
  return (
    <ThemedView type="backgroundElement" style={styles.row}>
      <View style={styles.flex}>
        <ThemedText type="smallBold">{entry.fromName}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          wants to play
        </ThemedText>
      </View>
      {busy ? (
        <ActivityIndicator />
      ) : (
        <>
          <Pressable onPress={onDecline} hitSlop={8} style={styles.textButton}>
            <ThemedText type="small" themeColor="textSecondary">
              Decline
            </ThemedText>
          </Pressable>
          <SmallButton label="Accept" onPress={onAccept} />
        </>
      )}
    </ThemedView>
  );
}

function LobbyRow({
  entry,
  onOpen,
  onCancel,
}: {
  entry: LobbyEntry;
  onOpen: () => void;
  onCancel: () => void;
}) {
  const theme = useTheme();
  const waiting = entry.status === "waiting";
  const subtitle = waiting
    ? entry.opponentName
      ? `Waiting for ${entry.opponentName} to accept`
      : "Waiting for your friend to open the link"
    : entry.yourTurn
      ? "Your move"
      : "Their move";
  return (
    <Pressable onPress={onOpen}>
      <ThemedView type="backgroundElement" style={styles.row}>
        <View
          style={[
            styles.turnDot,
            { backgroundColor: entry.yourTurn ? theme.primary : "transparent" },
          ]}
        />
        <View style={styles.flex}>
          <ThemedText type="smallBold">
            {entry.opponentName ? `vs ${entry.opponentName}` : "Open invite"}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {subtitle}
          </ThemedText>
        </View>
        {waiting ? (
          <Pressable onPress={onCancel} hitSlop={8} style={styles.textButton}>
            <ThemedText type="small" themeColor="textSecondary">
              Cancel
            </ThemedText>
          </Pressable>
        ) : null}
      </ThemedView>
    </Pressable>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.gap}>
      <ThemedText type="small" themeColor="textSecondary" style={styles.sectionTitle}>
        {title.toUpperCase()}
      </ThemedText>
      {children}
    </View>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  return (
    <ThemedView type="backgroundElement" style={styles.card}>
      {children}
    </ThemedView>
  );
}

function Message({ text, tone }: { text: string; tone: "error" | "info" }) {
  return (
    <ThemedText
      type="small"
      style={tone === "error" ? { color: "#E24242" } : undefined}
      themeColor={tone === "error" ? undefined : "primary"}
    >
      {text}
    </ThemedText>
  );
}

function SmallButton({
  label,
  onPress,
  disabled,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  const theme = useTheme();
  return (
    <Pressable onPress={onPress} disabled={disabled}>
      {({ pressed }) => (
        <View
          style={[
            styles.smallButton,
            { backgroundColor: theme.primary },
            (pressed || disabled) && styles.dim,
          ]}
        >
          <ThemedText type="smallBold" themeColor="onPrimary">
            {label}
          </ThemedText>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    padding: Spacing.three,
    gap: Spacing.four,
    maxWidth: 560,
    width: "100%",
    alignSelf: "center",
  },
  card: {
    padding: Spacing.three,
    borderRadius: Spacing.two,
    gap: Spacing.two,
  },
  gap: {
    gap: Spacing.two,
  },
  sectionTitle: {
    marginLeft: Spacing.one,
    letterSpacing: 0.5,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three,
    padding: Spacing.three,
    borderRadius: Spacing.two,
  },
  searching: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three,
    padding: Spacing.three,
    borderRadius: Spacing.two,
  },
  flex: {
    flex: 1,
  },
  joinRow: {
    alignItems: "flex-end",
  },
  cardRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three,
  },
  turnDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  textButton: {
    paddingHorizontal: Spacing.one,
  },
  smallButton: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: Spacing.two,
  },
  dim: {
    opacity: 0.6,
  },
});
