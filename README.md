# AI Organiser

**Development time** — About three hours of active work spread over a few days during the festive period.

[Open AI Organiser](https://ai-organizer-rheasookhoo.vercel.app)

Paste a note, upload a document or record a voice memo. AI Organiser summarises it and suggests action items with owners and deadlines when the source provides them. Review the suggestions, then track the work across all your notes.

The live workspace is public and editable by anyone. Use fictional or non-sensitive information.

## How to run it locally

Install Git and Node.js 22.13 or newer with npm.

```sh
git clone https://github.com/rheasookhoo/AI-Organizer.git
cd AI-Organizer
npm ci
```

Copy `.env.example` to `.env.local`. Keep `ORGANISER_DB=embedded` so the app can create its local database on first use. Set `ORGANISER_SEED=0` before first use if you want to start empty.

For AI summaries, action extraction, transcription and full chat, edit these entries in `.env.local` with your own OpenRouter key.

```dotenv
OPENROUTER_API_KEY=your_openrouter_key_here
OPENROUTER_MODEL=mistralai/mistral-5-nano
OPENROUTER_FALLBACK_MODEL=google/gemma-4-31b-it
```

You can still save notes, manage tasks and use the calendar without a key.

```sh
npm run dev
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000). To run the production build locally, stop the development server, run `npm run build`, then `npm start`.

Run `npm test` for the application tests and `npm run test:browser` for the browser workflows. If you need Chromium, install it with `npx playwright install chromium`.

## Design decisions

- **Review before saving.** A casual promise can sound like a firm deadline. I made each suggestion editable and linked it to the original wording so you can check it quickly.
- **One list of actions.** The calendar, reminders and weekly recap use the same tasks. Marking an action complete updates all three views.
- **Simple setup.** I chose PGlite locally and Supabase on Vercel so both environments use the same PostgreSQL schema. Local development needs no separate database server.

## How I used AI to build it

I used Codex to draft the Next.js interface, implement note processing and write tests. I reviewed the results on desktop and mobile. When the navigation covered controls on smaller screens, I used that feedback to give the navigation its own space and retested the forms.

## Where AI got it wrong

The first chat implementation searched only note text. It could miss a deadline I had edited directly on a task. I changed the chat to use current task and project records alongside notes, planning data and reminders. I also added checks for source references and tests for questions outside the workspace.

## What I would improve with more time

I would add private workspaces for personal notes, text recognition for scanned documents and calendar reminders that users can schedule for a specific time.
