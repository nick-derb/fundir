-- Two Supabase security advisor findings.
--
-- network_funding_events ran with its owner's rights (security definer), so
-- the public anon key could read grants_made rows and network_organizations
-- names through it, which neither table allows directly. With
-- security_invoker the view applies the caller's row-level security. No app
-- code reads the view; the server uses the service role, which is unchanged.
alter view public.network_funding_events set (security_invoker = true);

-- rls_auto_enable() backs the ensure_rls event trigger, which turns on
-- row-level security for every new table in public. Nobody needs to call it
-- through the API; the event trigger still fires after this revoke.
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
