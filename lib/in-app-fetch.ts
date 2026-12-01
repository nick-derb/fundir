/**
 * True for requests the app makes with fetch() — client-side navigations,
 * link prefetches, server actions — as opposed to opening or reloading a page.
 * Browsers mark a page load Sec-Fetch-Mode "navigate" and a fetch "cors" or
 * "same-origin". A request without the header (an older browser, a script)
 * counts as a page load, so callers fall back to their full checks.
 *
 * (Next strips its own RSC headers before middleware sees a request, so this
 * standard browser header is the signal middleware can rely on.)
 */
export function isInAppFetch(headers: Headers): boolean {
  const mode = headers.get('sec-fetch-mode');
  return mode !== null && mode !== 'navigate';
}
