# Changelog

## 0.6.1 - 2026-12-26

### Changed
- **`get_automation_stats` tells the agent about revenue**: what contacts paid within 7 days of a click, by currency, for the automation and each step. The agent is told what the number leaves out, not to add currencies up, not to claim that an email caused a payment, and to suggest connecting Stripe or Paddle when neither is. Needs a Senlo with revenue in API v1 (`@senlo/core` 0.0.197); an older one answers without it.

## 0.6.0 - 2026-12-24

### Added
- **Segments: `list_segments`, `get_segment`, `create_segment`.** Groups of contacts by rules on their fields and on what they did. `create_segment` with `dry_run` says how many contacts match, and the agent tells the user before it creates one. Counts only, never who is in a segment. Needs a Senlo with segments in API v1 (`@senlo/next` 0.0.86); an older one answers an error.

### Changed
- The server instructions name segments and the triggers that need no event of the moment: entered or left a segment, stopped doing something. 27 tools; still none deletes anything.

## 0.5.0 - 2026-12-20

### Added
- **`create_event`: the agent writes down a new event.** Its name, what it means and the fields of its payload (`POST /api/v1/events`), once the user agreed to it. It shows on the user's Events page and in the automation builder before the code sends the first one. `dry_run` only checks; an event that is already described answers `CONFLICT`, as descriptions are edited in Senlo.

### Changed
- **`list_events` reads the event registry.** Each event has its `kind` (described, discovered, expected, system), description, typed fields, when the last one came, counts for 7 and 30 days, and the automations that use it. Needs a Senlo with the event registry (`@senlo/next` 0.0.77); against an older one `create_event` answers an error and `list_events` gives the old shape.
- The server instructions tell the agent to describe an agreed new event. 24 tools; still none deletes anything.

## 0.4.3 - 2026-12-18

### Changed
- **`test_automation` no longer speaks of a missing provider on Senlo Cloud.** It and `send_test` say tests go through the sandbox until the domain is verified and Senlo has reviewed the organization, and the agent tests first instead of asking the user to set up a domain.

## 0.4.2 - 2026-12-16

### Changed
- **Senlo Cloud sends from the user's verified domain, not their own provider**, and the server's instructions and `send_test` say so: a workspace with no verified domain yet still tests through the sandbox, and the next step to tell the user is to verify a sending domain.

## 0.4.1 - 2026-12-13

### Added
- **HTML templates (imported code).** `update_template` takes `html`: the whole code of a template with `format: "html"` (one imported from Mandrill, for example). `get_template`, `update_template` and `preview_template` say how such a template reads (`design` null, the code in `html`, variables are the code's tags), and that sending `design` rebuilds it as a designed template, which the agent does only when asked. The server instructions and the README name the exception to "never HTML". Needs `@senlo/core` 0.0.144 (`format`, `html` in API v1, guide version 18).

## 0.4.0 - 2026-12-12

### Added
- **`get_automation_stats`: how a live automation does.** Runs by outcome (goal = converted), messages sent, delivery and engagement (unique opens and clicks, unsubscribes), each step by status with the runs that left early at it, and a chart, over the last `days` (`interval`, `channel` optional). Test runs are left out. Asked to review an automation's performance, the agent reads it with `get_automation` and names the step that loses people, with numbers, and judges by clicks and the goal rather than opens (`GET /api/v1/automations/{id}/stats`, needs `@senlo/next` 0.0.60).
- **`get_automation_ab_tests`: A/B test results.** Each A/B test step's status (not started, running, winner) and every variant's runs, goals, delivered, opens, clicks, unsubscribes and rates since the start. The description tells the agent to compare by conversion with a goal and by clicks without, to call fewer than 100 delivered per variant too early, and to recommend a winner rather than claim to pick one: the user picks it in Senlo (`GET /api/v1/automations/{id}/ab-tests`, needs `@senlo/next` 0.0.62).
- The server instructions name both. 23 tools; still none deletes anything.

### Changed
- Automations with an A/B test step go through `create_automation` / `update_automation` as they are: the step (`ab_test`, variants with `emailRef`) is described in `get_guide` (version 17).

## 0.3.4 - 2026-12-07

### Changed
- **`test_automation` works before a provider is connected (Senlo Cloud).** Its description says the run's emails go through Senlo's sandbox (members with a confirmed address, the same 30 tests as `send_test`), so the agent tests an automation instead of asking for a provider first. Needs a Senlo with sandbox test runs (`@senlo/core` 0.0.122).

## 0.3.3 - 2026-12-05

### Changed
- **`send_test` works before a provider is connected (Senlo Cloud).** The description says that a workspace with no provider tests through Senlo's sandbox (Senlo's sender, members with a confirmed address, 30 per organization), so the agent sends the first test instead of sending the user to set up a provider, and passes on the answer's `sandbox.next`. `from` is ignored there. The server instructions say so too. Needs a Senlo with the sandbox (IHO-25).

## 0.3.2 - 2026-12-04

### Fixed
- **Every tool carries its title in its annotations too.** Clients read a tool's `title`, but Anthropic's connector directory reads `annotations.title`, and flagged all 21 tools as missing one. The two are now the same.

## 0.3.1 - 2026-12-03

### Added
- **`server.json` for the official MCP Registry**, as `io.senlo/mcp` pointing at `https://mcp.senlo.io/mcp`. Its version follows `package.json` (a test checks), so each release can be published to the registry as it is.

### Changed
- **`get_automation` and `get_template` say they answer warnings.** Senlo now sends `warnings` when an automation or template is read, not only written; the descriptions tell the agent to start a review from them. Asked to check the win-back automation, an agent that only read it retold the redundant waits on the goal's event as intended logic and missed two buttons to the home page.

## 0.3.0 - 2026-12-02

### Added
- **`list_events`: the events the workspace gets.** Senlo's system events and the ones the user's code sent, each with how many came, when the last one did and the top-level fields of its payload (`GET /api/v1/events`, needs a Senlo with it). Building a win-back automation from a vague prompt, an agent invented the event that ends it, a payload field and its values; now it can look them up, and the tool says that a name not on the list has never come.

### Changed
- **Agents are told to read Senlo's warnings.** `create_template`, `update_template`, `create_automation` and `update_automation` say that the answer's `warnings` list what saved but is probably wrong, and to fix them or tell the user; Senlo now sends them on every create and change, not only on a dry run. The tools already passed them on as they are.
- **The server's instructions say to ask before guessing.** Ask what the build depends on and wait for the answers; take event names and fields from `list_events`; if the user says to go ahead anyway, end with every assumption made.

## 0.2.1 - 2026-12-02

### Changed
- **With OAuth on, every call to Senlo carries the client's address.** The server reads `X-Real-IP` from the proxy in front of it and sends it as `Senlo-Client-Ip`, together with `Senlo-Mcp-Secret`, which now goes with API keys too, not only with OAuth tokens. Senlo trusts the address only next to the secret. Before, the server called Senlo on the internal network with no address at all, so Senlo's limit on failed sign-ins per IP never counted anything that came through MCP, and a wrong API key could be retried without end. The server must sit behind a proxy that overwrites `X-Real-IP` (Caddy: `header_up X-Real-IP {remote_host}`); without OAuth nothing changes.

## 0.2.0 - 2026-12-01

### Added
- **OAuth sign-in, for Senlo Cloud.** With `SENLO_OAUTH_ISSUER`, `MCP_RESOURCE_URL` and `SENLO_MCP_SECRET` set, the server publishes its protected resource metadata at `/.well-known/oauth-protected-resource` (bare and with the MCP path) and answers a missing or invalid token with `401` and a `WWW-Authenticate` challenge, so claude.ai, Claude Code and other clients find where to sign in and refresh an expired token on their own. Access tokens are checked against the authorization server's keys (issuer, audience, expiry; tokens of AI agent profiles are refused) before the MCP request runs, and go to Senlo with the `Senlo-Mcp-Secret` header, without which Senlo refuses them. API keys keep working as before, and without the OAuth variables nothing changes.
- **`SENLO_OAUTH_DEBUG=1` logs the claims of accepted OAuth tokens** (user, project, client, consent id, issue and expiry times; never the token), for checking an authorization server's setup.

### Changed
- **`pnpm dev` reads `.env`.** Before, the variables had to be exported by hand, and the server stopped with "SENLO_API_URL is required" even with a filled-in `.env`.

## 0.1.2 - 2026-11-29

### Fixed
- **Event snippets pass contact attributes.** `get_send_snippet` with `event` takes `metadata` and writes it into the code, and its description tells the agent to look at which `{{contact.*}}` tags the automation's emails read. Without it, a snippet for a welcome automation sent only `name`, and an email greeting `{{contact.first_name}}` would have shown the tag as written.
- **PHP snippets send empty `data`, `metadata` and `payload` as objects.** An empty PHP array encodes as a JSON array, which Senlo refuses where it expects an object.
- **`send_test` no longer says a test counts toward a plan on a self-hosted instance.** Only Senlo Cloud has plans.

## 0.1.1 - 2026-11-29

Fixes from the first runs of both scenarios on a self-hosted Senlo.

### Added
- **`get_send_snippet` writes the code that sends an event.** Pass `event` (and a sample `payload`) instead of `trigger_id`: the code posts to `/api/events`, which starts the automations waiting for it. After building an automation, an agent could tell the user to "send the event" but had no code to give.

### Changed
- **`set_automation_status` asks for the user's go-ahead before `live`.** A live automation emails real contacts; the description now says to go live only when the user asked for it or confirms.

## 0.1.0 - 2026-11-28

First version: 20 tools over Senlo's API v1, Streamable HTTP, API-key sign-in, Docker image and CI.
