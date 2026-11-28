import { z } from "zod";
import { defineTool } from "./types.js";
import { idArg } from "./shared.js";

export const SNIPPET_LANGUAGES = ["javascript", "python", "php", "curl"] as const;
export type SnippetLanguage = (typeof SNIPPET_LANGUAGES)[number];

interface Trigger {
  id: number;
  name: string;
  variablesSchema: Record<string, unknown> | null;
}

const indent = (text: string, spaces: number) => text.split("\n").join(`\n${" ".repeat(spaces)}`);

/** PHP's literal for a JSON value. */
function php(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value === "string") return `'${value.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
  if (typeof value === "number" || typeof value === "boolean") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(php).join(", ")}]`;
  const entries = Object.entries(value as Record<string, unknown>).map(([k, v]) => `${php(k)} => ${php(v)}`);
  return `[${entries.join(", ")}]`;
}

/** Python's literal for a JSON value. */
function python(value: unknown): string {
  if (value === null || value === undefined) return "None";
  if (value === true) return "True";
  if (value === false) return "False";
  if (typeof value === "string" || typeof value === "number") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(python).join(", ")}]`;
  const entries = Object.entries(value as Record<string, unknown>).map(([k, v]) => `${JSON.stringify(k)}: ${python(v)}`);
  return `{${entries.join(", ")}}`;
}

/** The code that sends a trigger, with its variables' sample values as placeholders. */
export function sendSnippet(language: SnippetLanguage, publicUrl: string, trigger: Trigger): string {
  const url = `${publicUrl}/api/triggered`;
  const data = trigger.variablesSchema ?? {};
  const body = { id: trigger.id, to: "recipient@example.com", data };

  switch (language) {
    case "javascript":
      return `// ${trigger.name}: SENLO_API_KEY is a key with the "send" permission.
const response = await fetch("${url}", {
  method: "POST",
  headers: {
    Authorization: \`Bearer \${process.env.SENLO_API_KEY}\`,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({
    id: ${trigger.id},
    to: user.email,
    data: ${indent(JSON.stringify(data, null, 2), 4)},
  }),
});
if (!response.ok) throw new Error(\`Senlo: \${(await response.json()).error}\`);`;
    case "python":
      return `# ${trigger.name}: SENLO_API_KEY is a key with the "send" permission.
import os
import requests

response = requests.post(
    "${url}",
    headers={"Authorization": f"Bearer {os.environ['SENLO_API_KEY']}"},
    json={
        "id": ${trigger.id},
        "to": user.email,
        "data": ${python(data)},
    },
    timeout=10,
)
response.raise_for_status()`;
    case "php":
      return `<?php
// ${trigger.name}: SENLO_API_KEY is a key with the "send" permission.
$ch = curl_init('${url}');
curl_setopt_array($ch, [
    CURLOPT_POST => true,
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_HTTPHEADER => [
        'Authorization: Bearer ' . getenv('SENLO_API_KEY'),
        'Content-Type: application/json',
    ],
    CURLOPT_POSTFIELDS => json_encode([
        'id' => ${trigger.id},
        'to' => $user->email,
        'data' => ${php(data)},
    ]),
]);
$response = curl_exec($ch);
if (curl_getinfo($ch, CURLINFO_HTTP_CODE) >= 300) {
    throw new RuntimeException('Senlo: ' . $response);
}`;
    case "curl":
      return `# ${trigger.name}: SENLO_API_KEY is a key with the "send" permission.
curl -X POST "${url}" \\
  -H "Authorization: Bearer $SENLO_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '${JSON.stringify(body).replace(/'/g, "'\\''")}'`;
  }
}

export const snippetTools = [
  defineTool({
    name: "get_send_snippet",
    title: "Get the code that sends a trigger",
    description:
      "Code that sends a trigger from the user's app, in their language, with the trigger's variables (sample values to replace with real ones). The key it reads (SENLO_API_KEY) must have the send permission: it is the app's key, not the one this connection uses.",
    inputSchema: z.object({
      trigger_id: idArg("trigger"),
      language: z.enum(SNIPPET_LANGUAGES).describe("The language of the user's backend."),
    }),
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: async ({ trigger_id, language }, { api, publicUrl }) => {
      const trigger = await api.get<Trigger>(`/api/v1/triggers/${trigger_id}`);
      return {
        language,
        code: sendSnippet(language, publicUrl, trigger),
        variables: Object.keys(trigger.variablesSchema ?? {}),
        note: "Replace the sample values and the recipient with your app's. The key needs the send permission.",
      };
    },
  }),
];
