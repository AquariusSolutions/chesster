import { Linking, Platform, Pressable, StyleSheet, View } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { OnPrimary, Primary, Spacing } from "@/constants/theme";

const PACKAGE = "com.aquariussolutions.chesster";
const HOST = "chesster.aquariussolutions.com.do";

const playStoreUrl = (code: string) =>
  `https://play.google.com/store/apps/details?id=${PACKAGE}&referrer=${encodeURIComponent(
    `invite=${code}`,
  )}`;

/**
 * Chrome on Android hands an intent:// link to the app when it's installed
 * and goes to the fallback (the Play Store listing) when it isn't. Naming the
 * package makes it work even before App Links verification has run.
 */
const intentUrl = (code: string) =>
  `intent://${HOST}/invite/${code}#Intent;scheme=https;package=${PACKAGE};` +
  `S.browser_fallback_url=${encodeURIComponent(playStoreUrl(code))};end`;

const isAndroidBrowser = () =>
  Platform.OS === "web" &&
  typeof navigator !== "undefined" &&
  /android/i.test(navigator.userAgent);

/**
 * Shown on the web invite page only: open the invite in the Chesster app, or
 * install it from Google Play. Inside the app this renders nothing.
 */
export function GetAppBanner({ code }: { code: string }) {
  if (Platform.OS !== "web") return null;
  const android = isAndroidBrowser();

  return (
    <ThemedView type="backgroundElement" style={styles.banner}>
      <ThemedText type="smallBold">Play in the Chesster app</ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        {android
          ? "Open this invite in the app — or get it free on Google Play if you don't have it yet."
          : `Chesster is on Google Play. On your phone, install it and enter code ${code} under Play online. You can also play right here in the browser.`}
      </ThemedText>
      <View style={styles.buttons}>
        {android ? (
          <Pressable
            style={({ pressed }) => [styles.button, pressed && styles.dim]}
            onPress={() => {
              window.location.href = intentUrl(code);
            }}
          >
            <ThemedText type="smallBold" style={{ color: OnPrimary }}>
              Open in app
            </ThemedText>
          </Pressable>
        ) : null}
        <Pressable
          style={({ pressed }) => [
            styles.button,
            android && styles.secondary,
            pressed && styles.dim,
          ]}
          onPress={() => Linking.openURL(playStoreUrl(code))}
        >
          <ThemedText type="smallBold" style={android ? undefined : { color: OnPrimary }}>
            Get it on Google Play
          </ThemedText>
        </Pressable>
      </View>
      {android ? (
        <ThemedText type="small" themeColor="textSecondary">
          Just installed it? Come back and tap Open in app, or enter code {code} under Play
          online.
        </ThemedText>
      ) : null}
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  banner: {
    padding: Spacing.three,
    borderRadius: Spacing.two,
    gap: Spacing.two,
  },
  buttons: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: Spacing.two,
  },
  button: {
    flexGrow: 1,
    alignItems: "center",
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two + 2,
    borderRadius: Spacing.two,
    backgroundColor: Primary,
  },
  secondary: {
    backgroundColor: "transparent",
    borderWidth: 1,
    borderColor: Primary,
  },
  dim: {
    opacity: 0.6,
  },
});
