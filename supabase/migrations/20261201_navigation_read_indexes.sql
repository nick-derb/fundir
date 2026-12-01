-- Indexes for the reads behind Prospecting and Reports.
--
-- These pages sorted or counted whole tables on every visit. The database
-- keeps them in memory, but on this instance the first read of a table after a
-- quiet spell is slow (measured 0.1–0.9 s for a full pass, against 2–40 ms
-- once warm), so a page that walks several large tables waited seconds. With
-- these indexes each read touches a handful of pages instead of the table.
--
-- Additive only: no data changes. Each build takes well under a second at
-- today's sizes (largest: irs_bmf_il, 75K rows). To undo, drop the indexes.

-- Prospecting → eo_il sheet: largest organizations first.
create index if not exists irs_bmf_il_asset_amt_idx
  on irs_bmf_il (asset_amt desc nulls last);

-- Prospecting → Chicago Metro Funders and Funder Prospects: the top rows by
-- assets and each list's row count, per organization and list.
create index if not exists cyc_funder_prospects_list_assets_idx
  on cyc_funder_prospects (org_id, list_source, total_assets desc);

-- Prospecting → Peer Youth Orgs: largest peers first.
create index if not exists cyc_peer_orgs_org_assets_idx
  on cyc_peer_orgs (org_id, total_assets desc);

-- Reports → evidence quality: relationships counted by verification grade.
create index if not exists network_relationships_org_verification_idx
  on network_relationships (org_id, verification);
