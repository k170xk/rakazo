import { connectorToolRequiresApproval } from "@rakazo/core";
import { describe, expect, it, vi } from "vitest";
import type { CalendarGraph } from "./microsoft-calendar.js";
import {
  assertCalendarRoute,
  calendarTools,
  OUTLOOK_CALENDAR_SCOPES,
  runCalendarTool,
  sanitizeScheduleResponse,
} from "./microsoft-calendar.js";

async function collect(iter: AsyncIterable<{ type: string; data?: unknown; message?: string }>) {
  const out = [];
  for await (const event of iter) out.push(event);
  return out;
}

describe("microsoft-calendar", () => {
  it("requests only consented delegated calendar and colleague-lookup scopes", () => {
    const scopes = OUTLOOK_CALENDAR_SCOPES.split(" ");
    expect(scopes).toEqual([
      "openid",
      "profile",
      "offline_access",
      "User.Read",
      "Calendars.ReadWrite",
      "Calendars.Read.Shared",
      "User.ReadBasic.All",
      "MailboxSettings.ReadWrite",
    ]);
    expect(scopes).not.toContain("People.Read");
    expect(scopes).not.toContain("MailboxSettings.Read");
  });

  it("blocks reading another user's events or calendarView directly", () => {
    expect(() => assertCalendarRoute("GET", "/me/calendarView")).not.toThrow();
    expect(() => assertCalendarRoute("POST", "/me/calendar/getSchedule")).not.toThrow();
    expect(() => assertCalendarRoute("POST", "/me/findMeetingTimes")).not.toThrow();
    expect(() => assertCalendarRoute("POST", "/me/events/evt-1/accept")).not.toThrow();
    expect(() => assertCalendarRoute("DELETE", "/me/events/evt-1")).not.toThrow();

    // Must NEVER allow reading another person's event titles directly
    expect(() => assertCalendarRoute("GET", "/users/colleague@ocsc.co.uk/events")).toThrow();
    expect(() => assertCalendarRoute("GET", "/users/colleague@ocsc.co.uk/calendarView")).toThrow();
    expect(() => assertCalendarRoute("POST", "/me/sendMail")).toThrow();
  });

  it("strips colleague event subjects, locations, and details during calendar comparison", async () => {
    const sanitized = sanitizeScheduleResponse([
      {
        scheduleId: "colleague@ocsc.co.uk",
        scheduleItems: [
          {
            status: "busy",
            subject: "CONFIDENTIAL Salary Review with CEO",
            location: "Boardroom 2",
            isPrivate: true,
            start: { dateTime: "2026-12-10T10:00:00Z", timeZone: "UTC" },
            end: { dateTime: "2026-12-10T11:00:00Z", timeZone: "UTC" },
          },
          {
            status: "tentative",
            subject: "Doctor Appointment",
            location: "Clinic",
            start: { dateTime: "2026-12-10T14:00:00Z", timeZone: "UTC" },
            end: { dateTime: "2026-12-10T15:00:00Z", timeZone: "UTC" },
          },
        ],
      },
    ]);

    const json = JSON.stringify(sanitized);
    expect(json).not.toContain("CONFIDENTIAL");
    expect(json).not.toContain("Salary Review");
    expect(json).not.toContain("Boardroom");
    expect(json).not.toContain("Doctor");
    expect(json).not.toContain("Clinic");
    expect(sanitized[0]?.busyBlocks).toEqual([
      {
        start: "2026-12-10T10:00:00Z",
        end: "2026-12-10T11:00:00Z",
        timeZone: "UTC",
        status: "busy",
      },
      {
        start: "2026-12-10T14:00:00Z",
        end: "2026-12-10T15:00:00Z",
        timeZone: "UTC",
        status: "tentative",
      },
    ]);

    const request = vi.fn(async (method: string, path: string) => {
      if (path.startsWith("/me/mailboxSettings")) return { timeZone: "UTC" };
      if (path === "/me/calendar/getSchedule") {
        return {
          value: [
            {
              scheduleId: "me@ocsc.co.uk",
              scheduleItems: [
                {
                  status: "busy",
                  subject: "My Internal Sync",
                  start: { dateTime: "2026-12-10T09:00:00Z", timeZone: "UTC" },
                  end: { dateTime: "2026-12-10T10:00:00Z", timeZone: "UTC" },
                },
              ],
            },
            {
              scheduleId: "colleague@ocsc.co.uk",
              scheduleItems: [
                {
                  status: "busy",
                  subject: "Secret HR Meeting",
                  location: "Private Room",
                  start: { dateTime: "2026-12-10T11:00:00Z", timeZone: "UTC" },
                  end: { dateTime: "2026-12-10T12:00:00Z", timeZone: "UTC" },
                },
              ],
            },
          ],
        };
      }
      if (path === "/me/findMeetingTimes") {
        return {
          meetingTimeSuggestions: [
            {
              confidence: 100,
              meetingTimeSlot: {
                start: { dateTime: "2026-12-10T10:00:00", timeZone: "UTC" },
                end: { dateTime: "2026-12-10T10:30:00", timeZone: "UTC" },
              },
              attendeeAvailability: [
                {
                  attendee: { emailAddress: { address: "colleague@ocsc.co.uk" } },
                  availability: "free",
                },
              ],
            },
          ],
        };
      }
      throw new Error(`unexpected ${method} ${path}`);
    });

    const graph: CalendarGraph = {
      request: request as CalendarGraph["request"],
      mailbox: "me@ocsc.co.uk",
    };
    const events = await collect(
      runCalendarTool(graph, "calendar_find_availability", {
        attendees: ["colleague@ocsc.co.uk"],
        start: "2026-12-10T09:00:00Z",
        end: "2026-12-10T13:00:00Z",
        duration_minutes: 30,
      }),
    );

    expect(events[0]?.type).toBe("result");
    const serialized = JSON.stringify(events[0]?.data);
    expect(serialized).not.toContain("Secret HR Meeting");
    expect(serialized).not.toContain("Private Room");
    expect(serialized).not.toContain("My Internal Sync");
    const data = events[0]?.data as { commonFreeSlots: Array<{ start: string; end: string }> };
    expect(data.commonFreeSlots).toEqual([
      { start: "2026-12-10T10:00:00.000Z", end: "2026-12-10T11:00:00.000Z" },
      { start: "2026-12-10T12:00:00.000Z", end: "2026-12-10T13:00:00.000Z" },
    ]);
  });

  it("creates a Teams meeting, responds to an invite, and deletes/cancels events", async () => {
    const calls: Array<{ method: string; path: string; body?: unknown }> = [];
    const graph: CalendarGraph = {
      request: (async (method, path, options) => {
        calls.push({ method, path, body: options?.body });
        if (path.startsWith("/me/mailboxSettings")) return { timeZone: "Europe/Dublin" };
        if (method === "POST" && path === "/me/events") {
          return {
            id: "evt-new",
            subject: "Bridge Review",
            isOnlineMeeting: true,
            onlineMeeting: { joinUrl: "https://teams.microsoft.com/l/meetup-join/123" },
          };
        }
        return {};
      }) as CalendarGraph["request"],
    };

    const created = await collect(
      runCalendarTool(graph, "calendar_create_event", {
        subject: "Bridge Review",
        start: "2026-12-10T14:00:00",
        end: "2026-12-10T14:30:00",
        attendees: ["alex@ocsc.co.uk"],
        is_teams_meeting: true,
      }),
    );
    expect(created[0]?.type).toBe("result");
    expect(calls.find((c) => c.path === "/me/events")?.body).toMatchObject({
      subject: "Bridge Review",
      isOnlineMeeting: true,
      onlineMeetingProvider: "teamsForBusiness",
    });

    await collect(
      runCalendarTool(graph, "calendar_respond_event", {
        event_id: "evt-1",
        response: "accept",
        comment: "See you then",
      }),
    );
    expect(calls.some((c) => c.path === "/me/events/evt-1/accept")).toBe(true);

    await collect(
      runCalendarTool(graph, "calendar_delete_event", {
        event_id: "evt-2",
        cancel_comment: "Rescheduling to Friday",
      }),
    );
    expect(calls.some((c) => c.path === "/me/events/evt-2/cancel")).toBe(true);

    await collect(runCalendarTool(graph, "calendar_delete_event", { event_id: "evt-3" }));
    expect(calls.some((c) => c.method === "DELETE" && c.path === "/me/events/evt-3")).toBe(true);
  });

  it("requires approval for calendar writes/responses and skips approval for reads", () => {
    const tools = calendarTools((toolName) => ({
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
