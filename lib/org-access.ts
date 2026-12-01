// Server actions take an org code from the browser; this is the check that
// the signed-in person may act for it. A member acts for their own
// organization; a Fundir admin for any organization they can switch to.

import { getAuthContext, type AuthContext } from '@/lib/auth-context';

export async function requireOrgAccess(orgCode: string): Promise<AuthContext> {
  const ctx = await getAuthContext();
  if (!ctx) throw new Error('Not authenticated');
  const code = (orgCode ?? '').toUpperCase().trim();
  const ok = ctx.orgCode.toUpperCase() === code || (ctx.isAdmin && ctx.availableOrgs.some(o => o.org_code.toUpperCase() === code));
  if (!ok) throw new Error('Not a member of this organization');
  if (ctx.impersonating) throw new Error('Read-only while viewing as another user');
  return ctx;
}
