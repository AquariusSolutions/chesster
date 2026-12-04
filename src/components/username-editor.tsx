import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { Field, PrimaryButton, SecondaryButton } from "@/components/auth-ui";
import { ThemedText } from "@/components/themed-text";
import { onlineErrorMessage, setUsername } from "@/lib/online";

const USERNAME_RE = /^[a-zA-Z0-9_]{3,20}$/;

/**
 * Claim or change the player's username. The server checks it's free and
 * releases the old one, so a change takes effect everywhere at once.
 */
export function UsernameEditor({
  current,
  onDone,
  onCancel,
}: {
  current: string | null;
  onDone?: (username: string) => void;
  onCancel?: () => void;
}) {
  const [name, setName] = useState(current ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const trimmed = name.trim();
  const unchanged = trimmed === current;

  const save = async () => {
    if (!USERNAME_RE.test(trimmed)) {
      setError("Use 3–20 letters, numbers or underscores.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const { username } = await setUsername({ username: trimmed });
      onDone?.(username);
    } catch (e) {
      setError(onlineErrorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={styles.gap}>
      <Field
        label="Username"
        value={name}
        onChangeText={(text) => {
          setName(text);
          setError(null);
        }}
        autoCapitalize="none"
        autoCorrect={false}
        placeholder="e.g. knight_rider"
        maxLength={20}
      />
      {error ? (
        <ThemedText type="small" style={styles.error}>
          {error}
        </ThemedText>
      ) : null}
      <PrimaryButton
        label={current ? "Save username" : "Save"}
        loading={saving}
        disabled={trimmed.length < 3 || unchanged}
        onPress={save}
      />
      {onCancel ? <SecondaryButton label="Cancel" onPress={onCancel} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  gap: {
    gap: 8,
  },
  error: {
    color: "#E24242",
  },
});
