import { z } from "zod";
import { defineTool } from "./types.js";
import { dryRunArg, dryRunQuery, idArg, idempotencyKey, pageArgs } from "./shared.js";

const exportArgs = {
  workflow: z
    .record(z.string(), z.unknown())
    .describe(
      'The automation as an export: { format: "senlo.workflow", version: 1, name, settings, nodes: [{ id, type, data }], edges: [{ id, source, target, sourceHandle }] }. Email steps name their trigger in data.emailRef. See get_guide.',
    ),
  name: z.string().min(1).max(255).optional().describe("Overrides the export's name."),
  emails: z
    .record(z.string(), z.number().int().positive().nullable())
    .optional()
    .describe("A trigger id per emailRef, for emails whose trigger has another name in this workspace."),
};

/** A run is over in these states; anything else is still going. */
const FINISHED = new Set(["COMPLETED", "CANCELLED", "FAILED"]);

export const automationTools = [
  defineTool({
    name: "list_automations",
    title: "List automations",
    description: "The workspace's automations, newest first, with their status (DRAFT, ACTIVE, PAUSED).",
    inputSchema: z.object(pageArgs),
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: ({ limit, cursor }, { api }) => api.get("/api/v1/automations", { limit, cursor }),
  }),

  defineTool({
    name: "get_automation",
    title: "Get an automation",
    description:
      "One automation and its draft as an export (workflow): the graph and settings, to read or change, with warnings: what is saved but probably wrong (events that never came, fields they never carried or their description lacks, waits on the goal's event, problems in its emails). Asked to review an automation, start from them.",
    inputSchema: z.object({ id: idArg("automation") }),
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: ({ id }, { api }) => api.get(`/api/v1/automations/${id}`),
  }),

  defineTool({
    name: "list_events",
    title: "List the workspace's events",
    description:
      "The workspace's events, to start, wait for or end automations: what each means (description), its payload fields with their types (what {{event.<field>}} reads), when the last one came (lastSeenAt, null: none has), how many came lately and the automations that use it. kind: described (somebody wrote it down), discovered (it came, nobody described it; the latest 50, within the log retention), expected (an automation names it, but it is not described and none has come: maybe a typo), system (Senlo's own: contact_added, contact_updated, tag_added). Take event names and fields from here or from the user; a name not listed is unknown to the workspace, so ask the user instead of inventing one, and describe an agreed new one with create_event.",
    inputSchema: z.object({}),
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: (_args, { api }) => api.get("/api/v1/events"),
  }),

  defineTool({
    name: "create_event",
    title: "Describe an event",
    description:
      "Writes down an event the user's code sends or will send: what it means and what its payload carries. It then shows on the user's Events page and in list_events before the first one comes. Use it for a new event the user agreed to, and for one that comes but has no description (kind discovered or expected), never for a name you made up. It does not send the event: give the user the code (get_send_snippet with event). The name cannot be changed later, and an event that is already described answers CONFLICT: the user edits descriptions in Senlo. Check with dry_run: true.",
    inputSchema: z.object({
      name: z
        .string()
        .min(1)
        .max(64)
        .describe("What POST /api/events takes as event, such as trial_extended: lowercase letters, digits and _ . : -"),
      description: z.string().max(500).optional().describe("When it happens, in plain words, such as \"A user's trial got more days\"."),
      fields: z
        .array(
          z.object({
            name: z.string().min(1).max(100).describe("A top-level key of the payload."),
            type: z.enum(["string", "number", "boolean", "date", "array", "object"]).optional().describe("Default: string. date: an ISO 8601 date."),
            description: z.string().max(300).optional(),
          }),
        )
        .max(50)
        .optional()
        .describe("What the payload carries besides the email."),
      dry_run: dryRunArg,
    }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    run: async ({ dry_run, ...body }, { api }) =>
      api.request("POST", "/api/v1/events", {
        body,
        query: dryRunQuery(dry_run),
        idempotencyKey: dry_run ? undefined : await idempotencyKey("create_event", body),
      }),
  }),

  defineTool({
    name: "create_automation",
    title: "Create an automation",
    description:
      "Creates a DRAFT automation from an export; it does not run until set_automation_status live. Every email step must resolve to a trigger of the workspace (by emailRef name, or by emails). Check with dry_run: true. Errors name steps by the ids you sent (nodes.<id>). Name only events and fields from list_events or the user. The answer's warnings list what saved but is probably wrong: fix them, or tell the user.",
    inputSchema: z.object({ ...exportArgs, dry_run: dryRunArg }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    run: async ({ dry_run, ...body }, { api }) =>
      api.request("POST", "/api/v1/automations", {
        body,
        query: dryRunQuery(dry_run),
        idempotencyKey: dry_run ? undefined : await idempotencyKey("create_automation", body),
      }),
  }),

  defineTool({
    name: "update_automation",
    title: "Replace an automation's draft",
    description:
      "Replaces the graph, settings and name with an export (get_automation first, change it, send it back); steps keep their ids and statistics. On a LIVE automation this publishes at once, so the graph must be complete; set it paused first to keep an incomplete draft. Check with dry_run: true. The answer's warnings list what saved but is probably wrong: fix them, or tell the user.",
    inputSchema: z.object({ id: idArg("automation"), ...exportArgs, dry_run: dryRunArg }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    run: ({ id, dry_run, ...body }, { api }) =>
      api.request("PUT", `/api/v1/automations/${id}`, { body, query: dryRunQuery(dry_run) }),
  }),

  defineTool({
    name: "set_automation_status",
    title: "Publish or pause an automation",
    description:
      "live: goes live with the builder's checks (a NOT_PUBLISHABLE error lists every reason it cannot); from then on it emails real contacts. Go live only when the user asked for it or confirms, and test with test_automation first. paused: no new runs start; runs in progress finish.",
    inputSchema: z.object({
      id: idArg("automation"),
      status: z.enum(["live", "paused"]),
    }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    run: ({ id, status }, { api }) =>
      api.request("POST", `/api/v1/automations/${id}/${status === "live" ? "publish" : "pause"}`),
  }),

  defineTool({
    name: "test_automation",
    title: "Test an automation",
    description:
      "Runs the saved draft once for a member of the organization (the contact is created if needed), from a sample event with payload. Delays are skipped, a wait for an event lasts at most 60 seconds, emails are real. On Senlo Cloud, while the workspace's sending is not on yet (domain not verified or still in review), the emails go through Senlo's sandbox (members with a confirmed address, the same 30 tests as send_test), so test before asking the user to set up a domain. Answers a run_id: call get_automation_run until finished is true.",
    inputSchema: z.object({
      id: idArg("automation"),
      email: z.string().email().describe("A member's address; a refused one returns the allowed ones."),
      payload: z.record(z.string(), z.unknown()).optional().describe("The trigger event's payload: what {{event.*}} reads."),
    }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    run: async ({ id, ...body }, { api }) => {
      const { runId } = await api.request<{ runId: number }>("POST", `/api/v1/automations/${id}/test-runs`, { body });
      return { run_id: runId, next: "Call get_automation_run with this run_id until finished is true." };
    },
  }),

  defineTool({
    name: "get_automation_stats",
    title: "Get an automation's statistics",
    description:
      "How a live automation did over the last days: runs that started, by outcome (goal = converted), messages sent, what became of the email and SMS (delivered, bounced, unique opens and clicks, unsubscribes), each step by status (exited: runs that ended early at it), revenue and a chart. Test runs are left out. Asked to review how an automation performs or where contacts drop out, read this with get_automation (to name the steps) and say which step loses people and why, with the numbers. Opens are inflated by mail privacy features: judge by clicks and the goal. revenue is what contacts paid within 7 days of a click in the automation's emails, by currency (never add currencies up), in all and for each step; ordinary renewals are left out, so it is less than the user sees in Stripe or Paddle. It shows what followed a click, not that the email caused it. testMode: test payments, not real money. connected false and no amounts: say that connecting Stripe or Paddle in Senlo (Integrations) shows revenue, not that the automation earned nothing.",
    inputSchema: z.object({
      id: idArg("automation"),
      days: z.number().int().min(1).max(365).optional().describe("The period: the last this many days (default 30)."),
      interval: z.enum(["day", "hour"]).optional().describe("The chart's buckets (default day; hourly only up to 7 days)."),
      channel: z
        .enum(["email", "sms", "slack", "discord", "teams", "telegram"])
        .optional()
        .describe("Only messages on this channel in sent, messages and the chart; runs and steps are not narrowed."),
    }),
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: ({ id, days, interval, channel }, { api }) =>
      api.get(`/api/v1/automations/${id}/stats`, { days, interval, channel }),
  }),

  defineTool({
    name: "get_automation_ab_tests",
    title: "Get an automation's A/B test results",
    description:
      "Every A/B test step of the automation: not_started, running or winner, and each variant's runs, goals, delivered, unique opens and clicks, unsubscribes and rates since the test started (test runs left out). Compare by conversionRate when the automation has a goal, by clickRate otherwise; under 100 delivered per variant say it is too early to tell. The winner is picked by the user in Senlo (the automation's A/B tests tab): recommend one, do not claim you picked it. The variants' emails and weights are in get_automation (data.variants of the ab_test step).",
    inputSchema: z.object({ id: idArg("automation") }),
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: ({ id }, { api }) => api.get(`/api/v1/automations/${id}/ab-tests`),
  }),

  defineTool({
    name: "get_automation_run",
    title: "Check an automation run",
    description:
      "A run and its steps: each step's type, status and result. A FAILED step carries its error in result. finished is true once the run has ended.",
    inputSchema: z.object({ run_id: z.number().int().positive() }),
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: async ({ run_id }, { api }) => {
      const run = await api.get<{ status: string }>(`/api/v1/automation-runs/${run_id}`);
      return { ...run, finished: FINISHED.has(run.status) };
    },
  }),
];
