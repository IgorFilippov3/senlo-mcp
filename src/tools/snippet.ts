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
  // An empty PHP array encodes as a JSON array, which Senlo refuses where it
  // expects an object; an empty object has to be one in PHP too.
  if (entries.length === 0) return "(object) []";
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

/** Senlo's rule for event names, so a bad one fails here and not in the user's code. */
const EVENT_NAME = /^[a-z0-9][a-z0-9_.:-]{0,63}$/;

/** The code that sends an event, which starts the automations listening for it. */
export function eventSnippet(
  language: SnippetLanguage,
  publicUrl: string,
  event: string,
  payload: Record<string, unknown>,
  metadata: Record<string, unknown> = {},
): string {
  const url = `${publicUrl}/api/events`;
  const comment = `Starts the automations that wait for "${event}". SENLO_API_KEY is a key with the "send" permission.`;

  switch (language) {
    case "javascript":
      return `// ${comment}
const response = await fetch("${url}", {
  method: "POST",
  headers: {
    Authorization: \`Bearer \${process.env.SENLO_API_KEY}\`,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({
    event: "${event}",
    email: user.email,
    name: user.name,
    metadata: ${indent(JSON.stringify(metadata, null, 2), 4)},
    payload: ${indent(JSON.stringify(payload, null, 2), 4)},
  }),
});
if (!response.ok) throw new Error(\`Senlo: \${(await response.json()).error}\`);`;
    case "python":
      return `# ${comment}
import os
import requests

response = requests.post(
    "${url}",
    headers={"Authorization": f"Bearer {os.environ['SENLO_API_KEY']}"},
    json={
        "event": "${event}",
        "email": user.email,
        "name": user.name,
        "metadata": ${python(metadata)},
        "payload": ${python(payload)},
    },
    timeout=10,
)
response.raise_for_status()`;
    case "php":
      return `<?php
// ${comment}
$ch = curl_init('${url}');
curl_setopt_array($ch, [
    CURLOPT_POST => true,
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_HTTPHEADER => [
        'Authorization: Bearer ' . getenv('SENLO_API_KEY'),
        'Content-Type: application/json',
    ],
    CURLOPT_POSTFIELDS => json_encode([
        'event' => '${event}',
        'email' => $user->email,
        'name' => $user->name,
        'metadata' => ${php(metadata)},
        'payload' => ${php(payload)},
    ]),
]);
$response = curl_exec($ch);
if (curl_getinfo($ch, CURLINFO_HTTP_CODE) >= 300) {
    throw new RuntimeException('Senlo: ' . $response);
}`;
    case "curl": {
      const body = { event, email: "user@example.com", name: "Ada", metadata, payload };
      return `# ${comment}
curl -X POST "${url}" \\
  -H "Authorization: Bearer $SENLO_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '${JSON.stringify(body).replace(/'/g, "'\\''")}'`;
    }
  }
}

export const snippetTools = [
  defineTool({
    name: "get_send_snippet",
    title: "Get the code that sends a trigger or an event",
    description:
      "Code for the user's app, in their language. trigger_id: sends that trigger's email, with its variables (sample values to replace). event: sends an event, which starts the automations waiting for it. Before an event snippet, read the automation's emails (get_automation, then each email step's trigger and its template with get_trigger and get_template): pass metadata with the contact attributes they read as {{contact.<attribute>}} (first_name, plan...), and payload with the fields they read as {{event.<field>}}; a tag without a value shows as written. Give one of trigger_id and event. The key the code reads (SENLO_API_KEY) must have the send permission: it is the app's key, not the one this connection uses.",
    inputSchema: z.object({
      trigger_id: idArg("trigger").optional(),
      event: z
        .string()
        .regex(EVENT_NAME, "lowercase letters, digits and _ . : -, starting with a letter or digit, 64 characters at most")
        .optional()
        .describe('The event an automation waits for, such as "user.signed_up".'),
      metadata: z
        .record(z.string(), z.unknown())
        .optional()
        .describe('With event: contact attributes, stored on the contact, for {{contact.<attribute>}} in the emails: { "first_name": "Ada" }. Not name or email, which have their own fields.'),
      payload: z
        .record(z.string(), z.unknown())
        .optional()
        .describe("With event: sample fields for {{event.*}} in the automation's emails."),
      language: z.enum(SNIPPET_LANGUAGES).describe("The language of the user's backend."),
    }),
    annotations: { readOnlyHint: true, openWorldHint: false },
    run: async ({ trigger_id, event, metadata, payload, language }, { api, publicUrl }) => {
      if ((trigger_id === undefined) === (event === undefined)) {
        throw new Error("Give either trigger_id (to send an email) or event (to start automations), not both and not neither.");
      }
      if (event !== undefined) {
        return {
          language,
          kind: "event",
          event,
          code: eventSnippet(language, publicUrl, event, payload ?? {}, metadata ?? {}),
          note: "Send it where the event happens in the app (after sign-up, say). The contact is created or updated from email, name and metadata; replace the sample values with the app's. The key needs the send permission.",
        };
      }
      const trigger = await api.get<Trigger>(`/api/v1/triggers/${trigger_id}`);
      return {
        language,
        kind: "trigger",
        code: sendSnippet(language, publicUrl, trigger),
        variables: Object.keys(trigger.variablesSchema ?? {}),
        note: "Replace the sample values and the recipient with your app's. The key needs the send permission.",
      };
    },
  }),
];
