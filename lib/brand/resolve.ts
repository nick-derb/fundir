// Which brand an organization's workspace wears. CYC's is hand-built (its
// hero is the skyline sequence and its logo ships with the app); everyone
// else's comes from organizations.profile_data.brand, set at onboarding or
// carried over from the prospect preview it was built from.

import { parseBrand, type TenantBrand } from '@/lib/brand/types';
import { bundledLogoFor } from '@/lib/org-logo';

export const CYC_BRAND: TenantBrand = { hero: { scene: 'cyc-skyline' } };

export function brandFor(orgCode: string | null | undefined, profileData: unknown): TenantBrand | null {
  if (orgCode?.toUpperCase().startsWith('CYC')) return CYC_BRAND;
  return parseBrand((profileData as { brand?: unknown } | null)?.brand);
}

/** The sidebar logo for a workspace: its brand logo, else one bundled with the app. */
export function logoUrlFor(orgCode: string | null | undefined, profileData: unknown): string | null {
  return parseBrand((profileData as { brand?: unknown } | null)?.brand)?.logo?.url ?? bundledLogoFor(orgCode);
}
