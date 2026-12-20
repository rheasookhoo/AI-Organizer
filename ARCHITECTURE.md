# Architecture

The application uses Next.js App Router, React, Tailwind and shadcn-compatible UI primitives. The browser sends actions to a same-origin API. The server validates requests and structured AI output with Zod, handles document extraction, owns database transactions and makes all OpenRouter and Supabase Storage requests.

```mermaid
flowchart LR
    Capture["Paste, record or upload"] --> API["Next.js API and request validation"]
    API --> Original["Original capture and optional private file"]
    API --> Extract["Extract text or transcribe audio"]
    Original --> DB[("PostgreSQL")]
    Extract --> Edit["User previews or edits text"]
    Edit --> Retrieve["Retrieve relevant records"]
    DB --> Retrieve
    Retrieve --> Provider["OpenRouter"]
    Provider --> Validate["Validate structure and source references"]
    Validate --> Draft["Save pending review"]
    Draft --> Review["User edits, confirms or rejects"]
    Review --> Approve["Apply selected changes in a transaction"]
    Approve --> DB
    Approve --> Audit["Activity history and source links"]
    Audit --> DB
```

## Persistence and approval

- The same migration runs against a local Supabase stack or embedded PostgreSQL. The migration creates a private `organiser` schema with UUID keys, foreign keys, indexes and row-level policies scoped to the restricted `organiser_app` role. The server takes that role within each transaction.
- Core relationships are relational. Tags, validated preferences, checklist entries and proposed operations use arrays or JSON where separate records would add overhead. Notes store the original capture separately from edited working text and approved summaries.
- AI proposals are saved as pending review records. The API permits only declared application actions. It applies approvals together with their links and logs and uses the existing record version to detect a stale reconciliation. A dependency cycle causes a rollback. PostgreSQL transactions serialise writes through an application lock in Supabase mode. The embedded connection serialises transactions.
- Decision conflicts create a revision linked to the historical decision. Undo compares current state to the approved change before restoring compatible values. Related records and newer edits can prevent undo. A reversal preserves the source audit trail.
- File originals use a private Supabase bucket or a local directory outside `public`. Storage and SQL are separate services. Failed metadata writes attempt to remove newly uploaded objects. Deletion and restore return a cleanup flag if an obsolete object could not be removed.

## AI context and planning

- Note analysis requests a summary, exact excerpts, actionable tasks, inferred owners, projects, priority factors, duplicate candidates, dependencies and decisions. Deterministic similarity supplements the model’s proposed matches. Deadline and owner attribution are visible in review.
- The command centre selects a limited set of tasks, projects, notes, decisions, recent conversation turns and saved planning preferences. PostgreSQL combines full-text matching with keyword and substring matching. The browser renders answers as text and exposes links only for references resolved to retrieved records.
- The planner combines weighted task scores with deadlines, focus preferences, breaks, commitments and capacity. OpenRouter can suggest an ordering. Application logic calculates time blocks and checks conflicts and prerequisites again during approval. Scheduled time is distinct from a task deadline.
- Reports and dashboard counts come from records. Optional AI interpretations read the metrics that the application calculates.

## Safety boundaries and capacity

- The app binds to loopback by default, checks the request host and rejects cross-origin mutations. Remote mode fails closed without an exact HTTPS origin and private access credentials. AI and database secrets are server-only.
- Documents and conversation history are data. The model has no SQL execution tool or code execution capability. User approval is mandatory for proposed changes.
- Files are capped at 8 MiB, with decompression and extraction limits for document formats. PDF extraction uses the first 100 pages of text and reports when it finds no usable text. Spreadsheet previews preserve row and column placement within bounded sheet, row and column counts. The note processing call accepts up to 32,000 characters of working text.
- The local AI rate limiter is per process and bounds expensive operations. Before a public-facing deployment, add shared rate limiting and monitor provider usage. Browser notifications require an open workspace.
- JSON backups cover application records and exclude binary originals. The restore is transactional for database rows. The 20 MiB local HTTP request limit applies to restores and platform limits can be lower.
