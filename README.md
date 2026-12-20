# AI Organiser

A private workspace that turns messy notes into short summaries and trackable action items.

## Use the app

1. Open **Notes** and paste text, upload a document, or record or upload audio. Review the extracted text or transcript, then choose **Analyse note**.
2. Read the summary, check the suggestions against their source excerpts, and edit or deselect any action before saving. Owners and due dates are filled only when the note supplies them.
3. Open **Action items** to see open work sorted by priority, deadlines in the **Due soon** view, and completed work under **Done**. Each extracted action links back to its note. You can also add actions manually.

**Saved notes** searches the original text and summaries. The app keeps uploaded originals private and links them to their saved notes. File uploads are limited to 4 MB. Document uploads accept text-based PDFs, DOCX, XLSX, CSV, Markdown, and plain text. Audio uploads accept MP3, WAV, M4A, WebM, OGG, FLAC, and AAC. Recordings stop after five minutes or when approaching the upload limit.

The app sends audio to OpenRouter when you choose **Transcribe audio**, and note text and date context when you choose **Analyse note**. Document extraction, saved notes, and manual actions are available without a model key.

## Run locally

Use Node.js 22.13 or newer. From the project directory in PowerShell, run:

```powershell
npm.cmd ci
if (!(Test-Path -LiteralPath .env.local)) {
    Copy-Item -LiteralPath .env.example -Destination .env.local
}
npm.cmd run dev
```

Open [the local workspace](http://127.0.0.1:3000). Embedded PostgreSQL stores local data under `.organiser/db`. A fresh workspace includes fictional notes and actions. Set `ORGANISER_SEED=0` before the first start to begin with an empty workspace.

Set these values in the ignored `.env.local` file for live analysis:

```dotenv
OPENROUTER_API_KEY=
OPENROUTER_MODEL=mistralai/mistral-5-nano
OPENROUTER_FALLBACK_MODEL=google/gemma-4-31b-it
```

The selected models are metered. Without an explicit primary model, the app looks for a compatible zero-priced text model. Transcription uses `openai/whisper-1` by default. Set `OPENROUTER_AUDIO_MODEL` to override it.

## Private deployment

The Vercel project builds from the `main` branch. Production uses hosted Supabase. The embedded and hosted databases hold independent sets of records.

1. Apply the checked-in [Supabase migration](./supabase/migrations) and provision a database login granted the `organiser_app` role.
2. Set `ORGANISER_DB=supabase` and supply that login's transaction-pooler URL in `DATABASE_URL`. To use Supabase's private CA, set `DATABASE_SSL_CA_BASE64` to the base64-encoded PEM and omit TLS query parameters from `DATABASE_URL`. [Connect to Supabase Postgres](https://supabase.com/docs/guides/database/connecting-to-postgres)
3. Configure the OpenRouter credentials in the server environment. For private attachments, configure `SUPABASE_URL` and `SUPABASE_SECRET_KEY` and keep the `organiser-originals` storage bucket private.
4. Set `APP_ORIGIN` to the exact production HTTPS origin and set a unique `APP_ACCESS_PASSWORD` of at least 20 characters. The remote sign-in username is `organiser`.

The authenticated `/api/backup` endpoint exports records without binary attachments. `POST /api/restore` with `{ "confirmed": true, "backup": ... }` replaces workspace records with that backup.

## Tests

```powershell
npm.cmd test
npm.cmd run test:browser
node --env-file=.env.local scripts/check-live-ai.js
```

The browser suite uses a temporary seeded database and disables OpenRouter. The live AI check uses fictional notes in a separate in-memory database.
