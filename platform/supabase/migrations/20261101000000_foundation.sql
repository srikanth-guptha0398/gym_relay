-- Foundation: the restricted runtime role, the actor-context helper, and "no direct provider access".
-- Design source: docs/CLAUDE_TECHNICAL_HANDOFF.md section 4.3 and docs/decisions.md ADR-006.
-- Business tables arrive in later migrations. This one only sets the rules every table will follow.

-- 1. The API's own database login: not a superuser, not the owner of any table, cannot bypass row-level security.
--    It has no password here. `pnpm db:provision` (local) or the deployment runbook (hosted) sets one out of band, so no
--    credential ever lives in a migration.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'gymrelay_api') then
    create role gymrelay_api login nosuperuser nocreatedb nocreaterole noinherit nobypassrls connection limit 40;
  end if;
end
$$;

comment on role gymrelay_api is 'Restricted runtime role for the GymRelay API. Row-level security always applies to it.';

-- 2. A private schema for helpers that policies call.
create schema if not exists app;
revoke all on schema app from public;
grant usage on schema app to gymrelay_api;

-- The authenticated person for the current transaction, set by the API with set_config('app.actor_id', ..., true).
-- Returns null when nothing is set or the value is not a UUID, so every policy that compares against it fails closed.
create or replace function app.actor_id()
returns uuid
language sql
stable
parallel safe
as $$
  select case
    when nullif(current_setting('app.actor_id', true), '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then nullif(current_setting('app.actor_id', true), '')::uuid
  end
$$;

revoke all on function app.actor_id() from public;
grant execute on function app.actor_id() to gymrelay_api;

-- 3. No business access through the provider's generated endpoints. The API is the only way in. (The local stack also
--    runs with the Data API switched off; the hosted project must do the same, see docs/runbooks/supabase-hosted.md.)
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') and exists (select 1 from pg_roles where rolname = 'authenticated') then
    alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
    alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
    alter default privileges for role postgres in schema public revoke all on functions from anon, authenticated;
    revoke all on all tables in schema public from anon, authenticated;
    revoke all on all sequences in schema public from anon, authenticated;
    revoke all on all functions in schema public from anon, authenticated;
  end if;
end
$$;
