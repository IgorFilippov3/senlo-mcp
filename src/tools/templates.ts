import { z } from "zod";
import { defineTool } from "./types.js";
import { dryRunArg, dryRunQuery, idArg, idempotencyKey, pageArgs } from "./shared.js";

const design = z
  .record(z.string(), z.unknown())
  .describe("The email as a design document: { version, settings, rows: [...] }. Never HTML (an imported HTML template changes through html). See get_guide.");

const variables = z
  .record(z.string(), z.unknown())
  .describe("Values for the template's {{variables}}, as the send call would pass them in data.");

export const templateTools = [
  defineTool({
    name: "list_templates",
    title: "List email templates",
    description: "The workspace's email templates, newest first, without their designs.",
    inputSchema: z.object(pageArgs),
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: ({ limit, cursor }, { api }) => api.get("/api/v1/templates", { limit, cursor }),
  }),

  defineTool({
    name: "get_template",
    title: "Get an email template",
    description:
      "One template with its design document, to read or change it, with warnings: what is saved but probably wrong (variants with no fallback, a button to a site's home page). A template with format \"html\" is code imported from another service: design is null and the code is in html; its variables are the {{tags}} in the code.",
    inputSchema: z.object({ id: idArg("template") }),
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: ({ id }, { api }) => api.get(`/api/v1/templates/${id}`),
  }),

  defineTool({
    name: "create_template",
    title: "Create an email template",
    description:
      "Creates a template from a design document; Senlo renders the HTML, and the template opens in the visual editor. Check it first with dry_run: true. Errors list each invalid field with its path (design.rows[0].columns[0].blocks[1].data.href): fix those and call again. Use {{variableName}} for values the sending code passes, and list them on the trigger. The answer's warnings list what saved but is probably wrong: fix them, or tell the user.",
    inputSchema: z.object({
      name: z.string().min(1).max(255).describe("Internal name, such as \"Password reset\"."),
      subject: z.string().min(1).max(255).describe("Subject line; may use {{variables}}."),
      preheader: z.string().max(255).optional().describe("Preview text inboxes show next to the subject."),
      locale: z.string().optional().describe("Language code, default \"en\"."),
      design,
      dry_run: dryRunArg,
    }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    run: async ({ dry_run, ...body }, { api }) =>
      api.request("POST", "/api/v1/templates", {
        body,
        query: dryRunQuery(dry_run),
        idempotencyKey: dry_run ? undefined : await idempotencyKey("create_template", body),
      }),
  }),

  defineTool({
    name: "update_template",
    title: "Change an email template",
    description:
      "Changes the fields sent; design replaces the whole document (get_template first, change it, send it back). For an HTML template (format \"html\"), html replaces its code; sending design instead rebuilds it as a designed template, which replaces the code the user had, so do that only when asked. Every change is kept as a version the user can restore in the editor's History. Check with dry_run: true. The answer's warnings list what saved but is probably wrong: fix them, or tell the user.",
    inputSchema: z.object({
      id: idArg("template"),
      name: z.string().min(1).max(255).optional(),
      subject: z.string().min(1).max(255).optional(),
      preheader: z.string().max(255).nullable().optional().describe("null clears it."),
      locale: z.string().optional(),
      design: design.optional(),
      html: z
        .string()
        .min(1)
        .optional()
        .describe("The whole code of an HTML template (format \"html\"); not for a designed template. Not together with design."),
      dry_run: dryRunArg,
    }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    run: ({ id, dry_run, ...body }, { api }) =>
      api.request("PATCH", `/api/v1/templates/${id}`, { body, query: dryRunQuery(dry_run) }),
  }),

  defineTool({
    name: "preview_template",
    title: "Preview an email",
    description:
      "Renders a saved template (template_id) or an unsaved design, with data for its variables: { subject, html, text }. An HTML template is its code with the data filled in. Stores and sends nothing. Use it to compare with an original email or to check variables before saving.",
    inputSchema: z.object({
      template_id: idArg("template").optional(),
      design: design.optional(),
      subject: z.string().max(255).optional().describe("Overrides the subject for this preview."),
      preheader: z.string().max(255).nullable().optional(),
      data: variables.optional(),
    }),
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: ({ template_id, ...rest }, { api }) =>
      api.request("POST", "/api/v1/templates/preview", {
        body: { ...(template_id !== undefined ? { templateId: template_id } : {}), ...rest },
      }),
  }),

  defineTool({
    name: "send_test",
    title: "Send a test email",
    description:
      "Sends the saved template now, through the workspace's sending, to a member of the workspace's organization (self-hosted: its owner). Any other address is refused, with the allowed ones in the error. This is a real email; on Senlo Cloud it counts toward the plan. On Senlo Cloud a workspace whose sending is not on yet (domain not verified or still in review) can still test: the email goes through Senlo's sandbox (Senlo's sender, members with a confirmed address, 30 per organization), so send it instead of asking the user to set up a domain first. The answer's `sandbox` then gives the tests left and the next step to tell the user: production email needs a verified sending domain and a short review by Senlo.",
    inputSchema: z.object({
      template_id: idArg("template"),
      to: z.string().email().describe("A member's address; whoami does not list them, a refused address returns the allowed ones."),
      from: z.string().email().optional().describe("Sender; default: the workspace's. Ignored in the sandbox."),
      data: variables.optional(),
    }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    run: ({ template_id, ...body }, { api }) =>
      api.request("POST", `/api/v1/templates/${template_id}/test-send`, { body }),
  }),
];
