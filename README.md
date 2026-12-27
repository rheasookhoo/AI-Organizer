# AI Organiser

**[Open the live application](https://ai-organizer-rheasookhoo.vercel.app)** · [Run locally](#installation-and-local-setup) · [Try the sample notes](#testing-and-sample-notes)

AI Organiser turns a messy note into a short summary and a list of actions you can check before saving. It brings tasks from different notes into one place, so you can see who is responsible, what is due and what to tackle first. Each action created from a note links back to its source.

**The live workspace is public and shared.** Anyone with the link can read and edit the same notes, tasks, attachments and chats. Use fictional material for assessment. For personal work, run a local copy.

![The meeting review shows an editable summary and two selected actions. Naledi will review the accessibility checklist by 23 December 2026 and Rowan will send the final homepage copy by 24 December.](docs/screenshots/review.png)

## Contents

- [Original project brief](#original-project-brief) · [Core requirements](#core-requirements) · [Additional features](#additional-features)
- [Using the app](#using-the-app) · [Design and accessibility](#design-and-accessibility) · [Application preview](#application-preview)
- [Technology stack](#technology-stack) · [Architecture](#architecture) · [Repository structure](#repository-structure)
- [AI-assisted development](#ai-assisted-development) · [AI context challenge](#ai-context-challenge) · [Development time](#development-time)
- [Installation and local setup](#installation-and-local-setup) · [Testing and sample notes](#testing-and-sample-notes)
- [Security and data handling](#security-and-data-handling) · [Future improvements](#future-improvements)

## Original project brief

The assessment asked for a working AI organiser for study, work or side projects. It had to accept informal notes, meeting notes or voice-note transcripts, summarise them, extract actions and identify owners and deadlines where stated. It also had to consolidate work across notes and make outstanding, completed and important tasks easy to find.

The brief called for creativity beyond that minimum, at least three distinct sample note sets, secure API key handling and clear documentation.

## Core requirements

| Requirement | How Organiser meets it |
| --- | --- |
| Capture messy text | Paste a meeting record, transcript or unstructured list in **Notes**. The title is optional. |
| Summarise and extract actions | **Analyse note** requests a two-to-four-sentence summary and concrete actions. Each suggestion includes an excerpt for checking. |
| Identify owners and dates | The **Assignee** field represents the person or team doing the work. The server checks the name and deadline wording against the excerpt. Unsupported fields stay blank for review. |
| Consolidate work | **Action items** combines approved tasks from all notes with manually created tasks. A task can link to multiple notes. |
| Track progress and importance | **Open**, **Due soon**, **Done** and **All** filter work. **Due soon** includes overdue actions and deadlines up to seven days ahead. Priority badges show what matters most. |
| Deliver a working, tested app | The live workspace opens without sign-in. See the [six sample sets and test results](#testing-and-sample-notes) and [server-side configuration](#security-and-data-handling). |

## Using the app

1. Open **Notes** and paste the [Cedar Studio meeting](samples/01-meeting.md). Choose **Save note** to keep the text or **Analyse note** to process it. Analysis saves the note first.
2. Read the summary. Open **Edit details and view source** to check the excerpt, correct the assignee or date, and edit the priority, category or project. Clear any suggestions you want to exclude.
3. Choose **Save summary and action items**. You can also save just the summary. In **Action items**, select a title to edit the task, use the circle to mark it done, or follow **Source** back to the note.
4. Open **Daily planner** and select a date. The day view shows actions due on that date, including completed ones. **Add action** fills in the chosen date.
5. In **Ask your workspace**, try “What should I work on today?” or “What did we decide in the last meeting?” Follow the source links and reopen conversations from **Recent chats**.

## Additional features

| Feature | What it adds |
| --- | --- |
| Documents and recordings | Choose or drag in a document, upload audio, or record with the microphone. Preview audio, extract text or transcribe, then correct the result before saving. The saved note links to the original file. |
| Note management | Search saved notes by title, working text, summary, filename or tags. The list shows previews and analysis states. Unanalysed notes can be edited. Deleting a note leaves its actions in the list. |
| Review and duplicate handling | Edit the summary, approve individual actions or keep only the summary. Possible matches start unchecked. Select one to link the note to existing work or save a separate action. This helps avoid duplicate tasks after repeated meetings. |
| Manual actions and organisation | Create, edit, delete, complete or reopen tasks. Assign an existing project or a category such as Work, Personal, University or Side Projects. Group by project or category, or switch to a single list. |
| Search and priority | Search tasks by title, assignee, details, category, project or source note. Automatic priority uses deadlines, impact, dependencies, urgency and time outstanding. Choose Low, Medium, High or Urgent to override it. |
| Calendar and daily plan | Month, Week and Day show task titles on their due dates as all-day deadlines. Jump to today, move between periods, open a task or select a day. The monthly overview also lists overdue work, today’s tasks and up to five suggested next actions. |
| Weekly recap | See Monday-to-Sunday completions, outstanding work, overdue items and deadlines for the seven days starting today. Select a total to reach its list or open an individual task. |
| Reminders | In-app reminders flag overdue work, deadlines within three days and tasks open for at least a week. Dismissals persist. A new deadline stage or another week outstanding can bring a reminder back. |
| Contextual chat | Ask about saved notes, decisions recorded in text, assignments, projects, deadlines and progress. Recent messages help with follow-ups. Source links let you check an answer. Common planning questions use live records directly. |
| Persistence and recovery | Notes, reviews, tasks, links, conversations and reminder dismissals survive refreshes. The backup API exports records as JSON. Local and private deployments support confirmed restores. Binary files require a separate backup. |
| Feedback and recovery | Loading indicators, disabled controls, confirmation prompts, error messages and retry options make the current state visible. A failed analysis leaves the saved note available to retry. |

**Capture limits.** Files must be non-empty and at most 4 MB. Documents support text-based PDF, DOCX, XLSX, CSV, Markdown and UTF-8 plain text. Audio supports MP3, WAV, M4A, WebM, OGG, FLAC and AAC. Recording stops at five minutes or near the upload limit. The editor and AI analysis use up to 32,000 characters. Long previews flag truncation.

## Design and accessibility

The interface deliberately borrows from modern iOS to make frequent actions familiar on a phone. Organiser is a responsive web application. Its dark monochrome palette, frosted panels, restrained borders and consistent spacing keep the focus on the note or task.

- **Navigation.** Desktop uses a side rail and a two-pane note editor. Phones get a bottom dock for Notes, Actions, Ask and Planner. **More** opens a sheet for the recap and reminders. The dock has its own space below the scrolling content.
- **Interaction.** Segmented controls switch input methods and calendar views. Forms open in dialogs or mobile sheets with separate scrolling content and save controls. The layout accounts for phone safe areas.
- **Readability.** Apple devices use the system font, with Inter as a fallback. The visible interface starts with the working panels. Screen-reader headings identify each page.
- **Keyboard and display preferences.** Labelled fields, visible focus, a skip link, arrow-key navigation in the month grid and support for reduced motion, reduced transparency and forced colours help users navigate the workspace.

## Technology stack

| Layer | Technology and purpose |
| --- | --- |
| Browser | React 19.3.1 and Next.js 16.5.3 App Router. The client workspace handles navigation, editing, recording and responsive views. |
| Server | JavaScript on Node.js, Next.js route handlers and Zod 4.6.7. The same-origin API keeps credentials on the server and checks requests and model output. |
| Styling | Tailwind CSS 4.3.5, custom CSS, calendar CSS Modules, Radix Dialog and Slot, Lucide icons and Inter Variable. Shared styles and primitives keep controls consistent. |
| Database | PostgreSQL through PGlite locally and Supabase with `pg` in production. Both use the same SQL migrations. PGlite lets a developer start without Docker. |
| Files and dates | Supabase Storage or local disk stores originals. PDF Parse, Mammoth, read-excel-file and Papa Parse extract text. Yauzl inspects Office archives. Luxon handles calendar dates and time zones. |
| AI | OpenRouter serves the configured text model and fallback. A separate audio model transcribes speech. The [live sample check](#testing-and-sample-notes) used Mistral 5 Nano. |
| Hosting and tests | Vercel deploys the GitHub `main` branch. Node’s test runner exercises the data and business rules. Playwright checks the built app in a browser. |

Exact dependencies are in [package.json](package.json) and [package-lock.json](package-lock.json).

## Architecture

```mermaid
flowchart TD
    Browser["React workspace"] --> API["Next.js API and validation"]
    API --> Capture["Document extraction or audio transcription"]
    Capture --> Browser
    Capture -->|Audio| AI["OpenRouter"]
    AI -->|Transcript| Capture
    API -->|Save note| DB[("PostgreSQL")]
    API -->|Original attachment| Files["Local files or Supabase Storage"]
    API -->|Analyse or ask| Context["Build context from saved records"]
    DB --> Context
    Context -->|Model request| AI
    AI --> Check["Validate output and source references"]
    Check -->|Draft review or chat reply| DB
    Context -->|Routine chat reply| DB
    API -->|Approve selected actions| DB
    DB -->|Workspace data| API
    API --> Browser
```

1. **Capture.** [The client](components/client.js) calls [the API route](app/api/%5Baction%5D/route.js) with JSON or multipart data. Extraction and transcription return editable text. Saving preserves the original text separately from the working copy and stores any binary attachment by reference.
2. **Analyse.** [The analysis workflow](lib/server/workflows.js) sends the note title, working text, capture day and time zone through [the OpenRouter client](lib/server/ai.js). The prompt asks for exact evidence and leaves uncertain deadlines empty. Zod checks the response. The server rejects unsupported excerpts and repeated titles within the same result.
3. **Review.** `persistReview` stores pending suggestions and checks title similarity against existing work. `applyReview` saves selected actions, the approved summary and source links in one transaction. Stale edits trigger a conflict so the user can review current values.
4. **Retrieve.** [The store](lib/server/store.js) assembles notes, tasks, projects and reminders. PostgreSQL full-text and keyword matching power note search. The browser uses the returned records for task filters, the calendar and the weekly recap.
5. **Answer.** [Chat context](lib/server/notes-chat.js) combines relevant records, calculated summaries and recent turns. The server checks citations before saving the question and reply. The browser can display the returned turn immediately.

## AI-assisted development

AI assisted with architecture, implementation, interface design, debugging and testing. Working examples and user feedback guided the revisions recorded in the [commit history](https://github.com/rheasookhoo/AI-Organizer/commits/main/).

- **Scope.** The [simplification pass](https://github.com/rheasookhoo/AI-Organizer/commit/a839a1d) removed the original dashboard and focused the workspace on notes and actions. Later additions put planning and chat around those records.
- **Troubleshooting.** A [hosted PDF fix](https://github.com/rheasookhoo/AI-Organizer/commit/6d3debc) included the worker needed for extraction. A [recording test fix](https://github.com/rheasookhoo/AI-Organizer/commit/8d7612f) waited for audio data before continuing.
- **Interface review.** Phone checks exposed controls behind the dock. The [layout revision](https://github.com/rheasookhoo/AI-Organizer/commit/42b5785) reserved a separate row for navigation and separated the form body from its save controls. The [calendar revision](https://github.com/rheasookhoo/AI-Organizer/commit/553c780) added named tasks and three views after feedback on the first calendar.

## AI context challenge

### Problem

The first chat could miss a deadline visible in the planner when the task had been entered manually without a source note.

### Expected behaviour

A user should be able to ask what is due, who owns a task, how a project is progressing or what a meeting decided. The assistant should use current task records for status and deadlines, and cite notes for what was said.

### Root cause

In the [original chat implementation](https://github.com/rheasookhoo/AI-Organizer/blob/f199b15/lib/server/notes-chat.js), `chatContext` loaded recent messages, preferences and passages from `relevantNotes`. `respondToQuestion` returned early if there were no matching notes. The [original prompt](https://github.com/rheasookhoo/AI-Organizer/blob/f199b15/lib/server/ai.js) explicitly restricted answers to supplied note passages, and the citation format required a note ID. The application had left task and project data out of the request.

### Solution

The [workspace context change](https://github.com/rheasookhoo/AI-Organizer/commit/b9a8def) connected `chatContext` to `getOrganiser` and [`workspaceSources`](lib/server/chat-workspace.js). The server builds task and project facts, planner lists, weekly figures, reminders and note summaries. It also retrieves matching passages and notes linked to relevant tasks. For model-assisted answers, the server packs up to 23,000 bytes of source data and supplies workspace totals and up to six recent messages.

The [scope checks](https://github.com/rheasookhoo/AI-Organizer/commit/bfb6d92) introduced explicit outcomes for grounded answers, insufficient context and unrelated questions. `verifiedReferences` checks the returned source keys and exact note excerpts. A [later optimisation](https://github.com/rheasookhoo/AI-Organizer/commit/f064114) added direct answers for recognised planner, recap and reminder questions.

### Outcome

The [integration tests](tests/organiser.test.js) check that a question about the Orchid project receives task details, project progress, the planner, recap and reminders. Separate tests cover missing evidence, fabricated citations and unrelated questions. The browser suite checks saved conversations and source navigation.

### Lesson learned

A model can only use the evidence the application retrieves and supplies. Two useful checks are to ask about a task that has no source note and to ask an unrelated question that mentions a real project. Together they test whether the assistant can find relevant records and stay within scope.

## Development time

The project took approximately **three hours of active development**, spread across a few days during the festive period. The priority was a tool that could be used every day. The calendar, contextual chat, reminders and mobile interface grew out of that goal.

## Installation and local setup

### Prerequisites

Install Git, Node.js **22.13.0 or newer** with npm, and a modern browser. The fresh checkout was tested on Windows with Node.js 24.15.0, npm 11.12.1 and Microsoft Edge. An OpenRouter key is optional for local use.

### Start a local workspace

1. Clone the repository and install the locked dependencies.

   ```sh
   git clone https://github.com/rheasookhoo/AI-Organizer.git
   cd AI-Organizer
   npm ci
   ```

2. Copy [the environment template](.env.example) to `.env.local` if the file does not already exist.

   ```powershell
   if (!(Test-Path .env.local)) {
       Copy-Item .env.example .env.local
   }
   ```

   On macOS or Linux, use `cp -n .env.example .env.local`.

3. Keep `ORGANISER_DB=embedded` for the simplest setup. The first request applies the migrations and loads [fictional records](supabase/seed.sql). Set `ORGANISER_SEED=0` **before the first start** for an empty workspace. Local data lives in `.organiser/db` and attachments in `.organiser/files`. Set `APP_TIMEZONE` to your IANA time zone if needed. The default is `Africa/Johannesburg`.
4. Start the development server and open [http://127.0.0.1:3000](http://127.0.0.1:3000).

   ```sh
   npm run dev
   ```

### Enable AI

Edit the existing entries in `.env.local` and replace the placeholder with your own OpenRouter key. Restart the server after any change.

```dotenv
OPENROUTER_API_KEY=your_openrouter_key_here
OPENROUTER_MODEL=mistralai/mistral-5-nano
OPENROUTER_FALLBACK_MODEL=google/gemma-4-31b-it
OPENROUTER_AUDIO_MODEL=openai/whisper-1
```

The configured models can incur charges. The app tries the fallback after a recoverable provider error or invalid output. With no primary text model specified, it looks for a compatible zero-priced model in OpenRouter’s catalogue. With no key, you can still save notes, extract documents, manage tasks, use the planner and ask for workspace summaries or matching excerpts.

### Build and run the production version locally

Stop the development server with **Ctrl+C**, then run these commands from the project root. Open the same local URL.

```sh
npm run build
npm start
```

### Hosted database and deployment

The public deployment uses Supabase. For a separate hosted instance, apply both [SQL migrations](supabase/migrations) in order. Use a database login granted the `organiser_app` role and set `ORGANISER_DB=supabase` and `DATABASE_URL` to the PostgreSQL connection string. Configure `SUPABASE_URL` and `SUPABASE_SECRET_KEY` for the private `organiser-originals` bucket. Supply the OpenRouter settings on the server.

Set `APP_ORIGIN` to the exact HTTPS origin. For a private deployment, set `APP_REQUIRE_SIGN_IN=true` and `APP_ACCESS_PASSWORD` to a unique password of at least 20 characters. The HTTP Basic username is `organiser`. The [local Supabase configuration](supabase/config.jsonc) is available for developers using the Supabase CLI.

### Common setup problems

| Symptom | What to check |
| --- | --- |
| PowerShell blocks `npm.ps1` | Use `npm.cmd` in place of `npm`, for example `npm.cmd run dev`. |
| Port 3000 is busy | Stop the other server or run `npm run dev -- --port 3001` and open `http://127.0.0.1:3001`. |
| Analysis is unavailable | Check the key in `.env.local`, restart, and verify the model IDs and available credits. |
| The microphone cannot start | Allow browser microphone access on localhost or HTTPS, or upload a recording instead. |
| A PDF has no readable text | Upload a text-based copy or paste text extracted with OCR. |
| A hosted database connection fails | Check the connection URL, role grant and migrations. When using `DATABASE_SSL_CA_BASE64` for a PEM root certificate, remove TLS query parameters from `DATABASE_URL`. |

## Testing and sample notes

Run the following commands from the project root. The browser suite builds the app and starts a separate seeded database on port 3106. It uses Edge on Windows when available. Otherwise install Chromium with `npx playwright install chromium`.

```sh
npm test
npm run test:browser
```

The optional [live AI check](scripts/check-live-ai.js) sends only the first three fictional samples to OpenRouter and uses a separate in-memory database. It requires a configured key and may incur charges.

```sh
node --env-file=.env.local scripts/check-live-ai.js
```

### Verified results

Checks run on **27 December 2026** against application revision `49eea37`.

| Check | Observed result |
| --- | --- |
| Fresh clone, `npm ci`, development server, build and production start | Passed. The local workspace loaded with three seeded notes and nine tasks. A new meeting note persisted across restarts. |
| [Node tests](tests/organiser.test.js) | **24 passed, 0 failed.** Covered review, consolidation, source validation, chat scope, planning, reminders, storage and provider failure handling. |
| [Playwright tests](tests/browser/workspace.spec.js) | **10 passed, 0 failed.** Covered capture, approvals, task completion, mobile navigation, calendar views, chat, recap, reminders, origin checks and attachments. |
| Live OpenRouter text analysis | **3 of 3 samples passed** with `mistralai/mistral-5-nano`. Each returned a non-empty summary and two proposals. The script approved one action per sample and verified its saved link. |
| [Production workspace](https://ai-organizer-rheasookhoo.vercel.app) | The page and workspace API returned HTTP 200. The API reported Supabase, shared access and AI enabled. |

### Sample sets

The expected behaviour is listed separately from the observed checks. The [sample files](samples/) are fictional and can be pasted into Notes. The Node suite uses prepared model responses to exercise the review and storage logic reproducibly.

| Sample | Expected behaviour | Verified result |
| --- | --- | --- |
| [01 · Website meeting](samples/01-meeting.md) | Summarise the launch condition and identify the two named assignments. | Live check confirmed Naledi’s 23 December 2026 deadline. The [review screenshot](docs/screenshots/review.png) also shows Rowan’s 24 December deadline. The fixture test preserved the approved summary and source excerpt. |
| [02 · Personal brain dump](samples/02-brain-dump.txt) | Identify the budget update among ideas, a question and reference material. | The live check found the budget tracker action. The fixture test checked separation of ideas and actions. |
| [03 · Missing details](samples/03-missing-details.txt) | Leave owners and dates empty when nobody agreed them. | Both live proposals had no owner or deadline. The fixture test checked that a suggested owner stayed distinct from an explicit assignment. |
| [04 · Repeated feedback](samples/04-duplicate.txt) | Link the repeated work to the existing action. | The fixture test merged the task, preserved its priority and retained the source link. |
| [05 · Conflicting decisions](samples/05-conflict.txt) | Preserve the previous decision until a revision is confirmed. | The backend fixture tested decision revision. The current review screen presents task suggestions. |
| [06 · Dependent tasks](samples/06-dependencies.txt) | Save the prerequisite before the dependent task. | The backend fixture checked approval order and stored dependencies. The current form supports manual task editing. |

The recording test used a generated audio stream and a simulated transcription response. Live speech-to-text and live fallback routing remain unverified in this run. Model output can vary between runs.

## Security and data handling

- **Secrets.** The [Git ignore rules](.gitignore) exclude local environment files and data. The server reads the OpenRouter key, database URL and Storage secret. The browser receives an AI availability flag. Only the placeholder template belongs in Git.
- **Shared access.** Production uses a single shared workspace by default. There are no individual accounts on the public site. An assignee is a task field, independent of access permissions. Local access is restricted to loopback, and a private hosted deployment can require HTTP Basic credentials.
- **Storage.** The database uses a restricted role, workspace-scoped row policies and relational constraints. Local originals are outside the public web directory. Hosted originals use a private bucket, but the app serves downloads to visitors who can access the corresponding note.
- **Provider communication.** Transcription sends audio to OpenRouter. Analysis sends the working text, title and date context. Model-assisted chat sends the question, recent turns and selected workspace facts or excerpts. Routine shortcuts run locally on the server. Treat all shared content as public.
- **Request checks.** [Access checks](lib/server/access.js) validate the host and reject cross-origin writes. The API validates payloads and limits uploads. The prompts treat stored content as data. Approval is required to turn suggestions into actions.
- **Backups.** `GET /api/backup` exports workspace records, including text and conversations, without binary files. Local and private instances support `POST /api/restore` with a confirmed backup. Restore replaces workspace records. The public deployment disables restore and AI verification endpoints.

## Repository structure

```text
AI-Organizer/
├── app/                    Next.js pages, layout and global styles
│   └── api/[action]/       Server routes for records, uploads, review and chat
├── components/             Workspace navigation, editor, task forms, calendar and chat
├── lib/                    Date, priority, planner, reminder and validation rules
│   └── server/             Database, storage, AI, retrieval and approval logic
├── supabase/               SQL migrations, local configuration and seed data
├── samples/                Six fictional note sets
├── scripts/                Isolated browser server and live AI checks
├── tests/                  Node tests, Playwright workflows and file fixtures
├── docs/screenshots/       Desktop and mobile captures from a local workspace
├── .env.example            Configuration placeholders
├── package.json            Commands, dependencies and Node version
└── README.md               Current setup, functionality and assessment evidence
```

[Architecture notes](ARCHITECTURE.md), [progress notes](PROGRESS.md) and [earlier test results](TEST-RESULTS.md) document a previous iteration. Some backend functions and tables from that iteration remain in the repository. The current interface is defined by [the workspace](components/workspace.js) and [the active routes](app/api/%5Baction%5D/route.js).

## Future improvements

- **Separate personal workspaces.** Individual accounts and invitations would let people organise private work and share only chosen projects.
- **Scanned documents.** Optional OCR would make photographed notes and image-only PDFs searchable.
- **Timed scheduling.** Optional start times and calendar export would help turn deadlines into reserved work periods.
- **More precise retrieval.** Search by meaning alongside keywords could find related notes that use different wording. Additional citation tests would help measure accuracy.
- **Complete recovery.** An attachment archive alongside the JSON export would make it easier to restore original documents and recordings.

## Application preview

These screenshots use fictional records from an isolated local workspace. The [meeting review](docs/screenshots/review.png) at the top shows a live OpenRouter response.

<details>
<summary>Notes and action items</summary>

![The note editor offers text, file and voice input beside a searchable list of saved notes.](docs/screenshots/notes.png)

![Open actions grouped by project with filters, search, a grouping switch, priority badges and due dates.](docs/screenshots/actions.png)

</details>

<details>
<summary>Calendar and mobile planner</summary>

![The monthly calendar shows task titles on their due dates and controls for Month, Week and Day.](docs/screenshots/planner.png)

![The phone week view groups actions by day, marks completed work with a check and keeps the navigation dock below the list.](docs/screenshots/mobile-week.png)

</details>

<details>
<summary>Workspace chat, weekly recap and reminders</summary>

![A question about what to work on today returns overdue tasks, today’s deadlines and suggested next actions with a planner link.](docs/screenshots/chat.png)

![Weekly totals appear beside lists of completed, overdue and upcoming tasks.](docs/screenshots/recap.png)

![The reminders screen groups tasks by deadline with a dismiss control beside each reminder.](docs/screenshots/reminders.png)

</details>
