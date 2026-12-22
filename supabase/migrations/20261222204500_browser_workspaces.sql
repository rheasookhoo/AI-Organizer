set search_path = organiser, pg_catalog;

create function organiser.workspace_key() returns text
language sql stable
as $$ select coalesce(current_setting('organiser.workspace_key', true), '') $$;

-- Existing rows stay in the original workspace. New rows default to the request's workspace.
do $$
declare item record;
begin
  for item in select tablename from pg_tables where schemaname = 'organiser' loop
    execute format('alter table organiser.%I add column workspace_key text not null default organiser.workspace_key()', item.tablename);
    execute format('create index on organiser.%I (workspace_key)', item.tablename);
    execute format('alter policy organiser_private on organiser.%I using (workspace_key = organiser.workspace_key()) with check (workspace_key = organiser.workspace_key())', item.tablename);
  end loop;
end $$;

alter table settings drop constraint settings_pkey, add primary key (workspace_key,id);
drop index project_name_unique;
create unique index project_name_unique on projects(workspace_key,lower(name));
alter table daily_plans drop constraint daily_plans_day_key, add unique (workspace_key,day);
alter table reports drop constraint reports_period_period_start_key, add unique (workspace_key,period,period_start);
alter table notifications drop constraint notifications_dedupe_key, add unique (workspace_key,dedupe);

-- Keep foreign keys' deletion behavior while requiring both records to belong to the same workspace.
do $$
declare item record;
begin
  for item in
    select distinct confrelid::regclass as parent from pg_constraint
    where contype = 'f' and connamespace = 'organiser'::regnamespace
  loop
    execute format('alter table %s add unique (workspace_key,id)', item.parent);
  end loop;
  for item in
    select c.conname, c.conrelid::regclass as child, c.confrelid::regclass as parent,
      a.attname as column_name, c.confdeltype
    from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.contype = 'f' and c.connamespace = 'organiser'::regnamespace
  loop
    execute format('alter table %s drop constraint %I, add constraint %I foreign key (workspace_key,%I) references %s(workspace_key,id)%s',
      item.child, item.conname, item.conname, item.column_name, item.parent,
      case item.confdeltype when 'c' then ' on delete cascade'
        when 'n' then format(' on delete set null (%I)', item.column_name) else '' end);
  end loop;
end $$;

create table anonymous_ai_usage (
  scope text primary key,
  day date not null,
  requests integer not null check (requests > 0)
);
revoke all on anonymous_ai_usage from public;
grant select, insert, update on anonymous_ai_usage to organiser_app;
alter table anonymous_ai_usage enable row level security;
create policy anonymous_usage on anonymous_ai_usage to organiser_app
  using (scope = 'all' or scope = organiser.workspace_key())
  with check (scope = 'all' or scope = organiser.workspace_key());

reset search_path;
