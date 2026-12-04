import { Modal, Pressable, StyleSheet, Text } from "react-native";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { Spacing } from "@/constants/theme";
import { Move, PieceType } from "@/lib/chess";

// Trailing U+FE0E forces monochrome text rendering so the color tint applies
// (otherwise these render as color emoji and white pieces come out black).
const VS_TEXT = "︎";
const GLYPHS: Record<PieceType, string> = {
  k: "♚" + VS_TEXT,
  q: "♛" + VS_TEXT,
  r: "♜" + VS_TEXT,
  b: "♝" + VS_TEXT,
  n: "♞" + VS_TEXT,
  p: "♟" + VS_TEXT,
};

const PROMOTION_CHOICES: PieceType[] = ["q", "r", "b", "n"];

/**
 * Asks which piece a pawn promotes to. `moves` are the candidate promotion
 * moves for one pawn push; null hides the picker.
 */
export function PromotionPicker({
  moves,
  onPick,
  onCancel,
}: {
  moves: Move[] | null;
  onPick: (move: Move) => void;
  onCancel: () => void;
}) {
  const color = moves?.[0]?.piece.color;
  return (
    <Modal transparent visible={!!moves} animationType="fade">
      <Pressable style={styles.modalBackdrop} onPress={onCancel}>
        <ThemedView type="backgroundElement" style={styles.promotionCard}>
          <ThemedText type="smallBold">Promote to</ThemedText>
          <ThemedView style={styles.promotionChoices}>
            {PROMOTION_CHOICES.map((type) => (
              <Pressable
                key={type}
                style={styles.promotionChoice}
                onPress={() => {
                  const move = moves?.find((m) => m.promotion === type);
                  if (move) onPick(move);
                }}
              >
                <Text
                  style={[
                    styles.promotionGlyph,
                    color === "w" ? styles.whiteGlyph : styles.blackGlyph,
                  ]}
                >
                  {GLYPHS[type]}
                </Text>
              </Pressable>
            ))}
          </ThemedView>
        </ThemedView>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  whiteGlyph: {
    color: "#FFFFFF",
    textShadowColor: "rgba(0, 0, 0, 0.45)",
    textShadowRadius: 2,
    textShadowOffset: { width: 0, height: 1 },
  },
  blackGlyph: {
    color: "#1F1F1F",
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.5)",
    alignItems: "center",
    justifyContent: "center",
  },
  promotionCard: {
    alignItems: "center",
    gap: Spacing.three,
    padding: Spacing.four,
    borderRadius: Spacing.three,
  },
  promotionChoices: {
    flexDirection: "row",
    gap: Spacing.two,
    backgroundColor: "transparent",
  },
  promotionChoice: {
    padding: Spacing.two,
  },
  promotionGlyph: {
    fontSize: 40,
  },
});
