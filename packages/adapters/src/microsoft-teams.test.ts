import { connectorToolRequiresApproval } from "@rakazo/core";
import { describe, expect, it } from "vitest";
import type { TeamsGraph } from "./microsoft-teams.js";
import {
  assertTeamsRead,
  parseVttTranscript,
  runTeamsTool,
  TEAMS_SCOPES,
  teamsTools,
} from "./microsoft-teams.js";

async function collect(iter: AsyncIterable<{ type: string; data?: unknown; message?: string }>) {
  const out = [];
  for await (const event of iter) out.push(event);
  return out;
}

describe("microsoft-teams", () => {
  it("is strictly read-only in scopes and route allowlist, requesting only consented Entra scopes", () => {
    expect(TEAMS_SCOPES).not.toMatch(/Write|Send/i);
    const scopes = TEAMS_SCOPES.split(" ");
    expect(scopes).toEqual([
      "openid",
      "profile",
      "offline_access",
      "User.Read",
      "Chat.Read",
      "Team.ReadBasic.All",
    ]);
    // Unconsented scopes must not be requested at OAuth sign-in
    expect(scopes).not.toContain("Channel.ReadBasic.All");
    expect(scopes).not.toContain("ChannelMessage.Read.All");
    expect(scopes).not.toContain("OnlineMeetings.Read");
    expect(scopes).not.toContain("OnlineMeetingTranscript.Read.All");

    expect(() => assertTeamsRead("/me/chats")).not.toThrow();
    expect(() => assertTeamsRead("/me/chats/chat-1/messages")).not.toThrow();
    expect(() => assertTeamsRead("/teams/t-1/channels/c-1/messages")).not.toThrow();
    expect(() =>
      assertTeamsRead("/me/onlineMeetings/m-1/transcripts/tr-1/content?$format=text/vtt"),
    ).not.toThrow();

    expect(() => assertTeamsRead("/me/sendMail")).toThrow();
    expect(() => assertTeamsRead("/users/someone/chats")).toThrow();
  });

  it("parses WebVTT meeting transcripts into clean speaker-labelled text", () => {
    const sample = [
      "WEBVTT",
      "",
      "00:00:01.200 --> 00:00:04.500",
      "<v Keith Knox>Let's review the drainage layout for Harbourfront.</v>",
      "",
      "00:00:05.000 --> 00:00:08.100",
      "<v Sarah Byrne>I'll send the updated drawings before 4pm.</v>",
    ].join("\n");

    expect(parseVttTranscript(sample)).toBe(
      [
        "[00:00:01] Keith Knox: Let's review the drainage layout for Harbourfront.",
        "[00:00:05] Sarah Byrne: I'll send the updated drawings before 4pm.",
      ].join("\n"),
    );
  });

  it("lists chats, channel messages, and reads meeting transcripts", async () => {
    const graph: TeamsGraph = {
      json: async <T>(path: string) => {
        if (path.startsWith("/me/chats?")) {
          return {
            value: [
              {
                id: "chat-1",
                chatType: "oneOnOne",
                members: [{ displayName: "Sarah Byrne", email: "sarah@ocsc.co.uk" }],
                lastMessagePreview: {
                  createdDateTime: "2026-12-09T10:00:00Z",
                  from: { user: { displayName: "Sarah Byrne" } },
                  body: { contentType: "html", content: "<p>Morning!</p>" },
                },
              },
            ],
          } as T;
        }
        if (path === "/me/onlineMeetings/getAllTranscripts") {
          return {
            value: [
              {
                id: "tr-1",
                meetingId: "mtg-1",
                createdDateTime: "2026-12-09T09:00:00Z",
              },
            ],
          } as T;
        }
        throw new Error(`unexpected GET ${path}`);
      },
      text: async () => "WEBVTT\n\n00:01:00.000 --> 00:01:03.000\n<v Alex>Action item logged.</v>",
    };

    const chats = await collect(runTeamsTool(graph, "teams_list_chats", {}));
    expect(chats[0]?.type).toBe("result");
    expect(
      (chats[0]?.data as { chats: Array<{ chat_id: string }> } | undefined)?.chats[0]?.chat_id,
    ).toBe("chat-1");

    const transcripts = await collect(runTeamsTool(graph, "teams_list_meeting_transcripts", {}));
    expect(
      (transcripts[0]?.data as { transcripts: Array<{ transcript_id: string }> } | undefined)
        ?.transcripts[0]?.transcript_id,
    ).toBe("tr-1");

    const content = await collect(
      runTeamsTool(graph, "teams_read_meeting_transcript", {
        meeting_id: "mtg-1",
        transcript_id: "tr-1",
      }),
    );
    expect((content[0]?.data as { transcript: string } | undefined)?.transcript).toBe(
      "[00:01:00] Alex: Action item logged.",
    );
  });

  it("never triggers write-approval prompts for read-only Teams tools", () => {
    const tools = teamsTools((toolName) => ({
      connectorId: "microsoft",
      toolName,
      connectionId: "conn-1",
    }));
    for (const tool of tools) {
      expect(tool.readOnly).toBe(true);
      expect(connectorToolRequiresApproval(tool.name, tool.readOnly)).toBe(false);
    }
  });
});
