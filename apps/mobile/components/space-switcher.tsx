import { MenuView } from "@expo/ui/community/menu";
import {
  spaceIsWaiting,
  spaceSwitcherUsesSegments,
  spaceSwitcherVisible,
} from "@rakazo/core";
import { useRouter } from "expo-router";
import { Pressable, Text, View } from "react-native";
import { mobileTokens, resolveMobileAppearance } from "../lib/appearance";
import { useI18n } from "../lib/i18n";
import type { InboxSpace } from "../lib/inbox-spaces";
import { canDeleteInboxSpace } from "../lib/inbox-spaces";
import { useMobileTokens, useThemedStyles } from "../lib/native";
import { NativeSegmentedControl } from "./native-segmented-control";
import { NativeSymbol } from "./native-symbol";

/** Sticky spaces control above Pinned: segments for two or three, a menu for more. */
export function SpaceSwitcher({
  spaces,
  activeSpaceId,
  busy,
  onSelect,
  onDelete,
}: {
  spaces: readonly InboxSpace[];
  activeSpaceId: string | undefined;
  busy?: boolean;
  onSelect: (spaceId: string) => void;
  onDelete: (space: InboxSpace) => void;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const appearance = resolveMobileAppearance();
  const tokens = useMobileTokens();
  const styles = useThemedStyles(createStyles);
  if (!spaceSwitcherVisible(spaces.length) || !activeSpaceId) return null;
  const active = spaces.find((space) => space.id === activeSpaceId) ?? spaces[0];
  if (!active) return null;
  const useSegments = spaceSwitcherUsesSegments(spaces.length);
  const otherWaiting = spaces.some(
    (space) => space.id !== activeSpaceId && spaceIsWaiting(space),
  );
  const spaceActions = [
    { id: "settings", title: t("Settings"), image: "gearshape" as const },
    ...(canDeleteInboxSpace(active)
      ? [
          {
            id: "delete",
            title: t("Delete space"),
            image: "trash" as const,
            attributes: { destructive: true as const, disabled: busy },
          },
        ]
      : []),
  ];
  const runSpaceAction = (event: string) => {
    if (event === "delete") onDelete(active);
    else
      router.push({
        pathname: "/space",
        params: { spaceId: active.id, name: active.name },
      });
  };

  if (useSegments) {
    return (
      <View style={styles.row} testID="space-switcher">
        <MenuView
          actions={spaceActions}
          shouldOpenOnLongPress
          colorScheme={appearance}
          onPressAction={({ nativeEvent }) => runSpaceAction(nativeEvent.event)}
        >
          <View style={styles.segments}>
            <NativeSegmentedControl
              accessibilityLabel={t("Spaces")}
              value={activeSpaceId}
              disabled={busy}
              onChange={(value) => {
                if (value !== activeSpaceId) onSelect(value);
              }}
              options={spaces.map((space) => ({ value: space.id, label: space.name }))}
            />
            <View pointerEvents="none" style={styles.dotOverlay}>
              {spaces.map((space) => {
                const waiting = space.id !== activeSpaceId && spaceIsWaiting(space);
                return (
                  <View key={space.id} style={styles.dotSlot}>
                    {waiting ? (
                      <View
                        accessibilityLabel={t("Waiting")}
                        style={[styles.dot, { backgroundColor: tokens.primary }]}
                        testID="space-waiting-dot"
                      />
                    ) : null}
                  </View>
                );
              })}
            </View>
          </View>
        </MenuView>
      </View>
    );
  }

  return (
    <View style={styles.row} testID="space-switcher">
      <MenuView
        actions={spaceActions}
        shouldOpenOnLongPress
        colorScheme={appearance}
        onPressAction={({ nativeEvent }) => runSpaceAction(nativeEvent.event)}
      >
        <MenuView
          actions={spaces.map((space) => ({
            id: space.id,
            title: space.name,
            state: space.id === activeSpaceId ? ("on" as const) : undefined,
            attributes: {
              disabled: busy,
            },
            ...(space.id !== activeSpaceId && spaceIsWaiting(space)
              ? { image: "circle.fill" as const }
              : {}),
          }))}
          colorScheme={appearance}
          onPressAction={({ nativeEvent }) => {
            if (nativeEvent.event !== activeSpaceId) onSelect(nativeEvent.event);
          }}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("Spaces")}
            disabled={busy}
            style={({ pressed }) => [styles.menuTrigger, pressed && styles.menuTriggerPressed]}
          >
            <Text style={styles.menuLabel} numberOfLines={1}>
              {active.name}
            </Text>
            {otherWaiting ? (
              <View
                accessibilityLabel={t("Waiting")}
                style={[styles.dot, styles.menuDot, { backgroundColor: tokens.primary }]}
                testID="space-waiting-dot"
              />
            ) : null}
            <NativeSymbol ios="chevron.up.chevron.down" android="unfold-more" size={16} />
          </Pressable>
        </MenuView>
      </MenuView>
    </View>
  );
}

function createStyles() {
  const tokens = mobileTokens();
  return {
    row: {
      paddingHorizontal: 16,
      paddingBottom: 8,
    },
    segments: {
      position: "relative" as const,
    },
    dotOverlay: {
      position: "absolute" as const,
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      flexDirection: "row" as const,
    },
    dotSlot: {
      flex: 1,
      alignItems: "flex-end" as const,
      paddingTop: 4,
      paddingRight: 6,
    },
    dot: {
      width: 6,
      height: 6,
      borderRadius: 3,
    },
    menuTrigger: {
      minHeight: 36,
      flexDirection: "row" as const,
      alignItems: "center" as const,
      gap: 8,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: tokens.border,
      backgroundColor: tokens.background,
      paddingHorizontal: 12,
    },
    menuTriggerPressed: {
      backgroundColor: tokens.accent,
    },
    menuLabel: {
      flex: 1,
      color: tokens.foreground,
      fontSize: 13,
      fontWeight: "600" as const,
    },
    menuDot: {
      marginRight: 2,
    },
  };
}
