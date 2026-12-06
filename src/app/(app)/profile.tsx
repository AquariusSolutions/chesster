import * as ImagePicker from "expo-image-picker";
import { useEffect, useState } from "react";
import {
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";

import { AvatarPicker } from "@/components/avatar-picker";
import { Field, PrimaryButton } from "@/components/auth-ui";
import { Segmented } from "@/components/segmented";
import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { UsernameEditor } from "@/components/username-editor";
import {
  BOARD_THEME_OPTIONS,
  BOARD_THEMES,
} from "@/constants/board-themes";
import { Spacing } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { useProfile } from "@/hooks/use-online";
import {
  avatarRemoveRequested,
  avatarUpdateRequested,
  clearAuthError,
  deleteAccountRequested,
  reauthCancelled,
  signOutRequested,
} from "@/store/authSlice";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  setBoardTheme,
  setThemePreference,
  ThemePreference,
} from "@/store/settingsSlice";

/** Square crop at modest quality — the avatar renders at 96pt. */
const PHOTO_OPTIONS: ImagePicker.ImagePickerOptions = {
  mediaTypes: ["images"],
  allowsEditing: true,
  aspect: [1, 1],
  quality: 0.7,
};

const THEME_OPTIONS: { value: ThemePreference; label: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

export default function ProfileScreen() {
  const theme = useTheme();
  const dispatch = useAppDispatch();
  const user = useAppSelector((s) => s.auth.user);
  const photoUpdating = useAppSelector((s) => s.auth.photoUpdating);
  const reauthNeeded = useAppSelector((s) => s.auth.reauthNeeded);
  const errorText = useAppSelector((s) => s.auth.error);
  const boardTheme = useAppSelector((s) => s.settings.boardTheme);
  const themePreference = useAppSelector((s) => s.settings.themePreference);

  const [reauthPassword, setReauthPassword] = useState("");
  const [editingName, setEditingName] = useState(false);

  // Surface errors that aren't already shown inline in the re-auth modal —
  // notably a profile photo rejected by NSFW moderation.
  useEffect(() => {
    if (errorText && !reauthNeeded) {
      Alert.alert("Update failed", errorText);
      dispatch(clearAuthError());
    }
  }, [errorText, reauthNeeded, dispatch]);

  const isGuest = !user || user.isAnonymous;
  const profile = useProfile(isGuest ? undefined : user?.uid);
  const name =
    user?.displayName ||
    (user?.isAnonymous ? "Guest" : user?.email) ||
    "Player";
  const subtitle = user?.isAnonymous ? "Playing as guest" : user?.email ?? "";
  const initial = name.charAt(0).toUpperCase();

  const applyResult = (result: ImagePicker.ImagePickerResult) => {
    if (!result.canceled) {
      dispatch(avatarUpdateRequested(result.assets[0].uri));
    }
  };

  const takePhoto = async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      Alert.alert(
        "Permission needed",
        "Allow camera access to take a profile picture.",
      );
      return;
    }
    applyResult(await ImagePicker.launchCameraAsync(PHOTO_OPTIONS));
  };

  const pickFromLibrary = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert(
        "Permission needed",
        "Allow photo access to set a profile picture.",
      );
      return;
    }
    applyResult(await ImagePicker.launchImageLibraryAsync(PHOTO_OPTIONS));
  };

  const confirmDelete = () => {
    Alert.alert(
      "Delete account",
      "This permanently deletes your account and saved games. This can't be undone.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => dispatch(deleteAccountRequested()),
        },
      ],
    );
  };

  return (
    <ThemedView style={styles.container}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <AvatarPicker
            photoURL={user?.photoURL}
            initial={initial}
            updating={photoUpdating}
            onTakePhoto={takePhoto}
            onChooseFromLibrary={pickFromLibrary}
            onRemovePhoto={
              user?.photoURL
                ? () => dispatch(avatarRemoveRequested())
                : undefined
            }
          />
          <ThemedText type="subtitle">{name}</ThemedText>
          {subtitle ? (
            <ThemedText type="small" themeColor="textSecondary">
              {subtitle}
            </ThemedText>
          ) : null}
        </View>

        <View style={styles.section}>
          <ThemedText type="smallBold" themeColor="textSecondary">
            APPEARANCE
          </ThemedText>
          <Segmented
            label="Theme"
            value={themePreference}
            options={THEME_OPTIONS}
            onChange={(value) => dispatch(setThemePreference(value))}
          />
        </View>

        <View style={styles.section}>
          <ThemedText type="smallBold" themeColor="textSecondary">
            BOARD
          </ThemedText>
          <View style={styles.boardGrid}>
            {BOARD_THEME_OPTIONS.map((option) => {
              const p = BOARD_THEMES[option.value];
              const active = option.value === boardTheme;
              return (
                <Pressable
                  key={option.value}
                  style={styles.boardOption}
                  onPress={() => dispatch(setBoardTheme(option.value))}
                >
                  <View style={[styles.swatch, active && [styles.swatchActive, { borderColor: theme.primary }]]}>
                    <View style={styles.swatchRow}>
                      <View style={[styles.cell, { backgroundColor: p.light }]} />
                      <View style={[styles.cell, { backgroundColor: p.dark }]} />
                    </View>
                    <View style={styles.swatchRow}>
                      <View style={[styles.cell, { backgroundColor: p.dark }]} />
                      <View style={[styles.cell, { backgroundColor: p.light }]} />
                    </View>
                  </View>
                  <ThemedText type={active ? "smallBold" : "small"}>
                    {option.label}
                  </ThemedText>
                </Pressable>
              );
            })}
          </View>
        </View>

        {/*
          Account actions are for signed-in users only; guests have none. Hidden
          via display (not unmounted) so the screen's view tree stays
          structurally constant when auth state flips underneath the auth modal,
          which otherwise crashes Fabric on the New Architecture.
        */}
        <View style={[styles.section, isGuest && styles.hidden]}>
          <ThemedText type="smallBold" themeColor="textSecondary">
            ACCOUNT
          </ThemedText>
          <ThemedView type="backgroundElement" style={styles.usernameCard}>
            <View style={styles.usernameRow}>
              <View style={styles.flex}>
                <ThemedText type="small" themeColor="textSecondary">
                  Username
                </ThemedText>
                <ThemedText type="smallBold">
                  {profile === undefined
                    ? "…"
                    : profile.username
                      ? `@${profile.username}`
                      : "Not set — pick one to play online"}
                </ThemedText>
              </View>
              <Pressable
                onPress={() => setEditingName((v) => !v)}
                disabled={profile === undefined}
                style={({ pressed }) => [styles.changeButton, { backgroundColor: theme.primary }, pressed && styles.dim]}
              >
                <ThemedText type="smallBold" themeColor="onPrimary">
                  {editingName ? "Close" : profile?.username ? "Change" : "Set"}
                </ThemedText>
              </Pressable>
            </View>
            {editingName && profile ? (
              <UsernameEditor
                current={profile.username}
                onDone={() => setEditingName(false)}
              />
            ) : null}
          </ThemedView>
          <Pressable
            onPress={() => dispatch(signOutRequested())}
            style={({ pressed }) => [styles.signOutButton, pressed && styles.dim]}
          >
            <ThemedText type="smallBold">Sign out</ThemedText>
          </Pressable>
          <Pressable
            onPress={confirmDelete}
            style={({ pressed }) => [styles.deleteButton, pressed && styles.dim]}
          >
            <ThemedText type="smallBold" style={styles.deleteText}>
              Delete account
            </ThemedText>
          </Pressable>
        </View>
      </ScrollView>

      <Modal
        transparent
        visible={reauthNeeded}
        animationType="fade"
        onRequestClose={() => dispatch(reauthCancelled())}
      >
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => dispatch(reauthCancelled())}
        >
          <Pressable onPress={() => {}}>
            <ThemedView type="backgroundElement" style={styles.reauthCard}>
              <ThemedText type="smallBold">Confirm your password</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                For security, re-enter your password to delete your account.
              </ThemedText>
              <Field
                label="Password"
                value={reauthPassword}
                onChangeText={setReauthPassword}
                secureTextEntry
                autoCapitalize="none"
              />
              {errorText ? (
                <ThemedText type="small" style={styles.deleteText}>
                  {errorText}
                </ThemedText>
              ) : null}
              <View style={styles.reauthButtons}>
                <Pressable
                  style={styles.reauthCancel}
                  onPress={() => {
                    dispatch(reauthCancelled());
                    setReauthPassword("");
                  }}
                >
                  <ThemedText type="smallBold">Cancel</ThemedText>
                </Pressable>
                <View style={styles.reauthConfirm}>
                  <PrimaryButton
                    label="Delete"
                    disabled={reauthPassword.length === 0}
                    onPress={() => {
                      dispatch(deleteAccountRequested(reauthPassword));
                      setReauthPassword("");
                    }}
                  />
                </View>
              </View>
            </ThemedView>
          </Pressable>
        </Pressable>
      </Modal>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  usernameCard: {
    padding: Spacing.three,
    borderRadius: Spacing.two,
    gap: Spacing.three,
  },
  usernameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three,
  },
  flex: {
    flex: 1,
  },
  changeButton: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: Spacing.two,
  },
  container: {
    flex: 1,
  },
  content: {
    padding: Spacing.four,
    gap: Spacing.five,
  },
  header: {
    alignItems: "center",
    gap: Spacing.one,
  },
  section: {
    gap: Spacing.three,
  },
  signOutButton: {
    alignItems: "center",
    paddingVertical: Spacing.three,
    borderRadius: Spacing.two,
    borderWidth: 1,
    borderColor: "rgba(127, 127, 127, 0.4)",
  },
  deleteButton: {
    alignItems: "center",
    paddingVertical: Spacing.three,
    borderRadius: Spacing.two,
    borderWidth: 1,
    borderColor: "#E24242",
  },
  deleteText: {
    color: "#E24242",
  },
  dim: {
    opacity: 0.6,
  },
  hidden: {
    display: "none",
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.5)",
    alignItems: "center",
    justifyContent: "center",
    padding: Spacing.four,
  },
  reauthCard: {
    gap: Spacing.three,
    padding: Spacing.four,
    borderRadius: Spacing.three,
    minWidth: 300,
  },
  reauthButtons: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three,
    marginTop: Spacing.one,
  },
  reauthCancel: {
    paddingVertical: Spacing.three,
    paddingHorizontal: Spacing.two,
  },
  reauthConfirm: {
    flex: 1,
  },
  boardGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: Spacing.four,
  },
  boardOption: {
    alignItems: "center",
    gap: Spacing.one,
  },
  swatch: {
    width: 64,
    height: 64,
    borderRadius: Spacing.two,
    overflow: "hidden",
    borderWidth: 2,
    borderColor: "transparent",
  },
  swatchActive: {
  },
  swatchRow: {
    flexDirection: "row",
    flex: 1,
  },
  cell: {
    flex: 1,
  },
});
