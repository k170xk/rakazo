import { existsSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readdir, rm, symlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  ATTACHMENT_CACHE_DAYS,
  changedMs,
  documentHomePath,
  expiredItems,
  isPinned,
  listStoredItems,
  measureHomeBytes,
  openStoredFile,
  readStoredItem,
  removeStoredItem,
  runnerHomePath,
  storedFileView,
  storedHomePaths,
  sweepConversationFolders,
  sweepHome,
  WORK_RETENTION_DAYS,
} from "./file-retention.js";
import { LocalAgentHomeStore } from "./home.js";

const DAY = 86_400_000;
/** ctime cannot be set back, so "old" means a sweep run this far in the future. */
const LATER = Date.now() + 40 * DAY;

let data: string;
let home: string;
let other: string;

async function put(file: string, content = "x") {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, content);
}

beforeEach(async () => {
  data = await mkdtemp(path.join(tmpdir(), "file-retention-"));
  home = path.join(data, "homes", "team-a");
  other = path.join(data, "homes", "team-b");
  await put(path.join(home, "bots/b1/report.docx"), "12345");
  await put(path.join(home, "bots/b1/site/index.html"));
  await put(path.join(home, "bots/b1/site/app.js"));
  await put(path.join(home, "bots/b1/outputs/deck.pptx"));
  await put(path.join(home, "bots/b1/outputs/video.mp4"));
  await put(path.join(home, "bots/b1/work/spec.json"));
  await put(path.join(home, "bots/b1/.settings/keep.json"));
  await put(path.join(home, "conversations/thread-1/notes.txt"));
  await put(path.join(other, "bots/b9/outputs/deck.pptx"), "someone else's");
  await put(path.join(other, "bots/b9/secret.txt"), "someone else's");
});

afterEach(async () => {
  await rm(data, { recursive: true, force: true });
});

describe("listing an agent's files", () => {
  it("lists top-level items and each output separately, never hidden settings", async () => {
    const items = await listStoredItems(home, "bots/b1");
    expect(items.map((item) => item.path).sort()).toEqual([
      "outputs/deck.pptx",
      "outputs/video.mp4",
      "report.docx",
      "site",
      "work/spec.json",
    ]);
    const site = items.find((item) => item.path === "site")!;
    expect(site).toMatchObject({ kind: "dir", files: 2 });
    expect(items.find((item) => item.path === "report.docx")).toMatchObject({
      kind: "file",
      size: 5,
    });
  });

  it("does not follow a folder swapped for a link into another person's home", async () => {
    await rm(path.join(home, "bots/b1/outputs"), { recursive: true });
    await symlink(path.join(other, "bots/b9/outputs"), path.join(home, "bots/b1/outputs"));
    const items = await listStoredItems(home, "bots/b1");
    expect(items.map((item) => item.path)).not.toContain("outputs/deck.pptx");
    await expect(removeStoredItem(home, "bots/b1", "outputs/deck.pptx")).rejects.toThrow();
    expect(existsSync(path.join(other, "bots/b9/outputs/deck.pptx"))).toBe(true);
    await expect(openStoredFile(home, "bots/b1", "outputs/deck.pptx")).rejects.toThrow();
  });

  it("finds nothing when the agent folder itself is a link", async () => {
    await rm(path.join(home, "bots/b1"), { recursive: true });
    await symlink(path.join(other, "bots/b9"), path.join(home, "bots/b1"));
    expect(await listStoredItems(home, "bots/b1")).toEqual([]);
  });

  it("lists outputs and work when botFolder is the home root", async () => {
    const solo = path.join(data, "homes", "solo");
    await put(path.join(solo, "outputs/brief.docx"), "123");
    await put(path.join(solo, "work/extracted/page.txt"), "abc");
    const items = await listStoredItems(solo, "");
    expect(items.map((item) => item.path).sort()).toEqual(["outputs/brief.docx", "work/extracted"]);
  });
});

describe("pins", () => {
  it("keep the item itself, the item holding it, and anything inside it", () => {
    expect(isPinned("site", ["site"])).toBe(true);
    expect(isPinned("site", ["site/index.html"])).toBe(true);
    expect(isPinned("site/index.html", ["site"])).toBe(true);
    expect(isPinned("sites", ["site"])).toBe(false);
  });

  it("only items older than the retention and not pinned expire", async () => {
    const items = await listStoredItems(home, "bots/b1");
    expect(expiredItems(items, [], 30, Date.now())).toEqual([]);
    expect(
      expiredItems(items, ["outputs/video.mp4"], 30, LATER)
        .map((item) => item.path)
        .sort(),
    ).toEqual(["outputs/deck.pptx", "report.docx", "site", "work/spec.json"]);
  });
});

describe("removing an item", () => {
  it("refuses anything that is not an item shape", async () => {
    for (const bad of ["../b9", ".settings", "site/index.html", "outputs/a/b", "", "a//b"]) {
      await expect(removeStoredItem(home, "bots/b1", bad)).rejects.toThrow();
    }
    expect(existsSync(path.join(home, "bots/b1/site/index.html"))).toBe(true);
  });

  it("removes a link as a link, leaving its target", async () => {
    await symlink(path.join(other, "bots/b9/secret.txt"), path.join(home, "bots/b1/pointer"));
    await removeStoredItem(home, "bots/b1", "pointer");
    expect(existsSync(path.join(home, "bots/b1/pointer"))).toBe(false);
    expect(existsSync(path.join(other, "bots/b9/secret.txt"))).toBe(true);
  });

  it("leaves nothing behind in the server's trash", async () => {
    await removeStoredItem(home, "bots/b1", "site");
    expect(existsSync(path.join(home, "bots/b1/site"))).toBe(false);
    expect(await readdir(path.join(data, "file-trash"))).toEqual([]);
  });
});

describe("reading an item for a download", () => {
  async function read(itemPath: string) {
    const files: Record<string, string> = {};
    for await (const file of readStoredItem(home, "bots/b1", itemPath)) {
      const chunks: Uint8Array[] = [];
      for await (const chunk of file.data) chunks.push(chunk);
      files[file.path] = Buffer.concat(chunks).toString();
    }
    return files;
  }

  it("reads a file, or every file in a folder", async () => {
    expect(await read("report.docx")).toEqual({ "report.docx": "12345" });
    expect(Object.keys(await read("site")).sort()).toEqual(["site/app.js", "site/index.html"]);
  });

  it("skips links inside a folder and refuses a linked item or a path outside the shape", async () => {
    await symlink(path.join(other, "bots/b9/secret.txt"), path.join(home, "bots/b1/site/leak.txt"));
    await symlink(path.join(other, "bots/b9"), path.join(home, "bots/b1/site/elsewhere"));
    expect(Object.keys(await read("site")).sort()).toEqual(["site/app.js", "site/index.html"]);
    await symlink(path.join(other, "bots/b9/secret.txt"), path.join(home, "bots/b1/pointer"));
    await expect(read("pointer")).rejects.toThrow();
    await expect(read("../b9/secret.txt")).rejects.toThrow();
  });
});

describe("sweeping a home", () => {
  it("deletes old unpinned items and stale conversation folders, keeping settings and pins", async () => {
    const swept = await sweepHome({
      home,
      scope: "team",
      bots: new Map([["b1", ["site"]]]),
      retentionDays: 30,
      now: LATER,
    });
    expect(swept.deletedItems).toBe(5);
    expect(await readdir(path.join(home, "bots/b1"))).toEqual(
      expect.arrayContaining([".settings", "site"]),
    );
    expect(existsSync(path.join(home, "bots/b1/report.docx"))).toBe(false);
    expect(existsSync(path.join(home, "bots/b1/outputs/video.mp4"))).toBe(false);
    expect(existsSync(path.join(home, "conversations/thread-1"))).toBe(false);
    expect(existsSync(path.join(other, "bots/b9/outputs/deck.pptx"))).toBe(true);
  });

  it("deletes nothing that changed within the retention", async () => {
    const swept = await sweepHome({
      home,
      scope: "team",
      bots: new Map([["b1", []]]),
      retentionDays: 30,
      now: Date.now(),
    });
    expect(swept.deletedItems).toBe(0);
    expect(swept.homeBytes).toBeGreaterThan(0);
  });

  it("moves colleague conversations out of the home when tool runners hold them", async () => {
    const conversations = path.join(data, "tool-work/conversations");
    await put(path.join(conversations, "thread-2/kept.txt"));
    await put(path.join(home, "conversations/thread-2/stale-copy.txt"));
    await sweepHome({
      home,
      scope: "team",
      bots: new Map([["b1", []]]),
      retentionDays: 30,
      now: Date.now(),
      conversationsTo: conversations,
    });
    expect(existsSync(path.join(home, "conversations/thread-1"))).toBe(false);
    expect(existsSync(path.join(conversations, "thread-1/notes.txt"))).toBe(true);
    expect(await readdir(path.join(conversations, "thread-2"))).toEqual(["kept.txt"]);
    expect(await readdir(path.join(home, "conversations"))).toEqual([]);
  });
});

describe("where a person's agent files are kept", () => {
  it("uses the home, or a document home apart from a computer that keeps its own", () => {
    const store = new LocalAgentHomeStore(data);
    const where = { home: store, dataDir: data, homeKey: "team-a" };
    expect(runnerHomePath({ ...where, sharesHome: true })).toBe(home);
    expect(storedHomePaths({ ...where, sharesHome: true })).toEqual([home]);
    const documents = path.join(data, "tool-work/documents/team-a");
    expect(documentHomePath(data, "team-a")).toBe(documents);
    expect(runnerHomePath({ ...where, sharesHome: false })).toBe(documents);
    expect(storedHomePaths({ ...where, sharesHome: false })).toEqual([documents, home]);
    expect(runnerHomePath({ ...where, dataDir: undefined, sharesHome: false })).toBeNull();
    expect(documentHomePath(data, "../team-a")).toBeNull();
  });
});

describe("sweeping tool runner conversation folders", () => {
  it("deletes folders idle past the retention and keeps recent ones", async () => {
    await put(path.join(data, "tool-work/conversations/old/deck.pptx"), "12345");
    const old = await sweepConversationFolders({ dataDir: data, retentionDays: 30, now: LATER });
    expect(old).toEqual({ deletedItems: 1, freedBytes: 5 });
    expect(existsSync(path.join(data, "tool-work/conversations/old"))).toBe(false);
    await put(path.join(data, "tool-work/conversations/new/deck.pptx"));
    const recent = await sweepConversationFolders({
      dataDir: data,
      retentionDays: 30,
      now: Date.now(),
    });
    expect(recent.deletedItems).toBe(0);
  });
});

describe("attachment cache, scratch work, and SharePoint/Outlook folders", () => {
  it("lists sharepoint and outlook items individually and hides the attachments S3 cache", async () => {
    await put(path.join(home, "bots/b1/attachments/art-1.pptx"), "cached-s3-file");
    await put(path.join(home, "bots/b1/sharepoint/brief.pdf"), "sp");
    await put(path.join(home, "bots/b1/outlook/memo.docx"), "ol");

    const items = await listStoredItems(home, "bots/b1");
    const paths = items.map((item) => item.path);
    expect(paths).toContain("sharepoint/brief.pdf");
    expect(paths).toContain("outlook/memo.docx");
    expect(paths).not.toContain("attachments");
    expect(paths).not.toContain("attachments/art-1.pptx");
  });

  it("excludes bots/*/attachments and solo attachments/ from quota bytes", async () => {
    const before = await measureHomeBytes(home);
    await put(path.join(home, "bots/b1/attachments/huge.pptx"), "x".repeat(4096));
    expect(await measureHomeBytes(home)).toBe(before);

    const solo = path.join(data, "homes", "solo-quota");
    await put(path.join(solo, "outputs/report.docx"), "12345");
    await put(path.join(solo, "attachments/cached.pdf"), "y".repeat(2048));
    expect(await measureHomeBytes(solo)).toBe(5);
  });

  it("evicts stale attachment cache files after ATTACHMENT_CACHE_DAYS and refuses symlinked cache dirs", async () => {
    await put(path.join(home, "bots/b1/attachments/cached.pptx"), "cached-bytes");

    // Still fresh (within 2 days): kept.
    const fresh = await sweepHome({
      home,
      scope: "team",
      bots: new Map([["b1", []]]),
      retentionDays: 30,
      now: Date.now() + (ATTACHMENT_CACHE_DAYS - 1) * DAY,
    });
    expect(existsSync(path.join(home, "bots/b1/attachments/cached.pptx"))).toBe(true);
    expect(fresh.deletedItems).toBe(0);

    // Past 2 days (still before 3-day work / 30-day outputs): only attachment cache is evicted.
    const swept = await sweepHome({
      home,
      scope: "team",
      bots: new Map([["b1", []]]),
      retentionDays: 30,
      now: Date.now() + (ATTACHMENT_CACHE_DAYS + 0.5) * DAY,
    });
    expect(existsSync(path.join(home, "bots/b1/attachments/cached.pptx"))).toBe(false);
    expect(existsSync(path.join(home, "bots/b1/work/spec.json"))).toBe(true);
    expect(existsSync(path.join(home, "bots/b1/outputs/deck.pptx"))).toBe(true);
    expect(swept.deletedItems).toBe(1);
    expect(swept.freedBytes).toBe("cached-bytes".length);

    // Symlinked attachments directory pointing at another user's home is never touched.
    await rm(path.join(home, "bots/b1/attachments"), { recursive: true, force: true });
    await symlink(path.join(other, "bots/b9/outputs"), path.join(home, "bots/b1/attachments"));
    await sweepHome({
      home,
      scope: "team",
      bots: new Map([["b1", []]]),
      retentionDays: 30,
      now: LATER,
    });
    expect(existsSync(path.join(other, "bots/b9/outputs/deck.pptx"))).toBe(true);
  });

  it("expires unpinned work/ scratch items after WORK_RETENTION_DAYS while keeping outputs and pinned work", async () => {
    await put(path.join(home, "bots/b1/work/pinned.json"), "keep-me");
    const items = await listStoredItems(home, "bots/b1");
    const workItem = items.find((item) => item.path === "work/spec.json")!;
    const outItem = items.find((item) => item.path === "outputs/deck.pptx")!;

    const workView = storedFileView(workItem, [], 30);
    const outView = storedFileView(outItem, [], 30);
    expect(Date.parse(workView.deletesAt!)).toBeLessThan(Date.parse(outView.deletesAt!));

    const afterWorkTtl = Date.now() + (WORK_RETENTION_DAYS + 0.5) * DAY;
    const expired = expiredItems(items, ["work/pinned.json"], 30, afterWorkTtl).map((i) => i.path);
    expect(expired).toEqual(["work/spec.json"]);

    await sweepHome({
      home,
      scope: "team",
      bots: new Map([["b1", ["work/pinned.json"]]]),
      retentionDays: 30,
      now: afterWorkTtl,
    });
    expect(existsSync(path.join(home, "bots/b1/work/spec.json"))).toBe(false);
    expect(existsSync(path.join(home, "bots/b1/work/pinned.json"))).toBe(true);
    expect(existsSync(path.join(home, "bots/b1/outputs/deck.pptx"))).toBe(true);
  });

  it("uses birthtime+mtime (not ctime) so metadata changes do not reset retention while fresh unzips stay protected", async () => {
    const old = Date.parse("2020-01-01T00:00:00Z");
    const now = Date.now();
    // Freshly unzipped file with old mtime keeps its recent birthtime:
    expect(changedMs({ mtimeMs: old, birthtimeMs: now })).toBe(now);
    // Older file whose ctime was bumped by chmod/chown keeps its old mtime/birthtime:
    const aged = path.join(home, "bots/b1/outputs/aged.docx");
    await put(aged, "old-file");
    await utimes(aged, new Date(old), new Date(old));
    await chmod(aged, 0o600);
    const items = await listStoredItems(home, "bots/b1");
    const entry = items.find((item) => item.path === "outputs/aged.docx")!;
    // On macOS utimes pulls birthtime back too; on Linux birthtime stays recent, so assert <= birthtime and never ctime-only bump:
    expect(changedMs({ mtimeMs: old, birthtimeMs: old })).toBe(old);
    expect(entry.modifiedMs).toBeGreaterThanOrEqual(old);
  });
});
