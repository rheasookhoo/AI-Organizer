create schema organiser;
revoke all on schema organiser from public;
create role organiser_app nologin;
grant organiser_app to current_user;
grant usage on schema organiser to organiser_app;
set search_path = organiser, pg_catalog;

create table settings (
  id uuid primary key check (id = '00000000-0000-4000-8000-000000000001'),
  preferences jsonb not null default '{}',
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp()
);
create table projects (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text not null default '',
  category text not null default '',
  colour text not null default '#5548df',
  status text not null default 'active' check (status in ('active','paused','completed','archived')),
  start_date date,
  target_date date,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp()
);
create unique index project_name_unique on projects (lower(name));
create table notes (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  kind text not null check (kind in ('note','brainstorm','quick','document','audio')),
  original text not null,
  content text not null,
  summary text not null default '',
  project_id uuid references projects on delete set null,
  tags text[] not null default '{}',
  pinned boolean not null default false,
  state text not null default 'captured' check (state in ('captured','review','processed')),
  attachment jsonb,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp()
);
create table recurrence (
  id uuid primary key default gen_random_uuid(),
  template jsonb not null,
  anchor date not null,
  next_on date not null,
  pattern jsonb not null,
  active boolean not null default true,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp()
);
create table tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text not null default '',
  project_id uuid references projects on delete set null,
  category text not null default '',
  owner text not null default '',
  priority text check (priority in ('low','medium','high','urgent')),
  impact integer not null default 50 check (impact between 0 and 100),
  urgency integer not null default 0 check (urgency between 0 and 100),
  status text not null default 'todo' check (status in ('todo','in_progress','waiting','blocked','completed','archived')),
  due_date date,
  estimate integer not null default 30 check (estimate between 1 and 1440),
  actual integer not null default 0 check (actual between 0 and 1000000),
  tags text[] not null default '{}',
  subtasks jsonb not null default '[]',
  checklist jsonb not null default '[]',
  recurrence_id uuid references recurrence on delete set null,
  occurrence_on date,
  completed_at timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  unique (recurrence_id, occurrence_on)
);
create table task_dependencies (
  task_id uuid references tasks on delete cascade,
  prerequisite_id uuid references tasks on delete cascade,
  primary key (task_id, prerequisite_id),
  check (task_id <> prerequisite_id)
);
create table note_task_links (
  task_id uuid references tasks on delete cascade,
  note_id uuid references notes on delete cascade,
  excerpt text not null default '',
  primary key (task_id, note_id)
);
create table decisions (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text not null default '',
  decision_on date,
  project_id uuid references projects on delete set null,
  people text[] not null default '{}',
  note_id uuid references notes on delete set null,
  excerpt text not null default '',
  task_id uuid references tasks on delete set null,
  supersedes_id uuid references decisions on delete set null,
  status text not null default 'confirmed' check (status in ('proposed','confirmed','superseded','rejected')),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp()
);
create table ai_processing_runs (
  id uuid primary key default gen_random_uuid(),
  note_id uuid not null references notes on delete cascade,
  model text not null,
  summary text not null,
  result jsonb not null,
  state text not null default 'pending' check (state in ('pending','closed')),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp()
);
create unique index one_pending_per_note on ai_processing_runs(note_id) where state = 'pending';
create table ai_suggestions (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references ai_processing_runs on delete cascade,
  kind text not null check (kind in ('task','decision')),
  proposal jsonb not null,
  state text not null default 'pending' check (state in ('pending','approved','rejected')),
  record_id uuid,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp()
);
create table daily_plans (
  id uuid primary key default gen_random_uuid(),
  day date not null unique,
  state text not null default 'pending' check (state in ('pending','approved','dismissed')),
  proposal jsonb not null,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp()
);
create table calendar_events (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  start_at timestamptz not null,
  end_at timestamptz not null,
  kind text not null check (kind in ('personal','work','focus','break','buffer')),
  task_id uuid references tasks on delete set null,
  plan_id uuid references daily_plans on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  check (start_at < end_at)
);
create table focus_sessions (
  id uuid primary key default gen_random_uuid(),
  task_id uuid references tasks on delete set null,
  started_at timestamptz not null,
  ended_at timestamptz not null,
  seconds integer not null check (seconds between 1 and 86400),
  mode text not null check (mode in ('pomodoro','custom','stopwatch','break')),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  check (started_at <= ended_at)
);
create table ai_conversations (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp()
);
create table ai_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references ai_conversations on delete cascade,
  role text not null check (role in ('user','assistant')),
  body text not null,
  references_json jsonb not null default '[]',
  action jsonb,
  action_state text check (action_state in ('pending','approved','rejected')),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp()
);
create table reports (
  id uuid primary key default gen_random_uuid(),
  period text not null check (period in ('daily','weekly')),
  period_start date not null,
  metrics jsonb not null,
  observation text not null default '',
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  unique(period, period_start)
);
create table notifications (
  id uuid primary key default gen_random_uuid(),
  dedupe text not null unique,
  title text not null,
  body text not null,
  destination text not null,
  read_at timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp()
);
create table activity_logs (
  id uuid primary key default gen_random_uuid(),
  record_type text not null,
  record_id uuid not null,
  action text not null,
  before_value jsonb,
  after_value jsonb,
  initiator text not null check (initiator in ('manual','ai','system')),
  undone_at timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp()
);

create index tasks_due_status on tasks(due_date, status);
create index tasks_project on tasks(project_id);
create index notes_project on notes(project_id);
create index decisions_project on decisions(project_id);
create index links_note on note_task_links(note_id);
create index dependencies_prerequisite on task_dependencies(prerequisite_id);
create index suggestions_run on ai_suggestions(run_id);
create index ai_messages_thread on ai_messages(conversation_id,created_at);
create index events_start on calendar_events(start_at);
create index focus_started on focus_sessions(started_at);
create index activity_record on activity_logs(record_type,record_id,created_at desc);
create index notes_search on notes using gin (to_tsvector('english',title || ' ' || content || ' ' || summary));
create index tasks_search on tasks using gin (to_tsvector('english',title || ' ' || description || ' ' || owner));
create index decisions_search on decisions using gin (to_tsvector('english',title || ' ' || description));

do $$
declare item record;
begin
  for item in select tablename from pg_tables where schemaname = 'organiser' loop
    execute format('alter table organiser.%I enable row level security', item.tablename);
    execute format('grant select, insert, update, delete on organiser.%I to organiser_app', item.tablename);
    execute format('create policy organiser_private on organiser.%I to organiser_app using (true) with check (true)', item.tablename);
  end loop;
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit)
    values ('organiser-originals', 'organiser-originals', false, 8388608)
    on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;
  end if;
end $$;

reset search_path;
