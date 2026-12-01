import { describe, it, expect } from 'vitest';
import { isInAppFetch } from '@/lib/in-app-fetch';

const h = (mode?: string) => new Headers(mode ? { 'sec-fetch-mode': mode } : {});

describe('isInAppFetch', () => {
  it('treats opening or reloading a page as a page load', () => {
    expect(isInAppFetch(h('navigate'))).toBe(false);
  });
  it('treats client-side navigations and prefetches (fetch) as in-app', () => {
    expect(isInAppFetch(h('cors'))).toBe(true);
    expect(isInAppFetch(h('same-origin'))).toBe(true);
  });
  it('falls back to a page load when the browser sends no header', () => {
    expect(isInAppFetch(h())).toBe(false);
  });
});
