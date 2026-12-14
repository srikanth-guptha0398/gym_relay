-- Identity and tenancy: gyms, staff, members, invitations, attendance, audit.
-- Design source: docs/CLAUDE_TECHNICAL_HANDOFF.md sections 4.3, 4.4, 5 and P1/P5; docs/decisions.md ADR-006, ADR-015, ADR-016.
--
-- Rules every table here follows:
--   * every tenant row carries gym_id; parent/child links use composite foreign keys so a child can never point at a
--     parent of another gym;
--   * row-level security is on, and the only role with access is gymrelay_api, whose rows are limited by the actor the API
--     sets for the transaction (app.actor_id());
--   * roles are checked here as well as in the API: an admin can never create or change an owner, a trainer sees only
--     assigned members, reception sees no coaching data (none is stored in these tables);
--   * a few steps that must run before anyone is signed in (accepting an invitation) are narrow security-definer functions.

create schema if not exists core;
revoke all on schema core from public;
grant usage on schema core to gymrelay_api;

create or replace function core.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end
$$;

create or replace function core.is_valid_timezone(tz text)
returns boolean
language plpgsql
stable
as $$
begin
  perform now() at time zone tz;
  return true;
exception when others then
  return false;
end
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------------------------

-- A person, independent of any gym. user_id is the id of the sign-in account (the auth provider's user id).
create table core.user_profile (
  user_id uuid primary key,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 80),
  created_at timestamptz not null default now()
);

create table core.gym (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 80),
  timezone text not null default 'Asia/Kolkata' check (core.is_valid_timezone(timezone)),
  status text not null default 'active' check (status in ('active', 'suspended')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger gym_touch before update on core.gym for each row execute function core.touch_updated_at();

create table core.gym_theme (
  gym_id uuid primary key references core.gym (id) on delete cascade,
  -- Contrast against the app's text colours is checked by the API before saving (same rule as the apps).
  primary_color text not null default '#4FD1C5' check (primary_color ~ '^#[0-9A-F]{6}$'),
  updated_at timestamptz not null default now(),
  updated_by uuid
);
create trigger gym_theme_touch before update on core.gym_theme for each row execute function core.touch_updated_at();

create table core.staff_membership (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references core.gym (id) on delete cascade,
  user_id uuid not null,
  role text not null check (role in ('owner', 'admin', 'trainer', 'reception')),
  status text not null default 'active' check (status in ('active', 'removed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (gym_id, user_id),
  unique (gym_id, id)
);
create index staff_membership_user_idx on core.staff_membership (user_id);
create trigger staff_membership_touch before update on core.staff_membership for each row execute function core.touch_updated_at();

create table core.member_membership (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references core.gym (id) on delete cascade,
  -- Null until the person accepts an invitation; walk-in members can stay without an account.
  user_id uuid,
  full_name text not null check (char_length(btrim(full_name)) between 1 and 80),
  email text check (email is null or (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 254)),
  phone text check (phone is null or char_length(phone) <= 30),
  member_number text check (member_number is null or char_length(member_number) between 1 and 20),
  status text not null default 'pending' check (status in ('pending', 'active', 'paused', 'expired', 'archived')),
  start_date date,
  end_date date,
  -- The rotating attendance QR (docs/specs/rotating-qr.md): a random public id, and a version that revokes old keys.
  qr_public_id uuid not null unique default gen_random_uuid(),
  qr_key_version integer not null default 1 check (qr_key_version >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date is null or start_date is null or end_date >= start_date),
  unique (gym_id, id)
);
create unique index member_membership_email_uq on core.member_membership (gym_id, email) where email is not null;
create unique index member_membership_number_uq on core.member_membership (gym_id, member_number) where member_number is not null;
create unique index member_membership_user_uq on core.member_membership (gym_id, user_id) where user_id is not null;
create index member_membership_user_idx on core.member_membership (user_id) where user_id is not null;
create index member_membership_status_idx on core.member_membership (gym_id, status);
create trigger member_membership_touch before update on core.member_membership for each row execute function core.touch_updated_at();

create table core.trainer_assignment (
  gym_id uuid not null,
  member_id uuid not null,
  staff_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (gym_id, member_id, staff_id),
  foreign key (gym_id, member_id) references core.member_membership (gym_id, id) on delete cascade,
  foreign key (gym_id, staff_id) references core.staff_membership (gym_id, id) on delete cascade
);

create table core.invitation (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references core.gym (id) on delete cascade,
  kind text not null check (kind in ('staff', 'member')),
  email text not null check (email = lower(email) and char_length(email) <= 254),
  staff_role text check (staff_role in ('owner', 'admin', 'trainer', 'reception')),
  member_id uuid,
  -- Only a hash of the emailed token is stored (sha-256), so a database leak cannot be used to accept invitations.
  token_hash bytea not null unique check (octet_length(token_hash) = 32),
  expires_at timestamptz not null,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'revoked', 'expired')),
  accepted_user_id uuid,
  accepted_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now(),
  last_sent_at timestamptz,
  send_count integer not null default 0,
  foreign key (gym_id, member_id) references core.member_membership (gym_id, id) on delete cascade,
  check (
    (kind = 'staff' and staff_role is not null and member_id is null)
    or (kind = 'member' and staff_role is null and member_id is not null)
  )
);
create unique index invitation_pending_uq on core.invitation (gym_id, kind, email) where status = 'pending';
create index invitation_gym_idx on core.invitation (gym_id, status);

-- One credited visit per member per gym-local day. A visit can be voided with a reason, never deleted.
create table core.attendance (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null,
  member_id uuid not null,
  attendance_date date not null,
  checked_in_at timestamptz not null default now(),
  checked_in_by uuid not null,
  source text not null check (source in ('qr', 'manual')),
  voided_at timestamptz,
  voided_by uuid,
  void_reason text check (void_reason is null or char_length(void_reason) between 1 and 200),
  foreign key (gym_id, member_id) references core.member_membership (gym_id, id) on delete cascade,
  check ((voided_at is null) = (voided_by is null) and (voided_at is null) = (void_reason is null))
);
create unique index attendance_one_per_day_uq on core.attendance (gym_id, member_id, attendance_date) where voided_at is null;
create index attendance_gym_date_idx on core.attendance (gym_id, attendance_date desc);

-- Every scan attempt, including rejected ones (reason only; no payloads, no keys). Kept for a bounded time.
create table core.scan_event (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references core.gym (id) on delete cascade,
  -- Supplied by the scanning device, so a retry after a timeout is recognised and not counted twice.
  event_id uuid not null,
  scanner_user_id uuid not null,
  member_id uuid,
  result text not null check (result in ('credited', 'already_credited', 'rejected')),
  reason text check (reason is null or char_length(reason) <= 60),
  code_window bigint,
  created_at timestamptz not null default now(),
  unique (gym_id, event_id)
);
create index scan_event_gym_time_idx on core.scan_event (gym_id, created_at desc);

-- Append-only: the API role may insert and read (if allowed) but never update or delete.
create table core.audit_event (
  id bigint generated always as identity primary key,
  gym_id uuid,
  actor_user_id uuid not null,
  action text not null check (char_length(action) between 1 and 80),
  target_type text check (target_type is null or char_length(target_type) <= 40),
  target_id text check (target_id is null or char_length(target_id) <= 80),
  -- Identifiers and codes only. Never names, emails, measurements or health notes.
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index audit_event_gym_time_idx on core.audit_event (gym_id, created_at desc);

-- ---------------------------------------------------------------------------------------------------------------
-- Helpers used by the policies. security definer so they can read the membership tables without recursing into the
-- policies that call them; each answers only about the current actor.
-- ---------------------------------------------------------------------------------------------------------------

create or replace function core.actor_staff_role(p_gym uuid)
returns text
language sql
stable
security definer
set search_path = core, pg_temp
as $$
  select sm.role
  from core.staff_membership sm
  where sm.gym_id = p_gym and sm.user_id = app.actor_id() and sm.status = 'active'
  limit 1
$$;

create or replace function core.actor_is_staff(p_gym uuid)
returns boolean
language sql
stable
security definer
set search_path = core, pg_temp
as $$
  select core.actor_staff_role(p_gym) is not null
$$;

create or replace function core.actor_is_member(p_gym uuid)
returns boolean
language sql
stable
security definer
set search_path = core, pg_temp
as $$
  select exists (
    select 1 from core.member_membership m
    where m.gym_id = p_gym and m.user_id = app.actor_id() and m.status <> 'archived'
  )
$$;

create or replace function core.actor_is_assigned_trainer(p_gym uuid, p_member uuid)
returns boolean
language sql
stable
security definer
set search_path = core, pg_temp
as $$
  select exists (
    select 1
    from core.trainer_assignment ta
    join core.staff_membership sm on sm.gym_id = ta.gym_id and sm.id = ta.staff_id
    where ta.gym_id = p_gym and ta.member_id = p_member
      and sm.user_id = app.actor_id() and sm.status = 'active' and sm.role = 'trainer'
  )
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- Privileges and row-level security
-- ---------------------------------------------------------------------------------------------------------------

grant select, insert on core.user_profile to gymrelay_api;
grant update (display_name) on core.user_profile to gymrelay_api;
grant select, update (name, timezone, status) on core.gym to gymrelay_api;
grant select, insert, update (primary_color, updated_by) on core.gym_theme to gymrelay_api;
grant select, insert, update (role, status) on core.staff_membership to gymrelay_api;
grant select, insert, update (user_id, full_name, email, phone, member_number, status, start_date, end_date, qr_key_version) on core.member_membership to gymrelay_api;
grant select, insert, delete on core.trainer_assignment to gymrelay_api;
grant select, insert, update (status, expires_at, token_hash, last_sent_at, send_count) on core.invitation to gymrelay_api;
grant select, insert, update (voided_at, voided_by, void_reason) on core.attendance to gymrelay_api;
grant select, insert on core.scan_event to gymrelay_api;
grant select, insert on core.audit_event to gymrelay_api;

alter table core.user_profile enable row level security;
alter table core.gym enable row level security;
alter table core.gym_theme enable row level security;
alter table core.staff_membership enable row level security;
alter table core.member_membership enable row level security;
alter table core.trainer_assignment enable row level security;
alter table core.invitation enable row level security;
alter table core.attendance enable row level security;
alter table core.scan_event enable row level security;
alter table core.audit_event enable row level security;

-- user_profile: your own, plus the profiles of staff in gyms where you are staff (to show names).
create policy profile_read on core.user_profile for select to gymrelay_api
  using (
    user_id = app.actor_id()
    or exists (select 1 from core.staff_membership sm where sm.user_id = user_profile.user_id and core.actor_is_staff(sm.gym_id))
  );
create policy profile_insert on core.user_profile for insert to gymrelay_api with check (user_id = app.actor_id());
create policy profile_update on core.user_profile for update to gymrelay_api using (user_id = app.actor_id()) with check (user_id = app.actor_id());

-- gym and theme: readable by that gym's staff and members; changed by owner or admin. Gyms are created by the platform
-- operator (a script run with the owner role), never through the API.
create policy gym_read on core.gym for select to gymrelay_api using (core.actor_is_staff(id) or core.actor_is_member(id));
create policy gym_update on core.gym for update to gymrelay_api
  using (core.actor_staff_role(id) in ('owner', 'admin')) with check (core.actor_staff_role(id) in ('owner', 'admin'));

create policy theme_read on core.gym_theme for select to gymrelay_api using (core.actor_is_staff(gym_id) or core.actor_is_member(gym_id));
create policy theme_insert on core.gym_theme for insert to gymrelay_api with check (core.actor_staff_role(gym_id) in ('owner', 'admin'));
create policy theme_update on core.gym_theme for update to gymrelay_api
  using (core.actor_staff_role(gym_id) in ('owner', 'admin')) with check (core.actor_staff_role(gym_id) in ('owner', 'admin'));

-- staff_membership: staff see their gym's staff (and anyone sees their own row); an admin can never create or change an owner.
create policy staff_read on core.staff_membership for select to gymrelay_api using (core.actor_is_staff(gym_id) or user_id = app.actor_id());
create policy staff_insert on core.staff_membership for insert to gymrelay_api
  with check (
    core.actor_staff_role(gym_id) = 'owner'
    or (core.actor_staff_role(gym_id) = 'admin' and role in ('admin', 'trainer', 'reception'))
  );
create policy staff_update on core.staff_membership for update to gymrelay_api
  using (
    core.actor_staff_role(gym_id) = 'owner'
    or (core.actor_staff_role(gym_id) = 'admin' and role <> 'owner')
  )
  with check (
    core.actor_staff_role(gym_id) = 'owner'
    or (core.actor_staff_role(gym_id) = 'admin' and role in ('admin', 'trainer', 'reception'))
  );

-- member_membership: owner, admin and reception see the whole gym; a trainer sees assigned members; a member sees themselves.
create policy member_read on core.member_membership for select to gymrelay_api
  using (
    core.actor_staff_role(gym_id) in ('owner', 'admin', 'reception')
    or (core.actor_staff_role(gym_id) = 'trainer' and core.actor_is_assigned_trainer(gym_id, id))
    or user_id = app.actor_id()
  );
create policy member_insert on core.member_membership for insert to gymrelay_api
  with check (core.actor_staff_role(gym_id) in ('owner', 'admin', 'reception'));
create policy member_update on core.member_membership for update to gymrelay_api
  using (core.actor_staff_role(gym_id) in ('owner', 'admin', 'reception'))
  with check (core.actor_staff_role(gym_id) in ('owner', 'admin', 'reception'));

-- trainer_assignment
create policy assignment_read on core.trainer_assignment for select to gymrelay_api using (core.actor_is_staff(gym_id));
create policy assignment_insert on core.trainer_assignment for insert to gymrelay_api with check (core.actor_staff_role(gym_id) in ('owner', 'admin'));
create policy assignment_delete on core.trainer_assignment for delete to gymrelay_api using (core.actor_staff_role(gym_id) in ('owner', 'admin'));

-- invitation: owner and admin manage all; reception manages member invitations only; admin cannot invite an owner.
create policy invitation_read on core.invitation for select to gymrelay_api
  using (
    core.actor_staff_role(gym_id) in ('owner', 'admin')
    or (core.actor_staff_role(gym_id) = 'reception' and kind = 'member')
  );
create policy invitation_insert on core.invitation for insert to gymrelay_api
  with check (
    core.actor_staff_role(gym_id) = 'owner'
    or (core.actor_staff_role(gym_id) = 'admin' and (kind = 'member' or staff_role in ('admin', 'trainer', 'reception')))
    or (core.actor_staff_role(gym_id) = 'reception' and kind = 'member')
  );
create policy invitation_update on core.invitation for update to gymrelay_api
  using (
    core.actor_staff_role(gym_id) in ('owner', 'admin')
    or (core.actor_staff_role(gym_id) = 'reception' and kind = 'member')
  )
  with check (
    core.actor_staff_role(gym_id) = 'owner'
    or (core.actor_staff_role(gym_id) = 'admin' and (kind = 'member' or staff_role in ('admin', 'trainer', 'reception')))
    or (core.actor_staff_role(gym_id) = 'reception' and kind = 'member')
  );

-- attendance: anyone on staff may record a visit; reading follows the member rules; only owner or admin may void.
create policy attendance_read on core.attendance for select to gymrelay_api
  using (
    core.actor_staff_role(gym_id) in ('owner', 'admin', 'reception')
    or (core.actor_staff_role(gym_id) = 'trainer' and core.actor_is_assigned_trainer(gym_id, member_id))
    or exists (select 1 from core.member_membership m where m.gym_id = attendance.gym_id and m.id = attendance.member_id and m.user_id = app.actor_id())
  );
create policy attendance_insert on core.attendance for insert to gymrelay_api with check (core.actor_is_staff(gym_id) and checked_in_by = app.actor_id());
create policy attendance_void on core.attendance for update to gymrelay_api
  using (core.actor_staff_role(gym_id) in ('owner', 'admin')) with check (core.actor_staff_role(gym_id) in ('owner', 'admin'));

-- scan_event: staff insert their own scans; owner and admin read them.
create policy scan_read on core.scan_event for select to gymrelay_api using (core.actor_staff_role(gym_id) in ('owner', 'admin') or scanner_user_id = app.actor_id());
create policy scan_insert on core.scan_event for insert to gymrelay_api with check (core.actor_is_staff(gym_id) and scanner_user_id = app.actor_id());

-- audit_event: you can only write events as yourself; owner and admin read their gym's.
create policy audit_read on core.audit_event for select to gymrelay_api using (gym_id is not null and core.actor_staff_role(gym_id) in ('owner', 'admin'));
create policy audit_insert on core.audit_event for insert to gymrelay_api
  with check (
    actor_user_id = app.actor_id()
    and (gym_id is null or core.actor_is_staff(gym_id) or core.actor_is_member(gym_id))
  );

-- ---------------------------------------------------------------------------------------------------------------
-- Steps that run before anyone is signed in: narrow security-definer functions. Each takes only what it needs and
-- answers with an outcome code, so callers cannot learn more than they should.
-- ---------------------------------------------------------------------------------------------------------------

-- What a person holding an invitation link may see before accepting: the gym's name and colour, what they are invited as.
create or replace function core.lookup_invitation(p_token_hash bytea)
returns jsonb
language plpgsql
stable
security definer
set search_path = core, pg_temp
as $$
declare inv core.invitation%rowtype; g core.gym%rowtype; colour text; state text;
begin
  select * into inv from core.invitation where token_hash = p_token_hash;
  if not found then return null; end if;
  select * into g from core.gym where id = inv.gym_id;
  select primary_color into colour from core.gym_theme where gym_id = inv.gym_id;
  state := case when inv.status = 'pending' and inv.expires_at <= now() then 'expired' else inv.status end;
  return jsonb_build_object(
    'status', state, 'kind', inv.kind, 'staffRole', inv.staff_role, 'email', inv.email,
    'gymId', inv.gym_id, 'gymName', g.name, 'primaryColor', coalesce(colour, '#4FD1C5'), 'expiresAt', inv.expires_at
  );
end
$$;

-- Accepts an invitation for a user whose account already exists. The caller has authenticated the user (or has just
-- created the account for the invited address). Single transaction; the invitation row is locked so two requests
-- cannot both succeed.
create or replace function core.accept_invitation(p_token_hash bytea, p_user_id uuid, p_email text, p_display_name text)
returns jsonb
language plpgsql
security definer
set search_path = core, pg_temp
as $$
declare inv core.invitation%rowtype; membership uuid; shown_name text;
begin
  select * into inv from core.invitation where token_hash = p_token_hash for update;
  if not found then return jsonb_build_object('outcome', 'invalid'); end if;
  if inv.status <> 'pending' then return jsonb_build_object('outcome', 'unusable'); end if;
  if inv.expires_at <= now() then
    update core.invitation set status = 'expired' where id = inv.id;
    return jsonb_build_object('outcome', 'expired');
  end if;
  if lower(btrim(p_email)) <> inv.email then return jsonb_build_object('outcome', 'email_mismatch'); end if;

  shown_name := left(coalesce(nullif(btrim(p_display_name), ''), split_part(inv.email, '@', 1)), 80);
  insert into core.user_profile (user_id, display_name) values (p_user_id, shown_name) on conflict (user_id) do nothing;

  if inv.kind = 'staff' then
    insert into core.staff_membership (gym_id, user_id, role)
    values (inv.gym_id, p_user_id, inv.staff_role)
    on conflict (gym_id, user_id) do update set status = 'active', role = excluded.role
    returning id into membership;
  else
    update core.member_membership
       set user_id = p_user_id, status = case when status = 'pending' then 'active' else status end
     where id = inv.member_id and gym_id = inv.gym_id and (user_id is null or user_id = p_user_id)
    returning id into membership;
    if membership is null then return jsonb_build_object('outcome', 'member_conflict'); end if;
  end if;

  update core.invitation set status = 'accepted', accepted_user_id = p_user_id, accepted_at = now() where id = inv.id;
  insert into core.audit_event (gym_id, actor_user_id, action, target_type, target_id, details)
  values (inv.gym_id, p_user_id, 'invitation.accepted', inv.kind, membership::text, jsonb_build_object('invitationId', inv.id));

  return jsonb_build_object('outcome', 'accepted', 'gymId', inv.gym_id, 'kind', inv.kind, 'membershipId', membership);
end
$$;

-- Scanning: every staff role may scan (handoff section 4.4), but a trainer cannot read members they are not assigned to.
-- So the two steps of a scan are definer functions that answer only for active staff of that gym and return only what the
-- scan screen shows (name, number, status, dates).
create or replace function core.find_member_for_scan(p_gym uuid, p_public_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = core, pg_temp
as $$
declare m core.member_membership%rowtype;
begin
  if not core.actor_is_staff(p_gym) then return null; end if;
  select * into m from core.member_membership where gym_id = p_gym and qr_public_id = p_public_id;
  if not found then return null; end if;
  return jsonb_build_object(
    'memberId', m.id, 'fullName', m.full_name, 'memberNumber', m.member_number, 'status', m.status,
    'startDate', m.start_date, 'endDate', m.end_date, 'keyVersion', m.qr_key_version
  );
end
$$;

-- The name card a scanning screen shows for a member id (used when a retried scan is answered from its stored result).
create or replace function core.scan_card(p_gym uuid, p_member uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = core, pg_temp
as $$
declare m core.member_membership%rowtype;
begin
  if not core.actor_is_staff(p_gym) then return null; end if;
  select * into m from core.member_membership where gym_id = p_gym and id = p_member;
  if not found then return null; end if;
  return jsonb_build_object('memberId', m.id, 'fullName', m.full_name, 'memberNumber', m.member_number, 'status', m.status);
end
$$;

-- Records a scan: one credited visit per member per gym-local day, a scan event for every attempt, safe to retry with the
-- same event id. The gym-local date is worked out here, from the gym's time zone, never taken from the caller.
create or replace function core.record_scan(p_gym uuid, p_event_id uuid, p_member uuid, p_source text, p_window bigint)
returns jsonb
language plpgsql
security definer
set search_path = core, pg_temp
as $$
declare
  actor uuid := app.actor_id();
  g core.gym%rowtype;
  m core.member_membership%rowtype;
  prior core.scan_event%rowtype;
  local_day date;
  credited uuid;
  verdict text;
begin
  if actor is null or not core.actor_is_staff(p_gym) then return jsonb_build_object('outcome', 'forbidden'); end if;
  if p_source not in ('qr', 'manual') then return jsonb_build_object('outcome', 'forbidden'); end if;

  -- Serialise retries of the same scan so a timeout-and-retry can never record twice.
  perform pg_advisory_xact_lock(hashtextextended(p_gym::text || p_event_id::text, 0));
  select * into prior from core.scan_event where gym_id = p_gym and event_id = p_event_id;
  if found then
    if prior.scanner_user_id <> actor then return jsonb_build_object('outcome', 'forbidden'); end if;
    return jsonb_build_object('outcome', prior.result, 'reason', prior.reason, 'memberId', prior.member_id, 'replayed', true);
  end if;

  select * into g from core.gym where id = p_gym;
  local_day := (now() at time zone g.timezone)::date;
  select * into m from core.member_membership where id = p_member and gym_id = p_gym;

  if not found then
    insert into core.scan_event (gym_id, event_id, scanner_user_id, member_id, result, reason, code_window)
    values (p_gym, p_event_id, actor, null, 'rejected', 'unknown_member', p_window);
    return jsonb_build_object('outcome', 'rejected', 'reason', 'unknown_member');
  end if;
  if g.status <> 'active' or m.status <> 'active'
     or (m.start_date is not null and m.start_date > local_day) or (m.end_date is not null and m.end_date < local_day) then
    insert into core.scan_event (gym_id, event_id, scanner_user_id, member_id, result, reason, code_window)
    values (p_gym, p_event_id, actor, m.id, 'rejected', 'not_active', p_window);
    return jsonb_build_object('outcome', 'rejected', 'reason', 'not_active', 'memberId', m.id);
  end if;

  insert into core.attendance (gym_id, member_id, attendance_date, checked_in_by, source)
  values (p_gym, m.id, local_day, actor, p_source)
  on conflict (gym_id, member_id, attendance_date) where voided_at is null do nothing
  returning id into credited;
  verdict := case when credited is null then 'already_credited' else 'credited' end;
  insert into core.scan_event (gym_id, event_id, scanner_user_id, member_id, result, code_window)
  values (p_gym, p_event_id, actor, m.id, verdict, p_window);
  return jsonb_build_object('outcome', verdict, 'memberId', m.id, 'date', local_day);
end
$$;

revoke all on function core.actor_staff_role(uuid), core.actor_is_staff(uuid), core.actor_is_member(uuid),
  core.actor_is_assigned_trainer(uuid, uuid), core.lookup_invitation(bytea), core.accept_invitation(bytea, uuid, text, text),
  core.touch_updated_at(), core.is_valid_timezone(text), core.find_member_for_scan(uuid, uuid),
  core.record_scan(uuid, uuid, uuid, text, bigint), core.scan_card(uuid, uuid) from public;
grant execute on function core.actor_staff_role(uuid), core.actor_is_staff(uuid), core.actor_is_member(uuid),
  core.actor_is_assigned_trainer(uuid, uuid), core.lookup_invitation(bytea), core.accept_invitation(bytea, uuid, text, text),
  core.is_valid_timezone(text), core.find_member_for_scan(uuid, uuid), core.record_scan(uuid, uuid, uuid, text, bigint), core.scan_card(uuid, uuid)
  to gymrelay_api;
