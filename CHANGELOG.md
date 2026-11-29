# Changelog

## 0.1.1 - 2026-11-29

Fixes from the first runs of both scenarios on a self-hosted Senlo.

### Added
- **`get_send_snippet` writes the code that sends an event.** Pass `event` (and a sample `payload`) instead of `trigger_id`: the code posts to `/api/events`, which starts the automations waiting for it. After building an automation, an agent could tell the user to "send the event" but had no code to give.

### Changed
- **`set_automation_status` asks for the user's go-ahead before `live`.** A live automation emails real contacts; the description now says to go live only when the user asked for it or confirms.

## 0.1.0 - 2026-11-28

First version: 20 tools over Senlo's API v1, Streamable HTTP, API-key sign-in, Docker image and CI.
