-- Prospect previews (lib/prospects): the read-only workspace preview an
-- organization opens from an unguessable, expiring link before it signs up.
-- One row per prospect: its brand (logo included), cited facts and setup
-- steps, as JSON. Only the server reads it: row-level security is on and no
-- policy grants the anon or authenticated roles anything.

create table if not exists public.prospect_previews (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique,
  token       text not null unique check (char_length(token) between 16 and 128),
  record      jsonb not null,
  expires_at  date,
  created_at  timestamptz not null default now(),
  created_by  text
);

alter table public.prospect_previews enable row level security;

comment on table public.prospect_previews is 'Prospect workspace previews (lib/prospects). Server-only: RLS on, no policies.';
