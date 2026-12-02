// A square icon for small places (the sidebar): the logo's traced mark as an
// SVG data URI, cropped to the mark, so it stays crisp at 24px; otherwise the
// logo image itself.

import type { TenantBrand } from '@/lib/brand/types';

export function brandIconSrc(brand: TenantBrand | null | undefined): string | null {
  const logo = brand?.logo;
  if (!logo) return null;
  const pieces = logo.pieces ?? [];
  if (!pieces.length) return logo.url;
  const nums = pieces.flatMap(p => (p.d.match(/-?\d*\.?\d+/g) ?? []).map(Number));
  const xs = nums.filter((_, i) => i % 2 === 0), ys = nums.filter((_, i) => i % 2 === 1);
  if (!xs.length || !ys.length) return logo.url;
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const side = Math.max(x1 - x0, y1 - y0) * 1.06;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const vb = [cx - side / 2, cy - side / 2, side, side].map(n => n.toFixed(2)).join(' ');
  const body = pieces.map(p => `<path d="${p.d}" fill="${p.color}" fill-rule="evenodd"/>`).join('');
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}">${body}</svg>`)}`;
}
