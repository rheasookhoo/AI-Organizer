# AI Organiser

A private personal workspace for turning notes, documents and transcripts into reviewed tasks and decisions. It also has projects, calendar blocks, daily planning, focus tracking, reports and a source-aware assistant.

## Start on Windows

Install Node.js 22.13 or newer and npm. From PowerShell in the project directory, run these commands.

```powershell
npm.cmd ci
if (!(Test-Path -LiteralPath .env.local)) {
    Copy-Item -LiteralPath .env.example -Destination .env.local
}
npm.cmd run dev
```

Open [the local workspace](http://127.0.0.1:3000). It starts with fictional notes, tasks and a calendar. Embedded PostgreSQL keeps data in `.organiser/db` and private originals in `.organiser/files`. Start one app process per embedded data directory. Set `ORGANISER_SEED=0` before the first start of a fresh embedded workspace if you want to start empty.

The Next.js development and local production scripts bind to `127.0.0.1`. Local access requires no account.

## Connect OpenRouter

Save your key on the `OPENROUTER_API_KEY=` line in the project’s `.env.local` and restart the app. The file is ignored by Git. In **Settings**, choose **Verify saved connection**. Set `OPENROUTER_MODEL` and `OPENROUTER_AUDIO_MODEL` in `.env.local` or save non-secret model IDs in **Settings**. The app checks the catalogue before calling a model. If no text model has been set, it selects an available zero-priced model and requests zero-priced routing. Explicitly selected models may incur usage charges. Transcription requires a model listed by OpenRouter for speech-to-text. [Model catalogue](https://openrouter.ai/docs/api/api-reference/models/list-all-models-and-their-properties) · [Structured outputs](https://openrouter.ai/docs/guides/features/structured-outputs) · [Transcription guide](https://openrouter.ai/blog/tutorials/transcription-on-openrouter/)

Set `OPENROUTER_FALLBACK_MODEL` alongside an explicit primary text model to enable failover. The app tries the fallback when the primary is unavailable, rate limited, times out, or returns unusable output. It validates both models' responses before using them. Credential and billing errors are returned directly.

Mistral 5 Nano and Gemma 4 31B are a tested pair for this workspace. Both are metered OpenRouter models. [Mistral 5 Nano](https://openrouter.ai/mistralai/mistral-5-nano) · [Gemma 4 31B](https://openrouter.ai/google/gemma-4-31b-it)

```dotenv
OPENROUTER_MODEL=mistralai/mistral-5-nano
OPENROUTER_FALLBACK_MODEL=google/gemma-4-31b-it
```

Using AI sends the relevant text, workspace context or audio to OpenRouter and the selected model provider. Text capture, manual tasks, local search, calendar, focus and ordinary planning remain available while OpenRouter is unconfigured or unavailable.

## Use local Supabase

Start Docker Desktop and run these commands from the project directory. The local services and database belong to the `ai-organizer` Supabase CLI project.

```powershell
npm.cmd exec supabase -- start
npm.cmd exec supabase -- status
```

Copy the printed **Database URL**, **API URL** and **Secret key** into the matching server settings in `.env.local`. Older CLI versions may label the last value **service_role**. The app also reads `SUPABASE_SERVICE_ROLE_KEY` for a legacy key. The local settings take this shape.

```dotenv
ORGANISER_DB=supabase
DATABASE_URL=
SUPABASE_URL=
SUPABASE_SECRET_KEY=
```

Restart Next.js. A freshly started Supabase stack applies the migration and fictional seed data. **Settings** should show Supabase connected. The embedded and Supabase data stores are independent. To move records across, export a backup from the first workspace and restore it in the second. Original binary files require a separate transfer. Stop the stack with `npm.cmd exec supabase -- stop`. Keep the development stack on your machine and check Docker’s local network exposure before running it on a shared network. [Supabase local development](https://supabase.com/docs/guides/local-development) · [Supabase server key types](https://supabase.com/docs/guides/getting-started/api-keys)

## From notes to tasks

1. Open **Quick capture** and paste the text, or select **Document** or **Voice**. Review extracted text or edit the transcript before saving. Capture types include pasted notes, brain dumps, quick captures, documents and voice.
2. Open the entry in **Smart Inbox** and choose **Process with AI**. Read the proposed summary alongside the original capture.
3. Open **Edit suggestion** to set or confirm the owner, due date, priority, project and dependencies. When a match is flagged, compare existing and proposed values and select the appropriate resolution.
4. Approve individually or select multiple suggestions and choose **Approve selected**. Save a draft to return later. Approved tasks link to their source note and an exact excerpt when available.
5. Find the tasks in **My Tasks**. Change status in the list, on the board, or in task details. The calendar distinguishes working blocks from deadlines.

The six fictional notes in [samples](./samples) cover structured notes, a brain dump, missing information, duplicates, conflicting decisions and prerequisites. The first three are also the live OpenRouter acceptance samples.

A fresh fictional workspace includes an editable draft under **New client handover notes**. It demonstrates selective approval without using an API key.

## Other workflows

- **Daily Planner** creates an initial draft for the local day. Generate a new plan for a selected date or ask OpenRouter to rank work. Approve the blocks that you want on the calendar.
- **Knowledge Base** keeps original captures, edited working text, approved summaries and source links. **Decision Tracker** shows revisions and links back to their sources.
- **AI Command Centre** retrieves relevant records, answers with links and can propose completing tasks or scheduling and moving work blocks. Review affected records before approval. Eligible changes can be undone from activity history.
- **Focus Centre** persists the timer in the current browser profile and records finished sessions in PostgreSQL. **Reports** uses those sessions and actual task data. Report completion rate divides completed tasks created in the period by all tasks created in that period.
- **Notifications** includes deadlines, blockers, reviews, waiting tasks and upcoming focus blocks. Browser notifications require permission and the app to be open. Follow-up drafts can be copied for manual sending.
- **Settings** exports a versioned JSON backup and restores it after confirmation. Backups include records and extracted text. Original attachments and recordings are excluded. Save original files separately if you need an archival copy.

## Tests

```powershell
npm.cmd test
npm.cmd run test:browser
npm.cmd run build
npm.cmd audit
```

Browser tests use installed Microsoft Edge on Windows when available. If you need Playwright’s Chromium build, run `npm.cmd exec playwright -- install chromium`. The browser suite builds a separate copy of the app and launches it on port 3106 with a fresh temporary database. It disables the OpenRouter key for repeatable error-state testing.

To run the three fictional examples against OpenRouter and a separate in-memory PostgreSQL database, use this command after configuring the key.

```powershell
node --env-file=.env.local scripts/check-live-ai.js
```

See [test results](./TEST-RESULTS.md), [progress](./PROGRESS.md) and [architecture](./ARCHITECTURE.md).

## Prepare a future private deployment

The project is designed for a private deployment on Vercel using hosted Supabase. The local workspace stores personal information. Before deploying it, use a private test project to verify access controls, restore and Storage.

1. Apply the checked-in SQL migration to a new Supabase project. Keep the `organiser` schema outside the Data API. Enable the private `organiser-originals` bucket.
2. Provision a dedicated database login granted the `organiser_app` role. Supply the hosted transaction-pooler connection URL for that login in `DATABASE_URL`. For Supabase’s private certificate authority, base64-encode its PEM certificate into `DATABASE_SSL_CA_BASE64` and leave TLS query parameters out of the URL. Keep database credentials and the Supabase Storage secret in the Vercel server environment. [Connect to Supabase Postgres](https://supabase.com/docs/guides/database/connecting-to-postgres)
3. Set `ORGANISER_DB=supabase`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY` and the OpenRouter variables. Set `APP_ORIGIN` to your exact HTTPS hostname and `APP_ACCESS_PASSWORD` to a unique password of at least 20 characters. The application accepts HTTP Basic access with username `organiser` for that configured host. Add platform-level deployment protection where available.
4. Verify unauthenticated page and API requests, cross-origin POSTs, file access, AI limits and database roles on the private deployment. Confirm the platform request and response limits before enabling large uploads or backups. The local upload limit is 8 MiB and Vercel Functions have a lower payload limit. Keep large-file support local until private direct uploads are implemented. [Vercel Function limits](https://vercel.com/docs/functions/limitations)
