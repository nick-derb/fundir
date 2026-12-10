-- Board mapping (lib/board-mapping): who on the board can open a door at which
-- foundation, and through whom.
--
--   board_solicitor_lists   one row per board member whose Raiser's Edge
--                           solicitor list has been uploaded.
--   board_solicitees        the people on those lists. Only what the
--                           cross-reference needs is kept: name, city and
--                           state, an employer when the address block names
--                           one, giving totals and the notes. No email, phone
--                           or street address is stored.
--   board_connections       the relationship tracker: one row per board
--                           member, connector and foundation contact, with
--                           the same fields as the team's spreadsheet.
--   board_suggestion_dismissals
--                           suggestions someone marked "not a match", so they
--                           stay hidden after the next upload.
--
-- Only the server reads these tables: row-level security is on and no policy
-- grants the anon or authenticated roles anything.

create table if not exists public.board_solicitor_lists (
  id                   uuid primary key default gen_random_uuid(),
  org_id               uuid not null references organizations(id) on delete cascade,
  solicitor_person_id  uuid references network_people(id) on delete set null,
  solicitor_name       text not null,
  re_solicitor         text,
  file_name            text,
  constituents         int not null default 0,
  imported_at          timestamptz not null default now(),
  imported_by          text
);
create index if not exists board_solicitor_lists_org_idx on public.board_solicitor_lists (org_id);

create table if not exists public.board_solicitees (
  id                  uuid primary key default gen_random_uuid(),
  org_id              uuid not null references organizations(id) on delete cascade,
  list_id             uuid not null references public.board_solicitor_lists(id) on delete cascade,
  row_key             text not null,
  constituent_id      text,
  name                text not null,
  city                text,
  state               text,
  employer            text,
  lifetime_giving     numeric(14,2),
  latest_gift_amount  numeric(14,2),
  latest_gift_date    date,
  notes               text,
  created_at          timestamptz not null default now(),
  unique (list_id, row_key)
);
create index if not exists board_solicitees_org_idx on public.board_solicitees (org_id);

create table if not exists public.board_connections (
  id                       uuid primary key default gen_random_uuid(),
  org_id                   uuid not null references organizations(id) on delete cascade,
  record_no                int not null,
  foundation_name          text not null,
  foundation_contact       text,
  contact_role             text,
  board_member             text,
  board_member_person_id   uuid references network_people(id) on delete set null,
  connector                text,
  connector_spouse         text,
  solicitee_id             uuid references public.board_solicitees(id) on delete set null,
  relationship_type        text,
  relationship_description text,
  strength                 text,
  verified                 text,
  verification_source      text,
  source_details           text,
  ask_amount               numeric(14,2),
  priority                 text,
  stage                    text,
  next_action              text,
  action_owner             text,
  last_review_date         date,
  status_notes             text,
  origin                   text not null default 'manual' check (origin in ('manual', 'suggestion', 'sheet')),
  suggestion_key           text,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  updated_by               text,
  unique (org_id, record_no)
);
create index if not exists board_connections_org_idx on public.board_connections (org_id);

create table if not exists public.board_suggestion_dismissals (
  org_id          uuid not null references organizations(id) on delete cascade,
  suggestion_key  text not null,
  dismissed_at    timestamptz not null default now(),
  dismissed_by    text,
  primary key (org_id, suggestion_key)
);

alter table public.board_solicitor_lists        enable row level security;
alter table public.board_solicitees             enable row level security;
alter table public.board_connections            enable row level security;
alter table public.board_suggestion_dismissals  enable row level security;

comment on table public.board_solicitor_lists is 'Board mapping: uploaded Raiser''s Edge solicitor lists, one per board member. Server-only: RLS on, no policies.';
comment on table public.board_solicitees is 'Board mapping: people on a solicitor list (no email, phone or street address). Server-only: RLS on, no policies.';
comment on table public.board_connections is 'Board mapping: the relationship tracker. Server-only: RLS on, no policies.';
comment on table public.board_suggestion_dismissals is 'Board mapping: suggestions marked not a match. Server-only: RLS on, no policies.';
