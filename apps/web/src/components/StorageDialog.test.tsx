/** @vitest-environment jsdom */
import type { MyStorageItem, MyStorageState } from "@rakazo/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { openStorageDialog } from "../lib/storage-prompt";
import { StorageDialog } from "./StorageDialog";

vi.mock("@lingui/react/macro", () => ({
  Trans: ({ children }: { children?: ReactNode }) => <>{children}</>,
  Plural: ({ value, one, other }: { value: number; one?: string; other?: string }) => (
    <>{(value === 1 ? one : other)?.replace("#", String(value)) ?? String(value)}</>
  ),
  useLingui: () => ({
    t: (strings: TemplateStringsArray, ...values: unknown[]) =>
      strings.reduce((acc, part, idx) => acc + part + (values[idx] ?? ""), ""),
  }),
}));

vi.mock("@rakazo/ui-web", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@rakazo/ui-web")>();
  const Passthrough = ({
    children,
    ...props
  }: { children?: ReactNode } & Record<string, unknown>) => <div {...props}>{children}</div>;
  return {
    ...actual,
    Dialog: ({ children, open }: { children?: ReactNode; open?: boolean }) =>
      open ? <div>{children}</div> : null,
    DialogContent: Passthrough,
    DialogDescription: Passthrough,
    DialogFooter: Passthrough,
    DialogHeader: Passthrough,
    DialogTitle: Passthrough,
    AlertDialog: ({ children, open }: { children?: ReactNode; open?: boolean }) =>
      open ? <div>{children}</div> : null,
    AlertDialogAction: ({
      children,
      onClick,
      ...props
    }: { children?: ReactNode; onClick?: () => void } & Record<string, unknown>) => (
      <button type="button" onClick={onClick} {...props}>
        {children}
      </button>
    ),
    AlertDialogCancel: ({
      children,
      onClick,
      ...props
    }: { children?: ReactNode; onClick?: () => void } & Record<string, unknown>) => (
      <button type="button" onClick={onClick} {...props}>
        {children}
      </button>
    ),
    AlertDialogContent: Passthrough,
    AlertDialogDescription: Passthrough,
    AlertDialogFooter: Passthrough,
    AlertDialogHeader: Passthrough,
    AlertDialogTitle: Passthrough,
  };
});

const deleteCalls: unknown[][] = [];
let mockState: MyStorageState;

vi.mock("../lib/query", () => ({
  useSpaceQueries: () => ({
    computer: {
      myMeters: {
        queryKey: ["myMeters"],
        queryOptions: () => ({
          queryKey: ["myMeters"],
          queryFn: async () => ({
            usedBytes: mockState.usedBytes,
            limitBytes: mockState.limitBytes,
            computerBytes: mockState.computerBytes,
            chatBytes: mockState.chatBytes,
            usagePercent: 0,
            chatExpiring: false,
            activeRoutines: 0,
            maxActiveRoutines: 10,
          }),
        }),
      },
      myStorage: {
        queryOptions: () => ({
          queryKey: ["myStorage"],
          queryFn: async () => mockState,
        }),
      },
      deleteMyStorage: {
        call: async ({ items }: { items: unknown[] }) => {
          deleteCalls.push(items);
          const removed = new Set(items.map((item) => JSON.stringify(item)));
          mockState = {
            ...mockState,
            items: mockState.items.filter((entry) => !removed.has(JSON.stringify(entry.ref))),
          };
          return mockState;
        },
      },
      myStorageDownload: {
        call: async () => ({ url: "/api/storage/download?token=test" }),
      },
      pinMyStorage: {
        call: async () => mockState,
      },
    },
  }),
}));

function makeItems(count: number): MyStorageItem[] {
  return Array.from({ length: count }, (_, idx) => ({
    ref: { kind: "computer", botId: "bot-1", path: `outputs/file-${idx}.docx` },
    name: `outputs/file-${idx}.docx`,
    botName: "Bot",
    kind: "file",
    size: 1024,
    modifiedAt: new Date(Date.now() - idx * 1000).toISOString(),
    pinnable: true,
    pinned: false,
    deletesAt: null,
  }));
}

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let queryClient: QueryClient;

beforeEach(() => {
  deleteCalls.length = 0;
  mockState = {
    usedBytes: 250 * 1024,
    limitBytes: 2 * 1024 ** 3,
    computerBytes: 250 * 1024,
    chatBytes: 0,
    computerRetentionDays: 30,
    chatRetentionDays: 60,
    items: makeItems(250),
  };
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

async function flush() {
  for (let i = 0; i < 6; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

it("selects and deselects all >200 items via Select all and batches deletions cleanly", async () => {
  act(() => {
    root.render(
      <QueryClientProvider client={queryClient}>
        <StorageDialog userId="user-1" ready />
      </QueryClientProvider>,
    );
  });
  act(() => {
    openStorageDialog("all");
  });
  await flush();

  const label = host.querySelector('label[for="storage-select-all"]') as HTMLLabelElement;
  const checkbox = host.querySelector('[role="checkbox"]') as HTMLElement;
  expect(label).not.toBeNull();
  expect(checkbox.getAttribute("aria-checked")).toBe("false");

  // Click the Select all label to select all 250 items (> 200 batch limit)
  act(() => {
    label.click();
  });
  await flush();

  expect(checkbox.getAttribute("aria-checked")).toBe("true");
  expect(host.textContent).toContain("250 selected");

  // Clicking Select all again deselects all 250 items
  act(() => {
    checkbox.click();
  });
  await flush();

  expect(checkbox.getAttribute("aria-checked")).toBe("false");
  expect(host.textContent).not.toContain("selected");

  // Re-select all 250 and delete: should send 2 batches (200 + 50)
  act(() => {
    checkbox.click();
  });
  await flush();
  expect(checkbox.getAttribute("aria-checked")).toBe("true");

  const deleteButton = host.querySelector('[data-testid="storage-delete"]') as HTMLButtonElement;
  expect(deleteButton.disabled).toBe(false);
  act(() => {
    deleteButton.click();
  });
  await flush();

  const confirmButton = Array.from(host.querySelectorAll("button")).find((btn) =>
    btn.textContent?.includes("Delete"),
  ) as HTMLButtonElement;
  expect(confirmButton).not.toBeUndefined();
  act(() => {
    confirmButton.click();
  });
  await flush();

  expect(deleteCalls.map((batch) => batch.length)).toEqual([200, 50]);
  expect(host.textContent).toContain("Your agents haven't made any files yet.");
});
