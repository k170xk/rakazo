// @vitest-environment jsdom

import { spaceIsWaiting, spaceSwitcherUsesSegments, spaceSwitcherVisible } from "@rakazo/core";
import type { CSSProperties, ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SpaceSwitcher } from "../components/space-switcher";
import type { InboxSpace } from "./inbox-spaces";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
vi.stubGlobal("__DEV__", false);

vi.mock("./api", () => ({
  adoptDeletedSpaceFallback: vi.fn(),
  rpc: vi.fn(),
  selectedSpaceId: vi.fn(),
  selectSpace: vi.fn(),
}));

vi.mock("react-native", () => ({
  Platform: { OS: "ios" },
  View: ({
    children,
    testID,
    style,
  }: {
    children?: ReactNode;
    testID?: string;
    style?: CSSProperties | CSSProperties[];
  }) => (
    <div data-testid={testID} style={Object.assign({}, ...(Array.isArray(style) ? style : [style]))}>
      {children}
    </div>
  ),
  Text: ({
    children,
    style,
  }: {
    children?: ReactNode;
    style?: CSSProperties | CSSProperties[];
    numberOfLines?: number;
  }) => <span style={Object.assign({}, ...(Array.isArray(style) ? style : [style]))}>{children}</span>,
  Pressable: ({
    children,
    accessibilityLabel,
    disabled,
    style,
  }: {
    children?: ReactNode;
    accessibilityLabel?: string;
    disabled?: boolean;
    style?: CSSProperties | ((state: { pressed: boolean }) => CSSProperties | CSSProperties[]);
  }) => {
    const resolved =
      typeof style === "function" ? style({ pressed: false }) : style;
    return (
      <button
        type="button"
        aria-label={accessibilityLabel}
        disabled={disabled}
        style={Object.assign({}, ...(Array.isArray(resolved) ? resolved : [resolved]))}
      >
        {children}
      </button>
    );
  },
}));

vi.mock("@expo/ui/community/menu", () => ({
  MenuView: ({ children }: { children?: ReactNode }) => children,
}));

vi.mock("expo-router", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("../components/native-segmented-control", () => ({
  NativeSegmentedControl: ({
    options,
    onChange,
    value,
  }: {
    options: { value: string; label: string }[];
    onChange: (value: string) => void;
    value: string;
  }) => (
    <div data-testid="space-switcher-segments">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          data-testid={`space-switcher-item-${option.value}`}
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  ),
}));

vi.mock("../components/native-symbol", () => ({
  NativeSymbol: () => null,
}));

vi.mock("../lib/i18n", () => ({
  useI18n: () => ({
    t: (text: string) => text,
  }),
}));

vi.mock("../lib/appearance", () => ({
  mobileTokens: () => ({
    border: "#ccc",
    background: "#fff",
    foreground: "#000",
    accent: "#eee",
    primary: "#111",
  }),
  resolveMobileAppearance: () => "light",
}));

vi.mock("../lib/native", () => ({
  useMobileTokens: () => ({
    border: "#ccc",
    background: "#fff",
    foreground: "#000",
    accent: "#eee",
    primary: "#111",
  }),
  useThemedStyles: (create: () => Record<string, unknown>) => create(),
}));

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

function space(id: string, name: string, waiting = false): InboxSpace {
  return {
    id,
    name,
    isDefault: id === "a",
    hasContent: true,
    canDelete: id !== "a",
    bots: [
      {
        id: `${id}-bot`,
        name: "Helper",
        preview: "",
        color: "gray",
        computerMode: "team",
        notifyOnFinish: true,
        threadId: `${id}-thread`,
        pinned: false,
        status: waiting ? "waiting_input" : "idle",
        sectionId: null,
        archivedAt: null,
        unread: waiting,
        updatedAt: "2026-01-01T00:00:00.000Z",
        modelProvider: null,
        modelId: null,
        thinkingLevel: null,
        autoSpeak: false,
        fleetManagement: false,
      },
    ],
    groups: [],
    botSections: [],
  };
}

describe("SpaceSwitcher", () => {
  it("stays hidden for one space and segments two", async () => {
    expect(spaceSwitcherVisible(1)).toBe(false);
    expect(spaceSwitcherUsesSegments(2)).toBe(true);
    await act(async () =>
      root.render(
        <SpaceSwitcher
          spaces={[space("a", "Personal")]}
          activeSpaceId="a"
          onSelect={vi.fn()}
          onDelete={vi.fn()}
        />,
      ),
    );
    expect(host.querySelector('[data-testid="space-switcher"]')).toBeNull();
  });

  it("switches with one tap and marks a waiting space", async () => {
    const onSelect = vi.fn();
    const spaces = [space("a", "Personal"), space("b", "Client", true)];
    expect(spaceIsWaiting(spaces[1]!)).toBe(true);
    await act(async () =>
      root.render(
        <SpaceSwitcher spaces={spaces} activeSpaceId="a" onSelect={onSelect} onDelete={vi.fn()} />,
      ),
    );
    expect(host.querySelector('[data-testid="space-switcher"]')).toBeTruthy();
    expect(host.querySelector('[data-testid="space-waiting-dot"]')).toBeTruthy();
    await act(async () => {
      host.querySelector<HTMLElement>('[data-testid="space-switcher-item-b"]')?.click();
    });
    expect(onSelect).toHaveBeenCalledWith("b");
  });
});
