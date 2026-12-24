import { z } from "zod";
import { dryRunArg, dryRunQuery, idArg, idempotencyKey } from "./shared.js";
import { defineTool } from "./types.js";

export const segmentTools = [
  defineTool({
    name: "list_segments",
    title: "List segments",
    description:
      "The workspace's segments, by name: groups of contacts by rules on their fields and on what they did, kept up to date by themselves. Each with its rules and how many contacts are in it (contacts; null while status is building). Look here before you create one. An automation starts when someone enters or leaves a segment (trigger event segment_entered or segment_exited, with segmentRef: its name), and a condition can ask whether they are in it. Who is in a segment is not shown here: the user sees it in Senlo.",
    inputSchema: z.object({}),
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: (_args, { api }) => api.get("/api/v1/segments"),
  }),

  defineTool({
    name: "get_segment",
    title: "Get a segment",
    description: "One segment: its rules, how many contacts are in it, and whether it is still being built.",
    inputSchema: z.object({ id: idArg("segment") }),
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: ({ id }, { api }) => api.get(`/api/v1/segments/${id}`),
  }),

  defineTool({
    name: "create_segment",
    title: "Create a segment",
    description:
      'Creates a segment. First call it with dry_run: true and tell the user how many contacts match (matching, of checked; complete false: only the newest were looked at). It sends nothing and starts no automation for those who match already. For "has not done X for N days" on its own no segment is needed: an automation has the trigger event_stopped for that (get_guide). Take event names from list_events and attributes from the user: the answer\'s warnings name those the workspace has never seen. A name that is taken answers DUPLICATE_ENTRY. The user changes and deletes segments in Senlo.',
    inputSchema: z.object({
      name: z.string().min(1).max(100).describe('What the user calls these people, such as "On trial".'),
      rules: z
        .object({ op: z.enum(["and", "or"]), rules: z.array(z.record(z.string(), z.unknown())).min(1) })
        .describe(
          'Who is in it: { op, rules }. A rule is { source: "contact", path, operator, value? }, such as path "billing_status", operator "eq", value "trialing" (operators: eq, neq, contains, not_contains, gt, gte, lt, lte, exists, not_exists, in), or { source: "history", event, did, withinDays? , times? }: did or did not do the event, ever, in the last withinDays days, or at least times times (not both). did: false also matches people who never did it. One level of { op, rules } groups may stand among the rules.',
        ),
      dry_run: dryRunArg,
    }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    run: async ({ dry_run, ...body }, { api }) =>
      api.request("POST", "/api/v1/segments", {
        body,
        query: dryRunQuery(dry_run),
        idempotencyKey: dry_run ? undefined : await idempotencyKey("create_segment", body),
      }),
  }),
];
