# Development progress

| Phase | Implemented | Verification |
| --- | --- | --- |
| Functional foundation | JavaScript Next.js shell and dashboard, PostgreSQL migration and seed, private capture and task management | Production build and embedded database checks |
| Core assessment | OpenRouter client with configured failover, validated extraction, review, approval, editable drafts, task completion and source traceability | Six fictional samples passed with fixtures and the three live acceptance samples passed |
| Intelligent productivity | Duplicate reconciliation, priority scoring, dependencies, projects, daily planner, calendar and cited AI command centre | Integration checks for dependencies, approvals, contradictions, schedule conflicts and undo |
| Additional input | Pasted notes, brain dumps, quick capture, document previews, microphone recording and optional transcription | Document-format fixtures, simulated microphone denial and transcription request fixture |
| Advanced productivity | Recurrence, subtasks, decision revisions, persisted focus sessions, reports, notifications, global search and JSON backup | Database tests for recurrence, focus, search, report deduplication and restore |
| Quality assurance | Local access controls, private storage, production build, dependency audit, mobile and desktop browser workflows | Results are recorded in [TEST-RESULTS.md](./TEST-RESULTS.md) |

## Decisions

- Embedded PostgreSQL is the initial Windows default because Docker is unavailable on the development machine. Supabase mode shares the SQL schema and adds the private Storage bucket.
- The scheduled time of a task is stored separately from its deadline. The planner only creates calendar blocks after approval.
- Text models are selectable and empty configuration prefers a verified zero-priced option. An explicit primary model can use a configured fallback. Speech-to-text has separate model selection. Automatic OpenRouter briefing is opt-in.
- Recurrence creates future instances from a template and preserves occurrence-specific edits. The single-user app creates due instances and pending reports when the workspace opens.
- Browser focus timer state is local to the current browser profile. Finished sessions are persisted in the database.

## Outstanding checks and limits

- Live note processing was exercised with OpenRouter. A live transcription check requires a configured speech-to-text model.
- The Docker-backed Supabase stack could not start on this machine. Its PostgREST, Storage and production pooler integration require a local Supabase test run when Docker is present.
- The initial app has keyword and PostgreSQL full-text search. It has no semantic index, OCR, or offline browser notification service.
- OpenRouter prompt output quality varies by model. The review flow shows measurable proposals, highlights uncertainty, and allows individual approval.
- Backup restores database records and extracted content. Raw uploads and recordings require separate archival storage. Local parser and HTTP request limits are documented in the README.
- Before a private deployment, verify hosted access controls, platform payload limits, least-privilege credentials and shared rate limiting on an authorised test deployment.
