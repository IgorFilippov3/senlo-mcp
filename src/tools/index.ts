import { automationTools } from "./automations.js";
import { generalTools } from "./general.js";
import { segmentTools } from "./segments.js";
import { snippetTools } from "./snippet.js";
import { templateTools } from "./templates.js";
import { triggerTools } from "./triggers.js";
import type { ToolDefinition } from "./types.js";

/** Every tool the server offers, in the order clients list them. */
export const TOOLS: ToolDefinition[] = [
  ...generalTools,
  ...templateTools,
  ...triggerTools,
  ...automationTools,
  ...segmentTools,
  ...snippetTools,
];

export type { ToolContext, ToolDefinition } from "./types.js";
