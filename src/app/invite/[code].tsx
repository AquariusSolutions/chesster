import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet } from "react-native";

import { PrimaryButton, SecondaryButton } from "@/components/auth-ui";
import { GetAppBanner } from "@/components/get-app-banner";
import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { Spacing } from "@/constants/theme";
import { acceptInvite, Invite, loadInvite, onlineErrorMessage } from "@/lib/online";
import { useAppSelector } from "@/store/hooks";

/**
 * Landing page for a shared invite link (/invite/CODE). Opens in the app on
 * Android (App Links) and in the browser everywhere else; guests can accept —
 * they're signed in anonymously in the background.
 */
export default function InviteScreen() {
  const { code } = useLocalSearchParams<{ code: string }>();
  const uid = useAppSelector((s) => s.auth.user?.uid);
  const [invite, setInvite] = useState<Invite | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [accepting, setAccepting] = useState(false);

  useEffect(() => {
    // The invite node is readable only once signed in (guests included).
    if (!uid || !code) return;
    let live = true;
    loadInvite(code)
      .then((found) => live && setInvite(found && found.expiresAt > Date.now() ? found : null))
      .catch(() => live && setInvite(null));
    return () => {
      live = false;
    };
  }, [uid, code]);

  const openGame = (matchId: string) =>
    router.replace({ pathname: "/match/[id]", params: { id: matchId } });

  if (!uid || invite === undefined) {
    return (
      <Shell code={code}>
        <ActivityIndicator />
      </Shell>
    );
  }

  if (!invite) {
    return (
      <Shell code={code}>
        <ThemedText type="subtitle" style={styles.title}>
          Invite not found
        </ThemedText>
        <ThemedText themeColor="textSecondary" style={styles.text}>
          This invite has expired or was already used. Ask your friend for a new link.
        </ThemedText>
        <SecondaryButton label="Play online" onPress={() => router.replace("/online")} />
      </Shell>
    );
  }

  if (invite.from === uid) {
    return (
      <Shell code={code}>
        <ThemedText type="subtitle" style={styles.title}>
          This is your invite
        </ThemedText>
        <ThemedText themeColor="textSecondary" style={styles.text}>
          Send the link to a friend — the game starts when they open it.
        </ThemedText>
        <PrimaryButton label="Go to the game" onPress={() => openGame(invite.matchId)} />
      </Shell>
    );
  }

  const yourColor = invite.hostColor === "w" ? "Black" : "White";
  return (
    <Shell code={code}>
      <ThemedText type="subtitle" style={styles.title}>
        {invite.fromName} challenged you
      </ThemedText>
      <ThemedText themeColor="textSecondary" style={styles.text}>
        You&apos;ll play {yourColor}.
      </ThemedText>
      {error ? (
        <ThemedText type="small" style={styles.error}>
          {error}
        </ThemedText>
      ) : null}
      <PrimaryButton
        label="Accept and play"
        loading={accepting}
        onPress={async () => {
          setAccepting(true);
          setError(null);
          try {
            const { matchId } = await acceptInvite({ code: invite.code });
            openGame(matchId);
          } catch (e) {
            setError(onlineErrorMessage(e));
          } finally {
            setAccepting(false);
          }
        }}
      />
      <SecondaryButton label="Not now" onPress={() => router.replace("/")} />
    </Shell>
  );
}

/** Page frame; on the web it also offers the app (open it, or install it). */
function Shell({ code, children }: { code?: string; children: React.ReactNode }) {
  return (
    <ThemedView style={styles.center}>
      {code ? <GetAppBanner code={code.toUpperCase()} /> : null}
      {children}
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: "stretch",
    justifyContent: "center",
    gap: Spacing.three,
    padding: Spacing.four,
    maxWidth: 480,
    width: "100%",
    alignSelf: "center",
  },
  title: {
    textAlign: "center",
  },
  text: {
    textAlign: "center",
  },
  error: {
    color: "#E24242",
    textAlign: "center",
  },
});
