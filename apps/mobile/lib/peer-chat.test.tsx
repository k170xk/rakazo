// @vitest-environment jsdom

import type { ReactNode, Ref } from "react";
import { act, createElement, useImperativeHandle } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import PeerChat from "../app/peer-chat";

const { rpc, back, dismiss, replace, canDismiss, canGoBack, scrollToEnd, scrollProps, platform } =
  vi.hoisted(() => ({
    rpc: vi.fn(),
    back: vi.fn(),
    dismiss: vi.fn(),
    replace: vi.fn(),
    canDismiss: vi.fn(() => false),
    canGoBack: vi.fn(() => true),
    scrollToEnd: vi.fn(),
    scrollProps: {
      current: {} as { onContentSizeChange?: () => void; onScrollBeginDrag?: () => void },
    },
    platform: { OS: "android", Version: 34 as string | number },
  }));

vi.mock("../components/native-action-button", () => ({
  NativeActionButton: ({ label, onPress }: { label: string; onPress: () => void }) =>
    createElement("button", { type: "button", onClick: onPress }, label),
}));
vi.mock("../components/native-symbol", () => ({ NativeSymbol: () => null }));
vi.mock("../components/inline-image-attachment", () => ({ InlineImageAttachment: () => null }));
vi.mock("./artifact-open", () => ({ openMobileArtifact: vi.fn() }));
vi.mock("./api", () => ({ rpc }));
vi.mock("./side-insets", () => ({ useSideInsets: () => ({}) }));
vi.mock("./appearance", () => ({ mobileTokens: () => ({}) }));
vi.mock("./native", () => ({
  native: {},
  useResolvedAppearance: () => "light",
  useThemedStyles: (createStyles: () => unknown) => createStyles(),
}));
vi.mock("./i18n", () => ({ useI18n: () => ({ t: (text: string) => text }) }));
vi.mock("../components/glass-title", () => ({ glassHeaderOptions: () => ({}) }));
vi.mock("@rakazo/chat-ui/native", () => ({
  ChatMarkdown: ({ children }: { children: ReactNode }) => createElement("p", null, children),
}));
vi.mock("expo-router", () => ({
  Stack: {
    Screen: ({
      options,
    }: {
      options: {
        headerTitle: () => ReactNode;
        headerLeft?: () => ReactNode;
        headerTitleAlign?: string;
        gestureEnabled?: boolean;
        unstable_headerLeftItems?: () => { label: string; onPress: () => void }[];
      };
    }) =>
      createElement(
        "header",
        {
          "data-title-align": options.headerTitleAlign,
          "data-gesture": String(options.gestureEnabled),
        },
        options.headerTitle(),
        ...(options.unstable_headerLeftItems?.() ?? []).map((item) =>
          createElement(
            "button",
            {
              type: "button",
              "aria-label": item.label,
              "data-native-header": "true",
              onClick: item.onPress,
            },
            item.label,
          ),
        ),
        options.headerLeft?.(),
      ),
  },
  useRouter: () => ({ back, dismiss, replace, canDismiss, canGoBack }),
  useLocalSearchParams: () => ({ botId: "chief", botName: "Chief", peerBotId: "peer" }),
}));
vi.mock("react-native", () => {
  const view = ({ children }: { children?: ReactNode }) => createElement("div", null, children);
  return {
    StyleSheet: { create: (styles: unknown) => styles },
    ActivityIndicator: () => createElement("progress"),
    Pressable: ({
      children,
      onPress,
      accessibilityRole,
      accessibilityLabel,
    }: {
      children?: ReactNode;
      onPress?: () => void;
      accessibilityRole?: string;
      accessibilityLabel?: string;
    }) =>
      createElement(
        "button",
        {
          type: "button",
          role: accessibilityRole,
          "aria-label": accessibilityLabel,
          onClick: onPress,
        },
        children,
      ),
    Platform: platform,
    Text: view,
    View: view,
    ScrollView: ({
      ref,
      children,
      ...props
    }: {
      ref?: Ref<unknown>;
      children?: ReactNode;
      onContentSizeChange?: () => void;
      onScrollBeginDrag?: () => void;
    }) => {
      useImperativeHandle(ref, () => ({ scrollToEnd }));
      scrollProps.current = props;
      return createElement("div", null, children);
    },
  };
});

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = "";
  rpc.mockReset();
  back.mockReset();
  dismiss.mockReset();
  replace.mockReset();
  canDismiss.mockReset();
  canGoBack.mockReset();
  canDismiss.mockReturnValue(false);
  canGoBack.mockReturnValue(true);
  platform.OS = "android";
  platform.Version = 34;
  scrollToEnd.mockReset();
});

async function open() {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  rpc.mockResolvedValue({
    messages: Array.from({ length: 40 }, (_, index) => ({
      id: `message-${index}`,
      createdAt: new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString(),
      blocks: [
        {
          kind: "bot_message_sent",
          toBotId: "peer",
          toBotName: "Researcher",
          text: `note ${index}`,
        },
      ],
    })),
    olderCursor: null,
  });
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root?.render(createElement(PeerChat)));
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
  return container;
}

it("opens the exchange at its latest message", async () => {
  const screen = await open();
  expect(screen.textContent).toContain("note 39");

  act(() => scrollProps.current.onContentSizeChange?.());

  expect(scrollToEnd).toHaveBeenCalledWith({ animated: false });
});

it("leaves the position alone once the reader scrolls", async () => {
  await open();

  act(() => {
    scrollProps.current.onScrollBeginDrag?.();
    scrollProps.current.onContentSizeChange?.();
  });

  expect(scrollToEnd).not.toHaveBeenCalled();
});

it("names both agents in the header and closes the read-only chat", async () => {
  const screen = await open();
  expect(screen.textContent).toContain("Chief⇄Researcher");
  expect(screen.querySelector("header")?.dataset.titleAlign).toBe("center");
  const close = screen.querySelector<HTMLButtonElement>('header button[aria-label="Close"]');
  expect(close).not.toBeNull();
  expect(close?.getAttribute("role")).toBe("button");
  expect(close?.textContent).toBe("");
  act(() => close?.click());
  expect(back).toHaveBeenCalledOnce();
  expect(screen.querySelector("header")?.dataset.gesture).toBe("true");
});

it("closes from a native bar button on iOS 26, where a custom header view is not shown", async () => {
  platform.OS = "ios";
  platform.Version = "26.0";
  const screen = await open();
  const buttons = [...screen.querySelectorAll<HTMLButtonElement>("header button")];
  expect(buttons).toHaveLength(1);
  expect(buttons[0]?.dataset.nativeHeader).toBe("true");
  expect(buttons[0]?.textContent).toBe("Close");
  act(() => buttons[0]?.click());
  expect(back).toHaveBeenCalledOnce();
});

it("leaves for home when the chat was opened with nothing behind it", async () => {
  canGoBack.mockReturnValue(false);
  const screen = await open();
  const close = screen.querySelector<HTMLButtonElement>('header button[aria-label="Close"]');
  act(() => close?.click());
  expect(back).not.toHaveBeenCalled();
  expect(replace).toHaveBeenCalledWith("/");
});

it("dismisses when the chat is a sheet over another screen", async () => {
  canDismiss.mockReturnValue(true);
  const screen = await open();
  const close = screen.querySelector<HTMLButtonElement>('header button[aria-label="Close"]');
  act(() => close?.click());
  expect(dismiss).toHaveBeenCalledOnce();
  expect(back).not.toHaveBeenCalled();
});
