-- Purba family archive: private-by-default Supabase schema.
-- Run once in the Supabase SQL editor before running tools/migrate-to-supabase.mjs.
-- The Vercel API uses the service-role key server-side only. Anon/authenticated
-- roles have no direct table privileges; authorization is checked in the API.

create extension if not exists pgcrypto;

create table if not exists public.family_state (
  id integer primary key check (id = 1),
  data jsonb not null,
  version integer not null default 1,
  updated_at timestamptz not null default now()
);

create table if not exists public.admins (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique references auth.users(id) on delete set null,
  email text not null unique,
  name text not null,
  role text not null check (role in ('super_admin', 'admin')),
  member_id text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.gate_questions (
  id text primary key,
  prompt text not null,
  answers jsonb not null,
  active boolean not null default true,
  position integer not null default 0
);

create table if not exists public.gate_challenges (
  id uuid primary key default gen_random_uuid(),
  question_ids jsonb not null,
  current_index integer not null default 0,
  attempts integer not null default 0,
  expires_at timestamptz not null,
  completed boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.gate_sessions (
  token_hash text primary key,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

alter table public.family_state enable row level security;
alter table public.admins enable row level security;
alter table public.gate_questions enable row level security;
alter table public.gate_challenges enable row level security;
alter table public.gate_sessions enable row level security;

revoke all on public.family_state from anon, authenticated;
revoke all on public.admins from anon, authenticated;
revoke all on public.gate_questions from anon, authenticated;
revoke all on public.gate_challenges from anon, authenticated;
revoke all on public.gate_sessions from anon, authenticated;

grant select, insert, update, delete on public.family_state to service_role;
grant select, insert, update, delete on public.admins to service_role;
grant select, insert, update, delete on public.gate_questions to service_role;
grant select, insert, update, delete on public.gate_challenges to service_role;
grant select, insert, update, delete on public.gate_sessions to service_role;

-- Private photo bucket. The API authorizes every download through /api/photo.
insert into storage.buckets (id, name, public)
values ('family-photos', 'family-photos', false)
on conflict (id) do update set public = false;

create index if not exists gate_sessions_expiry_idx on public.gate_sessions(expires_at);
create index if not exists gate_challenges_expiry_idx on public.gate_challenges(expires_at);
