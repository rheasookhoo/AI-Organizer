# Test results

Environment used during development was Windows, Node.js 24 and Microsoft Edge. Tests used isolated embedded PostgreSQL databases and fictional content. The pinned Supabase CLI was available and Docker was unavailable.

## Automated integration checks

| Expected outcome | Observed result |
| --- | --- |
| Read the seeded records and compute a daily and weekly report without duplicate reporting periods | Passed |
| Structured meeting notes produce explicit assignments and deadlines that save only after approval | Passed with a validated provider fixture |
| A brain dump separates actions from ideas, questions and references | Passed with a validated provider fixture |
| Missing information leaves the deadline empty and the owner marked as suggested | Passed with a validated provider fixture |
| Repeated tasks merge with existing work and retain the source and manual priority | Passed with a validated provider fixture |
| Decision conflicts preserve the old decision until the revision is approved | Passed with a validated provider fixture |
| Dependencies between suggestions persist in prerequisite order and circular links fail | Passed |
| Recurrence generates unique instances and retains the monthly day-of-month anchor | Passed |
| The planner respects calendar conflicts, working hours, remaining capacity and prerequisite completion | Passed |
| Invalid AI JSON, incomplete fields and rate limits return controlled errors. A transient server error retries once | Passed with simulated HTTP responses |
| A configured fallback handles malformed output, rate limiting and unavailable primary models. Authentication failures stop the request | Passed with simulated HTTP responses |
| CSV, text, Word, Excel and PDF previews preserve readable text. A PDF without extractable text returns an explanation | Passed |
| Transcription validates the dedicated model catalogue, format and response | Passed with simulated HTTP responses |
| Focus time is idempotent. Search returns stored records. Undo rejects a second reversal. A valid backup restores data and invalid backup data rolls back | Passed |

The Node test runner reported **17 passed, 0 failed**. `npm run build` completed successfully and `npm audit` reported **0 vulnerabilities**.

## Browser checks

Playwright against the built application reported **5 passed, 0 failed**.

| Expected workflow | Observed result |
| --- | --- |
| Capture a note, create a linked task, complete it and find both records after refresh | Passed |
| Use mobile navigation and dark mode, preview a document and recover from microphone permission denial | Passed at a 390-pixel viewport with simulated permission denial |
| Reject cross-origin writes and requests from an untrusted host | Both requests returned HTTP 403 |
| Edit and approve one fictional AI suggestion while leaving the other pending | Passed. The saved task retained the edited deadline and original excerpt |
| Pause a focus timer, reload and save the session | Passed. The paused time was preserved |

## Live services

| Integration | Expected check | Observed result |
| --- | --- | --- |
| OpenRouter text | Process samples 1–3 with a live model, review the output and approve a task from each | All three passed with Mistral 5 Nano |
| OpenRouter fallback | Handle a primary rate limit by analysing a note with Gemma 4 31B and validating its response | Passed with a simulated primary rate limit and a live Gemma request. An earlier malformed response was rejected before it could save a review |
| OpenRouter audio | Transcribe a supported recording using the saved transcription model | Provider request validated with fixtures. A live key and transcription model are required for the live check |
| Supabase CLI | Start local Docker services and verify PostgreSQL and private Storage using Supabase mode | The CLI could not find Docker or Podman. The migration, transactions and constraints were exercised in embedded PostgreSQL |
| Hosted Supabase and Vercel | Verify hosted access and deployment behaviour | Supabase management authentication passed. Hosted database and deployment checks remain pending |
