import type { ToolAnnotations } from "@modelcontextprotocol/server";
import type { z } from "zod";
import type { SenloClient } from "../senlo-client.js";

/** What a tool reaches: Senlo's API as the caller, and the address their code uses. */
export interface ToolContext {
  api: SenloClient;
  publicUrl: string;
}

/** One MCP tool: its schema and what it does with the parsed arguments. */
export interface ToolDefinition<S extends z.ZodObject = z.ZodObject> {
  name: string;
  title: string;
  description: string;
  inputSchema: S;
  annotations: ToolAnnotations;
  run(args: z.infer<S>, ctx: ToolContext): Promise<unknown>;
}

/** Keeps each tool's argument type tied to its own schema in a mixed list. */
export function defineTool<S extends z.ZodObject>(tool: ToolDefinition<S>): ToolDefinition {
  return tool as unknown as ToolDefinition;
}
