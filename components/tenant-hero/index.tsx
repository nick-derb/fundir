'use client';

// The dashboard hero, chosen by the organization's brand record
// (lib/brand/types.ts), never by which organization it is. A brand with no
// hero (or none on file) renders nothing.

import { CycHeroTransform } from '@/components/cyc-hero-transform';
import { AssembleHero } from '@/components/tenant-hero/assemble-hero';
import type { TenantBrand } from '@/lib/brand/types';

export function TenantHero({ brand, orgName, seed }: { brand: TenantBrand | null | undefined; orgName: string; seed: string }) {
  const hero = brand?.hero;
  if (!hero) return null;
  switch (hero.scene) {
    case 'cyc-skyline':
      return <CycHeroTransform />;
    case 'assemble':
      return <AssembleHero brand={{ ...brand, hero }} orgName={orgName} seed={seed} storageKey={`fundir:hero:${seed}`} />;
    default:
      return null;
  }
}
