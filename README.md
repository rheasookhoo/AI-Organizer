# AI Organiser

**Development time** — About three hours of active work spread over a few days during the festive period.

[Open the live app](https://ai-organizer-rheasookhoo.vercel.app) · [View the source on GitHub](https://github.com/rheasookhoo/AI-Organizer)

Paste a note, upload a document or record a voice memo. AI Organiser summarises it and suggests action items with owners and deadlines when the source provides them. Review the suggestions, then track the work across all your notes.

The live workspace is public and editable by anyone. Use fictional or non-sensitive information.

## How to run it locally

Install Git and Node.js 22.13 or newer with npm.

```sh
git clone https://github.com/rheasookhoo/AI-Organizer.git
cd AI-Organizer
npm ci
```

Run `npm run dev` and open [http://127.0.0.1:3000](http://127.0.0.1:3000). The first visit creates a local PostgreSQL database with PGlite. To start empty, set `ORGANISER_SEED=0` in `.env.local` before that first visit.

For AI summaries, action extraction, transcription and full chat, create `.env.local` in the project root and add your own OpenRouter key. Restart the server after editing the file.

```dotenv
OPENROUTER_API_KEY=your_openrouter_key_here
OPENROUTER_MODEL=mistralai/mistral-5-nano
OPENROUTER_FALLBACK_MODEL=google/gemma-4-31b-it
```

You can still save notes, manage tasks and use the calendar without a key.

To run the production build locally, stop the development server, run `npm run build`, then `npm start`.

Run `npm test` for the application tests and `npm run test:browser` for the browser workflows. If you need Chromium, install it with `npx playwright install chromium`.

## Design decisions

- **Review before saving.** A casual promise can sound like a firm deadline. I made each suggestion editable and linked it to the original wording so you can check it quickly.
- **One list of actions.** The calendar, reminders and weekly recap use the same tasks. Marking an action complete updates all three views.
- **Simple setup.** PGlite and Supabase use the same PostgreSQL migrations. That lets me run the app locally without a separate database server.

## Deployment

Vercel deploys the `main` branch from GitHub. The live app uses Supabase for its records and a private storage bucket for uploaded files. A dedicated database login limits the app’s permissions. The server reads its connection settings and OpenRouter key from Vercel’s environment variables.

## How I used AI to build it

I used Codex to draft the Next.js interface, implement note processing and write tests. I reviewed the results on desktop and mobile. When the navigation covered controls on smaller screens, I used that feedback to give the navigation its own space and retested the forms.

## Where AI got it wrong

The first chat implementation searched only note text. It could miss a deadline I had edited directly on a task. I changed the chat to use current task and project records alongside notes, planning data and reminders. I also added checks for source references and tests for questions outside the workspace.

## What I would improve with more time

I would add private workspaces for personal notes, text recognition for scanned documents and calendar reminders that users can schedule for a specific time.
