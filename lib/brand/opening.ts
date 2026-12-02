// The full-screen opening (hero.dock) plays once per browser session. A
// session cookie records that it has, so the server can leave it out of the
// page entirely afterwards (no flash, no layout to undo).

export const openingCookieName = (seed: string) => `fundir_opened_${seed.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64)}`;
