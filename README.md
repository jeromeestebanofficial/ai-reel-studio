# AI Short-Form Video Studio

AI Short-Form Video Studio is a self-hosted workspace for producing short vertical videos. It coordinates research, scripting, scene creation, narration, editing, and quality review, then gives an operator a single place to review artifacts, request revisions, and manage publishing.

## Features

- Track production stages, review scripts and renders, and approve work at configurable checkpoints. Clip-mix jobs have a separate checkpoint for reviewing source clips.
- Connect YouTube and Facebook Pages for publishing and engagement. Use analytics runs and a persistent idea board to plan topics and check them against earlier work.
- Connect Google for Gmail inbox triage, reply drafts, Calendar events, and Drive archives. Telegram can deliver notifications and archive copies.
- Queue office tasks, including development reviews, social planning, and job-search research. The front desk turns requests into tasks for the relevant workflow.
- Access the dashboard from a browser or through the Android companion app.

## Architecture and stack

The Node.js server serves the HTML, CSS, and JavaScript dashboard, handles REST requests, and streams job events to the browser using Server-Sent Events. It starts separate Node.js worker processes for production, office tasks, and analytics. The production orchestrator selects a configured OpenCode or Claude Code runner for each stage, records artifacts and status to disk, and uses FFmpeg and FFprobe for media checks. Optional rendering tools and workflow assets are installed separately.

State is file-based. Each job has a directory with its status, deliverables, and review history. Settings, task output, and integration configuration live under `DATA_DIR`. The Android app uses Flutter and embeds the dashboard in a WebView. The included container setup runs the Node.js application behind Caddy.

## Repository structure

| Path | Purpose |
| --- | --- |
| `server/` | HTTP server, owner sessions, task APIs, and account connections |
| `office/` | Browser dashboard, review screens, and mobile web shell |
| `orchestrator/` | Production stages, task scheduling, model runners, and workflow templates |
| `analyze/` | Channel metrics, topic suggestions, and duplicate checks |
| `clipper/`, `tools/` | Clip selection, media processing, narration, and Google tooling |
| `publish/` | Authorization flows, uploads, and archive integrations |
| `mobile-app/` | Flutter Android companion |
| `docker/`, `scripts/` | Container entrypoint, proxy configuration, and local utilities |
| `studio.config.json` | Shared application and workflow defaults |

## Prerequisites

- Node.js 22 or later and npm for the server and simulated workflow. The root package has no npm dependencies.
- OpenCode or Claude Code with access to the configured models for live workflows. Configure filesystem and tool permissions in the runner for the directories and commands the selected workflow needs.
- FFmpeg and FFprobe for media production and validation. The clip tools also require Python with `yt-dlp`.
- An OpenMontage installation and the rendering tools referenced by the selected workflow for full production. For 3D asset reuse, point the application at a compatible asset library.
- Flutter and an Android SDK for the companion app. Docker Engine and Compose are needed for the container deployment.

## Local setup

From the checkout root:

```sh
mkdir -p data
DATA_DIR=./data npm start
```

Open the studio at `http://127.0.0.1:7777`. The loopback server can start with empty runtime state and disconnected integrations. Set `DATA_DIR` consistently for standalone workers and the server so they share the same jobs and settings.

To use an environment file locally, copy `.env.example` to `.env`, set the process variables you need, and start the server with `node --env-file=.env server/server.mjs`. Application connections use the separate `KEY=VALUE` file identified by `SECRETS_FILE`, which defaults to `secrets/publish.env` under `DATA_DIR`. Add the relevant connection fields there or use the dashboard’s connection flows. Gmail, Calendar, and Drive share the Google OAuth client used by the YouTube flow.

For Android development, run `flutter pub get` and `flutter run` from `mobile-app/`. Enter the reachable studio address in the app and use HTTPS for a remote instance.

## Environment variables

| Name | Purpose |
| --- | --- |
| `HOST`, `PORT` | HTTP bind address and port |
| `DATA_DIR` | Directory for jobs, settings, task output, and integration state |
| `PROJECTS_ROOT`, `OPENMONTAGE_DIR`, `ASSET_LIBRARY_DIR` | Development project root, rendering installation, and shared 3D asset library |
| `OPENCODE_BIN`, `OPENCODE_CONFIG` | OpenCode executable and optional local runner configuration |
| `PYTHON` | Python executable for the clip tools |
| `OWNER_PASSWORD`, `SESSION_SECRET` | Owner login password and optional session-signing override |
| `TZ_STUDIO`, `SCHEDULER`, `DAILY_RUN_TIME` | Studio timezone, scheduler opt-in, and daily production time |
| `DOMAIN` | Hostname for the Caddy proxy in Compose deployments |
| `SECRETS_FILE` | Override for the integration configuration file |
| `CLAUDE_CODE_OAUTH_TOKEN`, `ANTHROPIC_API_KEY` | Claude Code authentication options for unattended runs |
| `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID`, `ELEVENLABS_MODEL_ID` | Narration service access, voice, and model |
| `YT_CLIENT_ID`, `YT_CLIENT_SECRET` | Google OAuth client configuration |
| `YT_REFRESH_TOKEN`, `YT_CHANNEL_TITLE` | YouTube connection state and display name |
| `GMAIL_REFRESH_TOKEN`, `GMAIL_ADDRESS` | Google account connection state and display address for Gmail, Calendar, and Drive |
| `FB_APP_ID`, `FB_APP_SECRET`, `FB_USER_TOKEN` | Meta application and user authorization for connecting a Page |
| `FB_PAGE_ID`, `FB_PAGE_NAME`, `FB_PAGE_TOKEN` | Facebook Page identity and access |
| `TG_BOT_TOKEN`, `TG_BOT_NAME`, `TG_OWNER_CHAT`, `TG_NOTIFY` | Telegram connection, owner chat, and notification preference |

YouTube, Google, Facebook, and Telegram fields belong in the integration file. The other fields are process variables. ElevenLabs settings can also come from the OpenMontage environment file.

## Commands

| Command | Purpose |
| --- | --- |
| `npm start` / `npm run studio` | Start the dashboard server |
| `npm run produce -- --topic "Topic"` | Start a live production job |
| `npm run dry-run -- --topic "Demo topic"` | Simulate production stages and review handoffs |
| `node orchestrator/run.mjs --job <id>` | Resume an existing live production job |
| `node analyze/run.mjs` / `node analyze/check.mjs` | Collect insights or check the idea board against existing content |
| `node clipper/clip.mjs "Topic"` | Build a vertical clip from a matching source |
| `node tools/google.mjs help` | Show the available Gmail and Calendar commands |

## Testing

The root package has no configured lint, test, or build script. Use the Node.js syntax checker and the simulated workflow for a local check:

```sh
git ls-files -z '*.js' '*.mjs' | xargs -0 -n1 node --check
DATA_DIR=./data npm run dry-run -- --topic "Demo topic"
```

A standard dry run should reach owner approval. To smoke-test a fresh instance, start it with an empty data directory and check `/healthz`, the dashboard, and the empty job, task, and insights views. For the Android code, run `flutter analyze` from `mobile-app/`.

## Screenshots

_Screenshot placeholder. Dashboard and review-screen captures will be added when available._

## Automatic Codex fallback

The studio keeps the configured free models and Claude tiers. If Claude Code is missing, signed out, offline, stalled or rate-limited, the same request goes to the local Codex CLI. After a usage limit, all new workers skip Claude until its reported reset time (15 minutes if unknown). Check `codex login status` as the studio user and run `codex login` if needed. Each fallback reads the current Codex ChatGPT sign-in and runs the account’s default model at standard speed. Open the floating worker panel to check the email and workspace. A rejected request only affects that job. Set `CODEX_BIN` to a native executable path if the server cannot find it on PATH. Restart the studio after changing the environment.

Chat and clipping use read-only mode. Agents use workspace-write in the job or project folder with the job folder added for project work. Network access and external tools depend on the local sandbox. Codex uses its own plan and limits. The studio dollar counter and per-stage Claude budget exclude Codex usage.

On Windows x64, install a standalone CLI with `npm install --prefix node_modules/studio-cli @openai/codex --ignore-scripts` to use it ahead of the desktop CLI. An explicit `CODEX_BIN` takes precedence.

## Deployment and operations

The included Docker Compose stack runs the studio on an internal network and serves it through Caddy. Configure `DOMAIN` and a strong `OWNER_PASSWORD` in `.env`, provision writable `./data` for the container’s studio user, and mount the optional OpenMontage installation and runner assets as needed. Start with `docker compose up -d --build`. Caddy handles TLS for a reachable hostname.

Keep the data volume and the integration file outside source control and back them up according to the deployment’s retention requirements. Verify readiness at `/healthz`. Configure OAuth redirects using the callback shown in the connection screen. On a fresh instance the production scheduler is off and approval leaves publishing as a separate action. Connect and test each account before enabling scheduled production or publishing on approval. Local renders are retained by default when archived.

## Roadmap

- Add automated smoke coverage for clean-start, disconnected-account, and job resume scenarios.
- Expand operator documentation for restoring the data volume and recovering interrupted jobs.
- Add example projects and dashboard screenshots that can be used without external accounts.

## Contributing

Keep stage definitions, workflow templates, and expected artifacts aligned. Use an isolated data directory when checking changes, run the syntax and dry-run checks, and include the verification steps in the pull request.
