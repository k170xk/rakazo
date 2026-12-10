import { connectorToolRequiresApproval } from "@rakazo/core";
import { describe, expect, it } from "vitest";
import type { TodoGraph } from "./microsoft-todo.js";
import { assertTodoRoute, runTodoTool, TODO_SCOPES, todoTools } from "./microsoft-todo.js";

async function collect(iter: AsyncIterable<{ type: string; data?: unknown; message?: string }>) {
  const out = [];
  for await (const event of iter) out.push(event);
  return out;
}

describe("microsoft-todo", () => {
  it("scopes permissions strictly to Tasks.ReadWrite and /me/todo/lists routes", () => {
    expect(TODO_SCOPES.split(" ")).toContain("Tasks.ReadWrite");
    expect(() => assertTodoRoute("GET", "/me/todo/lists")).not.toThrow();
    expect(() => assertTodoRoute("POST", "/me/todo/lists/list-1/tasks")).not.toThrow();
    expect(() => assertTodoRoute("PATCH", "/me/todo/lists/list-1/tasks/t-1")).not.toThrow();
    expect(() => assertTodoRoute("DELETE", "/me/todo/lists/list-1/tasks/t-1")).not.toThrow();
    expect(() => assertTodoRoute("GET", "/me/messages")).toThrow();
  });

  it("creates, updates, lists, and deletes tasks using default list fallback", async () => {
    const calls: Array<{ method: string; path: string; body?: unknown }> = [];
    const graph: TodoGraph = {
      request: (async (method, path, options) => {
        calls.push({ method, path, body: options?.body });
        if (method === "GET" && path.startsWith("/me/todo/lists")) {
          return {
            value: [{ id: "def-list", displayName: "Tasks", wellknownListName: "defaultList" }],
          };
        }
        if (method === "POST" && path === "/me/todo/lists/def-list/tasks") {
          return { id: "task-1", title: "Issue drainage report", status: "notStarted" };
        }
        if (method === "POST" && path.endsWith("/checklistItems")) {
          return { id: "chk-1", displayName: "Check levels", isChecked: false };
        }
        if (method === "PATCH" && path === "/me/todo/lists/def-list/tasks/task-1") {
          return { id: "task-1", title: "Issue drainage report", status: "completed" };
        }
        return {};
      }) as TodoGraph["request"],
    };

    const created = await collect(
      runTodoTool(graph, "todo_create_task", {
        title: "Issue drainage report",
        due_date: "2026-12-12",
        importance: "high",
        checklist_items: ["Check levels"],
      }),
    );
    expect(created[0]?.type).toBe("result");
    expect(calls.some((c) => c.path === "/me/todo/lists/def-list/tasks")).toBe(true);
    expect(
      calls.some((c) => c.path === "/me/todo/lists/def-list/tasks/task-1/checklistItems"),
    ).toBe(true);

    const updated = await collect(
      runTodoTool(graph, "todo_update_task", {
        list_id: "def-list",
        task_id: "task-1",
        status: "completed",
      }),
    );
    expect((updated[0]?.data as { task: { status: string } } | undefined)?.task.status).toBe(
      "completed",
    );

    const deleted = await collect(
      runTodoTool(graph, "todo_delete_task", {
        list_id: "def-list",
        task_id: "task-1",
      }),
    );
    expect((deleted[0]?.data as { action: string } | undefined)?.action).toBe("deleted");
  });

  it("requires approval for To Do mutations and skips approval for reads", () => {
    const tools = todoTools((toolName) => ({
      connectorId: "microsoft",
      toolName,
      connectionId: "conn-1",
    }));
    for (const tool of tools) {
      const needsApproval = connectorToolRequiresApproval(tool.name, tool.readOnly);
      if (tool.readOnly) expect(needsApproval, `${tool.name} should not need approval`).toBe(false);
      else expect(needsApproval, `${tool.name} should require approval`).toBe(true);
    }
  });
});
