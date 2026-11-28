import { z } from "zod";
import { defineTool } from "./types.js";

export const generalTools = [
  defineTool({
    name: "whoami",
    title: "Who am I connected as",
    description:
      "The Senlo workspace (project), permissions and instance (cloud or self-hosted) behind this connection. Call it first to check the connection works.",
    inputSchema: z.object({}),
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: (_args, { api }) => api.get("/api/v1/me"),
  }),

  defineTool({
    name: "get_guide",
    title: "Read the format guide",
    description:
      "How to write Senlo content: the usual order of calls, the email design document (rows, columns, blocks; templates are never HTML), variables and merge tags, design rules, turning a pasted HTML email into blocks, triggers, automations and their step types. Read it before creating the first template or automation. Add include: [\"schemas\"] for the exact JSON Schemas, [\"examples\"] for a complete email and example automations.",
    inputSchema: z.object({
      include: z
        .array(z.enum(["schemas", "examples"]))
        .optional()
        .describe("Extra parts: the JSON Schemas of the design document and automation export, and full examples."),
    }),
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: async ({ include = [] }, { api }) => {
      const guide = await api.get<Record<string, unknown>>("/api/v1/guide");
      const { schemas, examples, ...rest } = guide;
      return {
        ...rest,
        ...(include.includes("schemas") ? { schemas } : {}),
        ...(include.includes("examples") ? { examples } : {}),
      };
    },
  }),
];
