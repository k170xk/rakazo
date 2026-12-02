/** @vitest-environment jsdom */
import type { MyMeters } from "@rakazo/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SidebarMeters } from "./SidebarMeters";

vi.mock("@lingui/react/macro", () => ({
  Trans: ({ children }: { children?: ReactNode }) => <>{children}</>,
  useLingui: () => ({
    t: (strings: TemplateStringsArray, ...values: unknown[]) =>
      strings.reduce((acc, part, idx) => acc + part + (values[idx] ?? ""), ""),
  }),
}));

vi.mock("./InfoTooltip", () => ({
  InfoTooltip: ({ label, children }: { label: string; children: string }) => (
    <span data-testid="meter-info" data-label={label} title={children}>
      {children}
    </span>
  ),
}));

let mockMeters: MyMeters;

vi.mock("../lib/query", () => ({
  useSpaceQueries: () => ({
    computer: {
      myMeters: {
        queryOptions: () => ({
          queryKey: ["myMeters"],
          queryFn: async () => mockMeters,
        }),
      },
    },
  }),
}));

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  mockMeters = {
    usedBytes: 1_100 * 1024 * 1024,
    limitBytes: 5 * 1024 ** 3,
    computerBytes: 12 * 1024 * 1024,
    chatBytes: 1_088 * 1024 * 1024,
    usagePercent: 20,
    chatExpiring: false,
    activeRoutines: 0,
    maxActiveRoutines: 10,
  };
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

it("shows agent cache with an explanation and overall storage separately", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onOpenStorage = vi.fn();
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <SidebarMeters mini={false} onOpenStorage={onOpenStorage} />
      </QueryClientProvider>,
    );
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 10));
  });

  const cache = container.querySelector('[data-testid="sidebar-agent-cache"]');
  expect(cache?.textContent).toContain("Agent cache");
  expect(cache?.textContent).toContain("12 MB");

  const cacheInfo = container.querySelector('[data-testid="meter-info"][data-label="Agent cache"]');
  expect(cacheInfo?.textContent).toMatch(/temporary working files/i);
  expect(cacheInfo?.textContent).toMatch(/re-downloaded automatically/i);

  const overall = container.querySelector<HTMLElement>('[data-testid="sidebar-storage"]');
  expect(overall?.textContent).toContain("Overall storage");
  expect(overall?.textContent).toContain("1.1 GB / 5.0 GB");

  const overallInfo = container.querySelector(
    '[data-testid="meter-info"][data-label="Overall storage"]',
  );
  expect(overallInfo?.textContent).toMatch(
    /not meant for permanent storage|aren't meant for permanent storage/i,
  );
  expect(overallInfo?.textContent).toMatch(/pull files back from overall storage/i);

  await act(async () => {
    overall?.querySelector("button")?.click();
  });
  expect(onOpenStorage).toHaveBeenCalledTimes(1);
});
