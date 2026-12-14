// @vitest-environment jsdom

import type { ReactNode } from "react";
import { act, createRef } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SpaceSwitcher, spaceLandingPath } from "./space-switcher";

vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray, ...values: unknown[]) =>
    parts.reduce((text, part, index) => `${text}${index > 0 ? values[index - 1] : ""}${part}`, "");
  return { useLingui: () => ({ t }), Trans: ({ children }: { children: ReactNode }) => children };
});

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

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

function space(
  id: string,
  name: string,
  options: {
    unread?: boolean;
    status?: string;
    bots?: { id: string; unread?: boolean; status?: string }[];
    groups?: { id: string; unread?: boolean }[];
  } = {},
) {
  return {
    id,
    name,
    bots: options.bots ?? [
      { id: `${id}-bot`, unread: options.unread ?? false, status: options.status ?? "idle" },
    ],
    groups: options.groups ?? [],
  };
}

async function renderSwitcher(
  spaces: ReturnType<typeof space>[],
  activeSpaceId: string,
  openSpaceChat = vi.fn(),
) {
  const setSpaceMenu = vi.fn();
  const spaceMenuAnchor = createRef<HTMLElement | null>();
  await act(async () =>
    root.render(
      <SpaceSwitcher
        spaces={spaces}
        activeSpaceId={activeSpaceId}
        openSpaceChat={openSpaceChat}
        spaceMenuAnchor={spaceMenuAnchor}
        setSpaceMenu={setSpaceMenu}
      />,
    ),
  );
  return { openSpaceChat, setSpaceMenu };
}

describe("spaceLandingPath", () => {
  it("opens the first chat, or onboarding when the space is empty", () => {
    expect(spaceLandingPath({ bots: [{ id: "bot-1" }], groups: [] })).toBe("/app/bot-1");
    expect(spaceLandingPath({ bots: [], groups: [{ id: "group-1" }] })).toBe("/app/g/group-1");
    expect(spaceLandingPath({ bots: [], groups: [] })).toBe("/onboarding");
  });
});

describe("SpaceSwitcher", () => {
  it("stays hidden when there is only one space", async () => {
    await renderSwitcher([space("a", "Personal")], "a");
    expect(host.querySelector('[data-testid="space-switcher"]')).toBeNull();
  });

  it("segments two spaces and switches with one tap", async () => {
    const { openSpaceChat } = await renderSwitcher(
      [space("a", "Personal"), space("b", "Client", { unread: true })],
      "a",
    );
    expect(host.querySelector('[data-testid="space-switcher"]')).toBeTruthy();
    expect(host.querySelector('[data-testid="space-waiting-dot"]')).toBeTruthy();
    await act(async () => {
      host.querySelector<HTMLElement>('[data-testid="space-switcher-item-b"]')?.click();
    });
    expect(openSpaceChat).toHaveBeenCalledWith("b", "/app/b-bot");
  });

  it("shows the current space and a waiting mark when there are four spaces", async () => {
    await renderSwitcher(
      [
        space("a", "One"),
        space("b", "Two"),
        space("c", "Three"),
        space("d", "Four", { status: "waiting_input" }),
      ],
      "a",
    );
    const trigger = host.querySelector('[data-testid="space-switcher"]');
    expect(trigger?.textContent).toContain("One");
    expect(host.querySelector('[data-testid="space-waiting-dot"]')).toBeTruthy();
    // Four spaces use a menu trigger rather than side-by-side segments.
    expect(host.querySelector('[data-testid="space-switcher-item-b"]')).toBeNull();
  });
});
