-- Search functions the app already calls but that were never created.
--
--   nearest_grants / nearest_grants_for_org
--     Called by lib/corpus-search.ts for /api/search. Top-K grants from the
--     stored corpus by cosine similarity (HNSW index idx_grants_embedding);
--     the _for_org variant adds the org's stored score and pipeline stage.
--     Previously drafted in supabase/tier1b_corpus_search.sql, which was
--     never applied; this migration replaces it.
--
--   find_recipient_candidates
--     Called by lib/graph/repo.ts for identity resolution. Trigram name
--     match on recipients (GIN index recipients_name_trgm_idx), optionally
--     narrowed by state and NTEE prefix. Replaces a call to an exec_sql
--     function that never existed and should not: it would run any SQL.
--
-- All three run with the caller's rights and only the server's service role
-- may call them, like the other server-only parts of the schema.

create or replace function public.nearest_grants(
  query_embedding extensions.vector(1536),
  k               int  default 50,
  min_close_date  date default null
)
returns table (
  id               uuid,
  title            text,
  agency_name      text,
  agency_code      text,
  aln_codes        text[],
  close_date       date,
  extracted_fields jsonb,
  similarity       double precision
)
language sql
stable
set search_path = public, extensions
as $$
  select g.id, g.title, g.agency_name, g.agency_code, g.aln_codes, g.close_date, g.extracted_fields,
         1 - (g.embedding <=> query_embedding) as similarity
    from public.grant_opportunities g
   where g.embedding is not null
     and (min_close_date is null or g.close_date is null or g.close_date >= min_close_date)
   order by g.embedding <=> query_embedding
   limit least(greatest(coalesce(k, 50), 1), 500);
$$;

create or replace function public.nearest_grants_for_org(
  query_embedding extensions.vector(1536),
  p_org_id        uuid,
  k               int  default 50,
  min_close_date  date default null
)
returns table (
  id               uuid,
  title            text,
  agency_name      text,
  agency_code      text,
  aln_codes        text[],
  close_date       date,
  extracted_fields jsonb,
  similarity       double precision,
  composite_score  double precision,
  pipeline_stage   text,
  match_id         uuid
)
language sql
stable
set search_path = public, extensions
as $$
  select g.id, g.title, g.agency_name, g.agency_code, g.aln_codes, g.close_date, g.extracted_fields,
         1 - (g.embedding <=> query_embedding) as similarity,
         m.composite_score, m.pipeline_stage, m.id as match_id
    from public.grant_opportunities g
    left join public.match_results m on m.grant_id = g.id and m.org_id = p_org_id
   where g.embedding is not null
     and (min_close_date is null or g.close_date is null or g.close_date >= min_close_date)
   order by g.embedding <=> query_embedding
   limit least(greatest(coalesce(k, 50), 1), 500);
$$;

create or replace function public.find_recipient_candidates(
  p_name        text,
  p_state       text default null,
  p_ntee_prefix text default null,
  p_limit       int  default 10
)
returns setof public.recipients
language sql
stable
set search_path = public, extensions
as $$
  select r.*
    from public.recipients r
   where r.name % p_name
     and (p_state is null or r.metadata->>'state' = p_state)
     and (p_ntee_prefix is null or left(r.ntee_code, length(p_ntee_prefix)) = p_ntee_prefix)
   order by r.name <-> p_name
   limit least(greatest(coalesce(p_limit, 10), 1), 50);
$$;

revoke execute on function public.nearest_grants(extensions.vector, int, date) from public, anon, authenticated;
revoke execute on function public.nearest_grants_for_org(extensions.vector, uuid, int, date) from public, anon, authenticated;
revoke execute on function public.find_recipient_candidates(text, text, text, int) from public, anon, authenticated;
grant execute on function public.nearest_grants(extensions.vector, int, date) to service_role;
grant execute on function public.nearest_grants_for_org(extensions.vector, uuid, int, date) to service_role;
grant execute on function public.find_recipient_candidates(text, text, text, int) to service_role;

notify pgrst, 'reload schema';
