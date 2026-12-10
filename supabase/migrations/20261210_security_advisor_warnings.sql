-- Supabase security advisor warnings.
--
-- 1. Pin search_path on three name-normalising functions. Their bodies only
--    call built-ins (lower, coalesce, regexp_replace, trim), which resolve
--    from pg_catalog with an empty search_path, so their output is unchanged.
alter function public.fkey(text) set search_path = '';
alter function public.network_normalize_org_name(text) set search_path = '';
alter function public.network_person_name_key(text) set search_path = '';

-- 2. Move pg_trgm and vector out of public. Columns and indexes refer to the
--    extensions' types and operator classes internally, so they follow the
--    move. Lookups by name still resolve: the postgres role, and the API
--    (PostgREST's extra search path), search "public, extensions". No
--    function in public looks these up by name with a narrower search_path.
create schema if not exists extensions;
alter extension pg_trgm set schema extensions;
alter extension vector set schema extensions;
