import { describe, expect, it } from "vitest";
import {
  groupBotsForSidebar,
  reorderBotTo,
  spaceIsWaiting,
  spaceSwitcherUsesSegments,
  spaceSwitcherVisible,
} from "./bot-sections.js";

const sections = [
  { id: "work", name: "Work" },
  { id: "home", name: "Home" },
];

describe("groupBotsForSidebar", () => {
  it("labels only built-in groups and preserves keys and the heading-free list", () => {
    const labels = { pinned: "Angeheftet", unassigned: "Nicht zugewiesen" };
    const bots = [
      { id: "pin", pinned: true, sectionId: null },
      { id: "loose", pinned: false, sectionId: null },
    ];
    expect(
      groupBotsForSidebar(bots, [{ id: "custom", name: "Pinned" }], {
        labels,
        includeEmptySections: true,
      }).map(({ key, title }) => [key, title]),
    ).toEqual([
      ["pinned", labels.pinned],
      ["section:custom", "Pinned"],
      ["unassigned", labels.unassigned],
    ]);
    expect(groupBotsForSidebar([bots[1]!], [], { labels })[0]?.title).toBeNull();
  });
  it("keeps pinned agents in one top-level group without duplicating them", () => {
    const groups = groupBotsForSidebar(
      [
        { id: "pinned", pinned: true, sectionId: "home" },
        { id: "work", pinned: false, sectionId: "work" },
        { id: "home", pinned: false, sectionId: "home" },
        { id: "loose", pinned: false, sectionId: null },
      ],
      sections,
    );

    expect(groups.map((group) => [group.title, group.bots.map((bot) => bot.id)])).toEqual([
      ["Pinned", ["pinned"]],
      ["Work", ["work"]],
      ["Home", ["home"]],
      ["Unassigned", ["loose"]],
    ]);
  });

  it("treats agents pointing at an unavailable section as unassigned", () => {
    const groups = groupBotsForSidebar(
      [{ id: "orphan", pinned: false, sectionId: "missing" }],
      sections,
    );
    expect(groups).toEqual([
      {
        key: "unassigned",
        title: "Unassigned",
        bots: [{ id: "orphan", pinned: false, sectionId: "missing" }],
      },
    ]);
  });

  it("does not add a heading before sections or pins exist", () => {
    const groups = groupBotsForSidebar([{ id: "first", pinned: false, sectionId: null }], []);
    expect(groups[0]?.title).toBeNull();
  });
});

describe("reorderBotTo", () => {
  const bots = [{ id: "a" }, { id: "b" }, { id: "c" }];

  it("moves an agent to the target agent's position in either direction", () => {
    expect(reorderBotTo(bots, "a", "c").map((bot) => bot.id)).toEqual(["b", "c", "a"]);
    expect(reorderBotTo(bots, "c", "a").map((bot) => bot.id)).toEqual(["c", "a", "b"]);
  });

  it("leaves the list alone when either agent is missing or unchanged", () => {
    expect(reorderBotTo(bots, "a", "missing")).toBe(bots);
    expect(reorderBotTo(bots, "a", "a")).toBe(bots);
  });
});

describe("space switcher rules", () => {
  it("hides the row for one space and segments two or three", () => {
    expect(spaceSwitcherVisible(1)).toBe(false);
    expect(spaceSwitcherVisible(2)).toBe(true);
    expect(spaceSwitcherUsesSegments(2)).toBe(true);
    expect(spaceSwitcherUsesSegments(3)).toBe(true);
    expect(spaceSwitcherUsesSegments(4)).toBe(false);
  });

  it("marks a space waiting for unread chats or agents waiting on the person", () => {
    expect(spaceIsWaiting({ bots: [{ unread: false, status: "idle" }], groups: [] })).toBe(false);
    expect(spaceIsWaiting({ bots: [{ unread: true, status: "idle" }] })).toBe(true);
    expect(spaceIsWaiting({ bots: [], groups: [{ unread: true }] })).toBe(true);
    expect(spaceIsWaiting({ bots: [{ unread: false, status: "waiting_input" }] })).toBe(true);
    expect(
      spaceIsWaiting({ bots: [{ unread: false, status: "idle", threadStatus: "waiting_takeover" }] }),
    ).toBe(true);
  });
});
