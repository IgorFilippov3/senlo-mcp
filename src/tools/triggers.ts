import { z } from "zod";
import { defineTool } from "./types.js";
import { dryRunArg, dryRunQuery, idArg, idempotencyKey, pageArgs } from "./shared.js";

const fields = {
  description: z.string().max(1000).nullable().optional(),
  from_name: z.string().max(255).nullable().optional().describe("Sender name; default: the workspace's."),
  from_email: z.string().email().nullable().optional().describe("Sender address; default: the workspace's."),
  variables: z
    .record(z.string(), z.unknown())
    .nullable()
    .optional()
    .describe(
      "A sample value for each variable the template uses, by name: { \"userName\": \"Ada\", \"resetLink\": \"https://...\" }. The names become merge tags in the editor; the sending code passes real values with the same names.",
    ),
  locale_templates: z
    .record(z.string(), z.number().int().positive())
    .nullable()
    .optional()
    .describe("Another template per contact locale: { \"de\": 43 }."),
};

/** The API's field names for the tool's. */
function toApi(args: Record<string, unknown>) {
  const map: Record<string, string> = {
    template_id: "templateId",
    from_name: "fromName",
    from_email: "fromEmail",
    variables: "variablesSchema",
    locale_templates: "localeTemplates",
  };
  return Object.fromEntries(Object.entries(args).map(([k, v]) => [map[k] ?? k, v]));
}

export const triggerTools = [
  defineTool({
    name: "list_triggers",
    title: "List triggers",
    description: "The workspace's triggers, newest first. A trigger is what code sends: its id, a recipient and data.",
    inputSchema: z.object(pageArgs),
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: ({ limit, cursor }, { api }) => api.get("/api/v1/triggers", { limit, cursor }),
  }),

  defineTool({
    name: "get_trigger",
    title: "Get a trigger",
    description: "One trigger: its template, sender and variables.",
    inputSchema: z.object({ id: idArg("trigger") }),
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: ({ id }, { api }) => api.get(`/api/v1/triggers/${id}`),
  }),

  defineTool({
    name: "create_trigger",
    title: "Create a trigger",
    description:
      "Creates the trigger for a template, so code can send it: the answer's id goes into the send call (get_send_snippet writes it). List every variable the template uses in variables. Check with dry_run: true.",
    inputSchema: z.object({
      name: z.string().min(1).max(255).describe("Shown in the dashboard, such as \"Password reset\"."),
      template_id: idArg("template"),
      ...fields,
      dry_run: dryRunArg,
    }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    run: async ({ dry_run, ...args }, { api }) => {
      const body = toApi(args);
      return api.request("POST", "/api/v1/triggers", {
        body,
        query: dryRunQuery(dry_run),
        idempotencyKey: dry_run ? undefined : await idempotencyKey("create_trigger", body),
      });
    },
  }),

  defineTool({
    name: "update_trigger",
    title: "Change a trigger",
    description: "Changes the fields sent, the template included; null clears an optional field. Check with dry_run: true.",
    inputSchema: z.object({
      id: idArg("trigger"),
      name: z.string().min(1).max(255).optional(),
      template_id: idArg("template").optional(),
      ...fields,
      dry_run: dryRunArg,
    }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    run: ({ id, dry_run, ...args }, { api }) =>
      api.request("PATCH", `/api/v1/triggers/${id}`, { body: toApi(args), query: dryRunQuery(dry_run) }),
  }),
];
