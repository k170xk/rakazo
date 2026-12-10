import type { ConnectorEvent, ConnectorTool } from "@rakazo/adapter-kit";

export const TODO_PROVIDER = "microsoft-todo";

export const TODO_SCOPES = "openid profile offline_access User.Read Tasks.ReadWrite";

export const TODO_TOOL_NAMES: readonly string[] = [
  "todo_list_lists",
  "todo_create_list",
  "todo_list_tasks",
  "todo_get_task",
  "todo_create_task",
  "todo_update_task",
  "todo_delete_task",
];

const TODO_PRIVATE =
  "This is the person's own Microsoft To Do list: only discuss it with them in this private chat.";

const ID_MAX_LENGTH = 512;
const TASK_LIST_DEFAULT = 50;
const TASK_LIST_MAX = 100;
const SEGMENT = "[^/?#]+";

const TODO_GET_ROUTES = [
  `/me/todo/lists`,
  `/me/todo/lists/${SEGMENT}/tasks`,
  `/me/todo/lists/${SEGMENT}/tasks/${SEGMENT}`,
];

const TODO_POST_ROUTES = [
  `/me/todo/lists`,
  `/me/todo/lists/${SEGMENT}/tasks`,
  `/me/todo/lists/${SEGMENT}/tasks/${SEGMENT}/checklistItems`,
];

const TODO_PATCH_ROUTES = [`/me/todo/lists/${SEGMENT}/tasks/${SEGMENT}`];
const TODO_DELETE_ROUTES = [`/me/todo/lists/${SEGMENT}/tasks/${SEGMENT}`];

function matchesAny(path: string, patterns: readonly string[]): boolean {
  if (!path.startsWith("/") || path.includes("..") || path.includes("\\")) return false;
  const pathname = path.split("?")[0]?.split("#")[0] ?? "";
  return patterns.some((pattern) => new RegExp(`^${pattern}$`).test(pathname));
}

export function assertTodoRoute(method: "GET" | "POST" | "PATCH" | "DELETE", path: string): void {
  const allowed =
    method === "GET"
      ? TODO_GET_ROUTES
      : method === "POST"
        ? TODO_POST_ROUTES
        : method === "PATCH"
          ? TODO_PATCH_ROUTES
          : TODO_DELETE_ROUTES;
  if (!matchesAny(path, allowed)) {
    throw new Error(`Microsoft To Do refused ${method} ${path.split("?")[0]}`);
  }
}

export interface TodoGraph {
  request<T>(
    method: "GET" | "POST" | "PATCH" | "DELETE",
    path: string,
    options?: { body?: unknown; headers?: Record<string, string>; allow204?: boolean },
  ): Promise<T>;
}

interface GraphTodoList {
  id: string;
  displayName?: string;
  wellknownListName?: string;
  isOwner?: boolean;
  isShared?: boolean;
}

interface GraphChecklistItem {
  id: string;
  displayName?: string;
  isChecked?: boolean;
}

interface GraphTodoTask {
  id: string;
  title?: string;
  status?: string;
  importance?: string;
  isReminderOn?: boolean;
  dueDateTime?: { dateTime?: string; timeZone?: string } | null;
  reminderDateTime?: { dateTime?: string; timeZone?: string } | null;
  completedDateTime?: { dateTime?: string; timeZone?: string } | null;
  body?: { contentType?: string; content?: string };
  categories?: string[];
  createdDateTime?: string;
  lastModifiedDateTime?: string;
  checklistItems?: GraphChecklistItem[];
}

function requiredId(raw: unknown, label: string): string {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!value || value.length > ID_MAX_LENGTH || /[/?#\\]/.test(value)) {
    throw new Error(`Give a valid ${label}.`);
  }
  return value;
}

function optionalId(raw: unknown, label: string): string | undefined {
  if (raw === undefined || raw === null || raw === "") return undefined;
  return requiredId(raw, label);
}

function cleanLimit(raw: unknown, fallback: number, max: number): number {
  const num = typeof raw === "number" && Number.isFinite(raw) ? Math.floor(raw) : fallback;
  return Math.max(1, Math.min(max, num));
}

function formatDueDate(raw: string, timezone: string): { dateTime: string; timeZone: string } {
  const trimmed = raw.trim();
  const dateTime = /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? `${trimmed}T00:00:00` : trimmed;
  if (Number.isNaN(Date.parse(dateTime))) {
    throw new Error("Give a valid ISO date or date/time (e.g. 2026-12-12 or 2026-12-12T17:00:00).");
  }
  return { dateTime, timeZone: timezone };
}

function describeTask(task: GraphTodoTask, listId: string, includeBody = false) {
  const bodyText = (task.body?.content ?? "").trim();
  return {
    task_id: task.id,
    list_id: listId,
    title: task.title ?? "(Untitled task)",
    status: task.status ?? "notStarted",
    importance: task.importance ?? "normal",
    ...(task.dueDateTime?.dateTime
      ? { dueDate: task.dueDateTime.dateTime, dueTimeZone: task.dueDateTime.timeZone }
      : {}),
    ...(task.isReminderOn && task.reminderDateTime?.dateTime
      ? { reminder: task.reminderDateTime.dateTime }
      : {}),
    ...(task.completedDateTime?.dateTime ? { completed: task.completedDateTime.dateTime } : {}),
    ...(task.categories && task.categories.length > 0 ? { categories: task.categories } : {}),
    ...(includeBody
      ? {
          ...(bodyText ? { body: bodyText.slice(0, 10_000) } : {}),
          checklistItems: (task.checklistItems ?? []).map((item) => ({
            id: item.id,
            title: item.displayName ?? "",
            isChecked: Boolean(item.isChecked),
          })),
        }
      : bodyText
        ? { preview: bodyText.slice(0, 200) }
        : {}),
    lastModified: task.lastModifiedDateTime,
  };
}

async function resolveListId(graph: TodoGraph, explicit?: unknown): Promise<string> {
  const id = optionalId(explicit, "list_id");
  if (id) return id;
  const page = await graph.request<{ value?: GraphTodoList[] }>("GET", "/me/todo/lists?$top=50");
  const lists = page.value ?? [];
  const def = lists.find((l) => l.wellknownListName === "defaultList") ?? lists[0];
  if (!def) throw new Error("No Microsoft To Do task lists were found for this account.");
  return def.id;
}

export function todoTools(
  route: (toolName: string) => { connectorId: string; toolName: string; connectionId: string },
): ConnectorTool[] {
  return [
    {
      name: "todo_list_lists",
      description: `List all Microsoft To Do task lists for the signed-in person. ${TODO_PRIVATE}`,
      inputSchema: { type: "object", properties: {} },
      readOnly: true,
      route: route("todo_list_lists"),
    },
    {
      name: "todo_create_list",
      description: "Create a new Microsoft To Do task list.",
      inputSchema: {
        type: "object",
        properties: {
          name: { type: "string", description: "Display name for the new task list." },
        },
        required: ["name"],
      },
      readOnly: false,
      route: route("todo_create_list"),
    },
    {
      name: "todo_list_tasks",
      description: `List tasks in a Microsoft To Do list (defaults to the user's main Tasks list if list_id is omitted). ${TODO_PRIVATE}`,
      inputSchema: {
        type: "object",
        properties: {
          list_id: { type: "string", description: "Optional list_id from todo_list_lists." },
          include_completed: {
            type: "boolean",
            description: "Include completed tasks (default false).",
          },
          limit: { type: "number", description: "Max tasks to return (default 50, max 100)." },
        },
      },
      readOnly: true,
      route: route("todo_list_tasks"),
    },
    {
      name: "todo_get_task",
      description: `Read full details, notes, and checklist items for one Microsoft To Do task. ${TODO_PRIVATE}`,
      inputSchema: {
        type: "object",
        properties: {
          list_id: {
            type: "string",
            description: "list_id from todo_list_lists or todo_list_tasks.",
          },
          task_id: { type: "string", description: "task_id from todo_list_tasks." },
        },
        required: ["list_id", "task_id"],
      },
      readOnly: true,
      route: route("todo_get_task"),
    },
    {
      name: "todo_create_task",
      description:
        "Add a new task to Microsoft To Do (defaults to the main Tasks list if list_id is omitted).",
      inputSchema: {
        type: "object",
        properties: {
          title: { type: "string", description: "Task title." },
          list_id: { type: "string", description: "Optional list_id from todo_list_lists." },
          body: { type: "string", description: "Optional notes/description for the task." },
          due_date: {
            type: "string",
            description: "Optional due date in ISO format (YYYY-MM-DD or ISO date/time).",
          },
          timezone: { type: "string", description: "Optional timezone (default UTC)." },
          importance: { type: "string", enum: ["low", "normal", "high"] },
          reminder_datetime: {
            type: "string",
            description: "Optional reminder ISO date/time.",
          },
          categories: {
            type: "array",
            items: { type: "string" },
            description: "Optional category labels.",
          },
          checklist_items: {
            type: "array",
            items: { type: "string" },
            description: "Optional checklist sub-step titles to add to the task.",
          },
        },
        required: ["title"],
      },
      readOnly: false,
      route: route("todo_create_task"),
    },
    {
      name: "todo_update_task",
      description:
        "Edit, update, or mark completed an existing Microsoft To Do task. Only provided fields are changed.",
      inputSchema: {
        type: "object",
        properties: {
          list_id: { type: "string", description: "list_id containing the task." },
          task_id: { type: "string", description: "task_id to update." },
          title: { type: "string", description: "Updated title." },
          body: { type: "string", description: "Updated notes/description." },
          status: {
            type: "string",
            enum: ["notStarted", "inProgress", "completed", "waitingOnOthers", "deferred"],
            description: "Updated status (use 'completed' to check off a task).",
          },
          importance: { type: "string", enum: ["low", "normal", "high"] },
          due_date: {
            type: ["string", "null"],
            description: "Updated due date (YYYY-MM-DD or ISO), or null to clear.",
          },
          timezone: { type: "string", description: "Optional timezone (default UTC)." },
          reminder_datetime: {
            type: ["string", "null"],
            description: "Updated reminder ISO date/time, or null to clear.",
          },
          categories: { type: "array", items: { type: "string" } },
        },
        required: ["list_id", "task_id"],
      },
      readOnly: false,
      route: route("todo_update_task"),
    },
    {
      name: "todo_delete_task",
      description: "Delete a task from Microsoft To Do.",
      inputSchema: {
        type: "object",
        properties: {
          list_id: { type: "string", description: "list_id containing the task." },
          task_id: { type: "string", description: "task_id to delete." },
        },
        required: ["list_id", "task_id"],
      },
      readOnly: false,
      route: route("todo_delete_task"),
    },
  ];
}

export async function* runTodoTool(
  graph: TodoGraph,
  tool: string,
  args: Record<string, unknown>,
): AsyncIterable<ConnectorEvent> {
  if (tool === "todo_list_lists") {
    const page = await graph.request<{ value?: GraphTodoList[] }>("GET", "/me/todo/lists?$top=100");
    yield {
      type: "result",
      data: {
        lists: (page.value ?? []).map((list) => ({
          list_id: list.id,
          name: list.displayName ?? "Tasks",
          isDefault: list.wellknownListName === "defaultList",
          ...(list.wellknownListName && list.wellknownListName !== "none"
            ? { wellknownListName: list.wellknownListName }
            : {}),
          isOwner: list.isOwner !== false,
          isShared: Boolean(list.isShared),
        })),
      },
    };
    return;
  }

  if (tool === "todo_create_list") {
    const name = typeof args.name === "string" ? args.name.trim() : "";
    if (!name) throw new Error("Give a name for the new Microsoft To Do list.");
    const created = await graph.request<GraphTodoList>("POST", "/me/todo/lists", {
      body: { displayName: name },
    });
    yield {
      type: "result",
      data: {
        ok: true,
        list: {
          list_id: created.id,
          name: created.displayName ?? name,
        },
      },
    };
    return;
  }

  if (tool === "todo_list_tasks") {
    const listId = await resolveListId(graph, args.list_id);
    const includeCompleted = args.include_completed === true;
    const limit = cleanLimit(args.limit, TASK_LIST_DEFAULT, TASK_LIST_MAX);
    const params = new URLSearchParams({ $top: String(limit) });
    if (!includeCompleted) params.set("$filter", "status ne 'completed'");
    const page = await graph.request<{ value?: GraphTodoTask[]; "@odata.nextLink"?: string }>(
      "GET",
      `/me/todo/lists/${encodeURIComponent(listId)}/tasks?${params.toString()}`,
    );
    yield {
      type: "result",
      data: {
        list_id: listId,
        tasks: (page.value ?? []).map((t) => describeTask(t, listId, false)),
        more: Boolean(page["@odata.nextLink"]),
      },
    };
    return;
  }

  if (tool === "todo_get_task") {
    const listId = requiredId(args.list_id, "list_id");
    const taskId = requiredId(args.task_id, "task_id");
    const task = await graph.request<GraphTodoTask>(
      "GET",
      `/me/todo/lists/${encodeURIComponent(listId)}/tasks/${encodeURIComponent(taskId)}?$expand=checklistItems`,
    );
    yield { type: "result", data: describeTask(task, listId, true) };
    return;
  }

  if (tool === "todo_create_task") {
    const title = typeof args.title === "string" ? args.title.trim() : "";
    if (!title) throw new Error("Give a title for the task.");
    const listId = await resolveListId(graph, args.list_id);
    const tz =
      typeof args.timezone === "string" && args.timezone.trim() ? args.timezone.trim() : "UTC";
    const payload: Record<string, unknown> = { title };
    if (typeof args.body === "string" && args.body.trim()) {
      payload.body = { contentType: "text", content: args.body };
    }
    if (typeof args.due_date === "string" && args.due_date.trim()) {
      payload.dueDateTime = formatDueDate(args.due_date, tz);
    }
    if (
      typeof args.importance === "string" &&
      ["low", "normal", "high"].includes(args.importance)
    ) {
      payload.importance = args.importance;
    }
    if (typeof args.reminder_datetime === "string" && args.reminder_datetime.trim()) {
      payload.isReminderOn = true;
      payload.reminderDateTime = formatDueDate(args.reminder_datetime, tz);
    }
    if (Array.isArray(args.categories)) {
      payload.categories = args.categories
        .filter((c): c is string => typeof c === "string" && c.trim().length > 0)
        .map((c) => c.trim());
    }

    const created = await graph.request<GraphTodoTask>(
      "POST",
      `/me/todo/lists/${encodeURIComponent(listId)}/tasks`,
      { body: payload },
    );

    const checklistAdded: GraphChecklistItem[] = [];
    if (Array.isArray(args.checklist_items)) {
      for (const rawItem of args.checklist_items.slice(0, 20)) {
        const displayName = typeof rawItem === "string" ? rawItem.trim() : "";
        if (!displayName) continue;
        const item = await graph.request<GraphChecklistItem>(
          "POST",
          `/me/todo/lists/${encodeURIComponent(listId)}/tasks/${encodeURIComponent(created.id)}/checklistItems`,
          { body: { displayName } },
        );
        checklistAdded.push(item);
      }
    }

    yield {
      type: "result",
      data: {
        ok: true,
        task: describeTask(
          { ...created, ...(checklistAdded.length ? { checklistItems: checklistAdded } : {}) },
          listId,
          checklistAdded.length > 0,
        ),
      },
    };
    return;
  }

  if (tool === "todo_update_task") {
    const listId = requiredId(args.list_id, "list_id");
    const taskId = requiredId(args.task_id, "task_id");
    const tz =
      typeof args.timezone === "string" && args.timezone.trim() ? args.timezone.trim() : "UTC";
    const patch: Record<string, unknown> = {};
    if (typeof args.title === "string" && args.title.trim()) patch.title = args.title.trim();
    if (typeof args.body === "string") patch.body = { contentType: "text", content: args.body };
    if (
      typeof args.status === "string" &&
      ["notStarted", "inProgress", "completed", "waitingOnOthers", "deferred"].includes(args.status)
    ) {
      patch.status = args.status;
    }
    if (
      typeof args.importance === "string" &&
      ["low", "normal", "high"].includes(args.importance)
    ) {
      patch.importance = args.importance;
    }
    if (args.due_date === null) {
      patch.dueDateTime = null;
    } else if (typeof args.due_date === "string" && args.due_date.trim()) {
      patch.dueDateTime = formatDueDate(args.due_date, tz);
    }
    if (args.reminder_datetime === null) {
      patch.isReminderOn = false;
      patch.reminderDateTime = null;
    } else if (typeof args.reminder_datetime === "string" && args.reminder_datetime.trim()) {
      patch.isReminderOn = true;
      patch.reminderDateTime = formatDueDate(args.reminder_datetime, tz);
    }
    if (Array.isArray(args.categories)) {
      patch.categories = args.categories
        .filter((c): c is string => typeof c === "string" && c.trim().length > 0)
        .map((c) => c.trim());
    }
    if (Object.keys(patch).length === 0) {
      throw new Error("Provide at least one field to update on the task.");
    }
    const updated = await graph.request<GraphTodoTask>(
      "PATCH",
      `/me/todo/lists/${encodeURIComponent(listId)}/tasks/${encodeURIComponent(taskId)}`,
      { body: patch },
    );
    yield { type: "result", data: { ok: true, task: describeTask(updated, listId, false) } };
    return;
  }

  if (tool === "todo_delete_task") {
    const listId = requiredId(args.list_id, "list_id");
    const taskId = requiredId(args.task_id, "task_id");
    await graph.request<unknown>(
      "DELETE",
      `/me/todo/lists/${encodeURIComponent(listId)}/tasks/${encodeURIComponent(taskId)}`,
      { allow204: true },
    );
    yield {
      type: "result",
      data: { ok: true, list_id: listId, task_id: taskId, action: "deleted" },
    };
    return;
  }

  yield { type: "error", message: `unknown tool ${tool}` };
}
