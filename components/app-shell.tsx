'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState, useEffect, useRef, useSyncExternalStore } from 'react';

/** Dark mode is built but hidden during the beta; flip to true to show the toggle again. */
const SHOW_THEME_TOGGLE = false;

const readSidebarCollapsed = () => { try { return localStorage.getItem('fundir-sidebar') === 'collapsed'; } catch { return false; } };
const subscribeSidebar = (cb: () => void) => { window.addEventListener('fundir-sidebar', cb); window.addEventListener('storage', cb); return () => { window.removeEventListener('fundir-sidebar', cb); window.removeEventListener('storage', cb); }; };
import {
  LayoutDashboard, Radar, Share2, FileText, Settings, LogOut,
  TrendingUp, Building2, Shield, CalendarDays, Users,
  ChevronDown, Check, Sun, Moon,
  Menu, X, Database, PanelLeftClose, PanelLeftOpen, MessageSquare,
} from 'lucide-react';
import { getSupabaseClient } from '@/lib/supabase';
import { CommandPalette, CommandPaletteTrigger } from '@/components/command-palette';
import { TeamPanel, TeamButton } from '@/components/team-panel';
import { AiAdvisor } from '@/components/ai-advisor';
import { switchAdminOrg } from '@/actions/admin-org';
import { bundledLogoFor } from '@/lib/org-logo';
import { UserMenu } from '@/components/user-menu';
import { OrgProvider } from '@/components/org-context';

// Sidebar IA. Four groups, read top to bottom in the order a development
// officer works: the day (Today, Calendar), the three engines the home page
// promises (Prospecting, Network, Peers), what the organization knows, then
// the organization itself. Applications is still a placeholder, so during
// the beta only admins see it (the route stays live).
type NavItem = { href: string; label: string; icon: React.ComponentType<{ className?: string }>; adminOnly?: boolean };
type NavGroup = { label: string; items: NavItem[] };

const NAV_GROUPS: NavGroup[] = [
  { label: 'Your day', items: [
    { href: '/dashboard',    label: 'Dashboard',    icon: LayoutDashboard },
    { href: '/calendar',     label: 'Calendar',     icon: CalendarDays    },
    { href: '/applications', label: 'Applications', icon: FileText,       adminOnly: true },
  ] },
  { label: 'Intelligence', items: [
    { href: '/prospecting',  label: 'Prospecting',  icon: Radar           },
    { href: '/connections',  label: 'Network',      icon: Share2          },
    { href: '/peers',        label: 'Peers',        icon: Users           },
  ] },
  { label: 'Knowledge', items: [
    { href: '/data',         label: 'Data hub',     icon: Database        },
    { href: '/reports',      label: 'Reports',      icon: TrendingUp      },
  ] },
  { label: 'Organization', items: [
    { href: '/org',          label: 'Profile',      icon: Building2       },
    { href: '/settings',     label: 'Settings',     icon: Settings        },
    { href: '/feedback',     label: 'Feedback',     icon: MessageSquare   },
  ] },
];

const SHORTCUT_MAP: Record<string, string> = {
  d: '/dashboard',
  p: '/prospecting',
  c: '/connections',
  k: '/calendar',
  n: '/peers',
  h: '/data',
  r: '/reports',
  s: '/settings',
};

// ── Last-rendered shell, for instant loading states ─────────────────────────
// Every page renders its own AppShell, so while the next page is loading the
// route's loading.tsx shows <AppShellLoading>: the same sidebar and top bar,
// drawn from the props the previous page used, around a content skeleton.
// The props are recorded only in the browser (in an effect), never during
// server rendering, where a module-level value would be shared between users.
type ShellProps = Omit<AppShellProps, 'children'>;
let lastShell: ShellProps | null = null;
const shellListeners = new Set<() => void>();
const subscribeShell = (cb: () => void) => { shellListeners.add(cb); return () => { shellListeners.delete(cb); }; };

/**
 * A sidebar link that starts loading its whole page once the pointer rests on
 * it (or a finger touches it, or it takes keyboard focus), so the page is
 * often ready by the time the click lands and opens without a loading state.
 * Until then it prefetches only the page's loading state, as every link does.
 * A pass shorter than INTENT_MS doesn't count, so sweeping down the sidebar
 * doesn't render every page on the way. A page loaded this way is used for at
 * most 30 seconds (experimental.staleTimes.static in next.config.ts); after
 * that a click loads it fresh.
 */
const INTENT_MS = 80;
function IntentLink({ current, ...props }: React.ComponentProps<typeof Link> & { current?: boolean }) {
  const [warm, setWarm] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancel = () => { if (timer.current) { clearTimeout(timer.current); timer.current = null; } };
  const arm = () => { if (!warm && !current && !timer.current) timer.current = setTimeout(() => { timer.current = null; setWarm(true); }, INTENT_MS); };
  useEffect(() => cancel, []);
  return (
    <Link {...props} prefetch={warm ? true : null}
      onMouseEnter={arm} onMouseLeave={cancel} onFocus={arm} onBlur={cancel}
      onTouchStart={() => { cancel(); if (!current) setWarm(true); }} />
  );
}

interface AppShellProps {
  children: React.ReactNode;
  orgName?: string;
  orgId?: string;
  userEmail?: string;
  userName?: string;
  userAvatar?: string | null;
  userRole?: string | null;
  isAdmin?: boolean;
  availableOrgs?: Array<{ id: string; name: string; org_code: string }>;
  currentOrgCode?: string;
  /** The workspace's logo from its brand record. Pages that don't pass it reuse the one seen this session. */
  orgLogoUrl?: string | null;
}

export function AppShell({
  children,
  orgName = 'My Organization',
  orgId,
  userEmail,
  userName,
  userAvatar,
  userRole,
  isAdmin = false,
  availableOrgs = [],
  currentOrgCode,
  orgLogoUrl: brandLogoUrl,
}: AppShellProps) {
  const pathname = usePathname();
  const router   = useRouter();
  const [paletteOpen, setPaletteOpen]   = useState(false);
  const [gPressed, setGPressed]         = useState(false);
  const [orgMenuOpen, setOrgMenuOpen]   = useState(false);
  const [switching, setSwitching]       = useState(false);
  const [theme, setTheme]               = useState<'dark' | 'light'>('light');
  const [teamOpen, setTeamOpen]         = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  // Desktop sidebar collapses to a 56px icon rail; the choice is remembered per
  // browser and read through an external-store subscription (SSR renders it open).
  const collapsed = useSyncExternalStore(subscribeSidebar, readSidebarCollapsed, () => false);
  const orgMenuRef = useRef<HTMLDivElement>(null);

  // Close the mobile drawer whenever the user navigates to a new page.
  useEffect(() => { setMobileNavOpen(false); }, [pathname]);

  // Remember this shell so the next page's loading state can draw it at once.
  const orgsKey = availableOrgs.map(o => o.org_code).join(',');
  useEffect(() => {
    if (!orgId) return; // the loading shell itself passes no orgId; don't let it overwrite the real one
    lastShell = { orgName, orgId, userEmail, userName, userAvatar, userRole, isAdmin, availableOrgs, currentOrgCode };
    shellListeners.forEach(l => l());
    // availableOrgs is read through orgsKey so a new array with the same orgs does not re-run this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgName, orgId, userEmail, userName, userAvatar, userRole, isAdmin, orgsKey, currentOrgCode]);

  function toggleCollapsed() {
    const next = !readSidebarCollapsed();
    try { localStorage.setItem('fundir-sidebar', next ? 'collapsed' : 'open'); } catch { /* ignore */ }
    window.dispatchEvent(new Event('fundir-sidebar'));
  }
  // "[" toggles the sidebar from anywhere except text fields.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target as HTMLElement).isContentEditable) return;
      if (e.key === '[' && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); toggleCollapsed(); }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    function onKeyDown(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || (e.target as HTMLElement).isContentEditable) return;
      if (e.key === 'g' || e.key === 'G') {
        setGPressed(true);
        timer = setTimeout(() => setGPressed(false), 1500);
        return;
      }
      if (gPressed) {
        const dest = SHORTCUT_MAP[e.key.toLowerCase()];
        if (dest) router.push(dest);
        setGPressed(false);
        clearTimeout(timer);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => { window.removeEventListener('keydown', onKeyDown); clearTimeout(timer); };
  }, [gPressed, router]);

  useEffect(() => {
    // Beta: light only. A saved dark preference is not applied while the toggle is hidden,
    // so nobody is stranded in a theme they cannot switch out of.
    const saved = SHOW_THEME_TOGGLE ? ((localStorage.getItem('fundir-theme') as 'dark' | 'light') || 'light') : 'light';
    setTheme(saved);
    document.documentElement.setAttribute('data-theme', saved);
  }, []);

  function toggleTheme() {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    localStorage.setItem('fundir-theme', next);
    document.documentElement.setAttribute('data-theme', next);
  }

  // Close org menu when clicking outside
  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (orgMenuRef.current && !orgMenuRef.current.contains(e.target as Node)) {
        setOrgMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, []);

  async function handleSignOut() {
    const supabase = getSupabaseClient();
    await supabase.auth.signOut();
    router.push('/login');
    router.refresh();
  }

  async function handleOrgSwitch(orgCode: string) {
    if (orgCode === currentOrgCode) { setOrgMenuOpen(false); return; }
    setSwitching(true);
    await switchAdminOrg(orgCode);
    setSwitching(false);
    setOrgMenuOpen(false);
    window.location.reload();
  }

  function isActive(href: string) {
    return pathname === href || (href !== '/dashboard' && pathname.startsWith(href));
  }

  const initials = orgName.split(' ').slice(0, 2).map(w => w[0]).join('').toUpperCase();
  // A brand logo (organizations.profile_data.brand) is passed by the pages that load it and
  // remembered for the session, so every page's sidebar shows it; CYC's ships with the app.
  const [rememberedLogo, setRememberedLogo] = useState<string | null>(null);
  useEffect(() => {
    if (!currentOrgCode) return;
    const key = `fundir:logo:${currentOrgCode}`;
    try {
      if (brandLogoUrl) sessionStorage.setItem(key, brandLogoUrl);
      else setRememberedLogo(sessionStorage.getItem(key));
    } catch { /* private mode */ }
  }, [currentOrgCode, brandLogoUrl]);
  const orgLogoUrl = brandLogoUrl ?? rememberedLogo ?? bundledLogoFor(currentOrgCode);

  return (
    <OrgProvider name={orgName} code={currentOrgCode}>
    <div className="flex min-h-screen bg-page">
      {paletteOpen && <CommandPalette />}

      {/* ── Mobile backdrop (sub-md only, when drawer is open) ── */}
      {mobileNavOpen && (
        <button
          aria-label="Close navigation"
          onClick={() => setMobileNavOpen(false)}
          className="fixed inset-0 z-40 bg-black/40 md:hidden"
        />
      )}

      {/* ── Sidebar — desktop: always visible; mobile: slide-in drawer ── */}
      <aside
        data-collapsed={collapsed || undefined}
        className={`flex flex-col fixed inset-y-0 left-0 z-50 border-r border-hairline bg-surface transform transition-[transform,width] duration-200 ease-out md:translate-x-0 ${
          mobileNavOpen ? 'translate-x-0' : '-translate-x-full'
        } ${collapsed ? 'w-56 md:w-14' : 'w-56'}`}
      >

        {/* Brand + org */}
        <div className={`${collapsed ? 'px-2 md:px-0' : 'px-4'} pt-4 pb-3 border-b border-hairline`}>
          <div className={`flex items-center gap-2 mb-3 ${collapsed ? 'md:justify-center md:px-0' : ''}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/fundir-mark.png"
              alt="Fundir"
              className="w-7 h-7 object-contain flex-shrink-0"
            />
            <span className={`text-h3 font-semibold tracking-tight text-primary ${collapsed ? 'md:hidden' : ''}`}>Fundir</span>
            <button
              type="button"
              onClick={toggleCollapsed}
              title={collapsed ? 'Expand sidebar  ( [ )' : 'Collapse sidebar  ( [ )'}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              aria-expanded={!collapsed}
              className={`hidden md:flex ml-auto w-7 h-7 rounded-sm items-center justify-center text-tertiary hover:text-primary hover:bg-elevated transition-colors ${collapsed ? 'md:hidden' : ''}`}
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
          </div>
          {collapsed && (
            <button
              type="button"
              onClick={toggleCollapsed}
              title="Expand sidebar  ( [ )"
              aria-label="Expand sidebar"
              className="hidden md:flex mx-auto mb-2 w-9 h-8 rounded-sm items-center justify-center text-tertiary hover:text-primary hover:bg-elevated transition-colors"
            >
              <PanelLeftOpen className="w-4 h-4" />
            </button>
          )}

          {/* Org switcher — two-line treatment, full org name with tooltip,
              dropdown only for admins with multiple orgs. */}
          <div className="relative" ref={orgMenuRef}>
            <button
              onClick={() => isAdmin && availableOrgs.length > 1 && setOrgMenuOpen(o => !o)}
              title={orgName}
              className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-sm transition-colors text-left ${collapsed ? 'md:justify-center md:px-0' : ''} ${
                isAdmin && availableOrgs.length > 1 ? 'cursor-pointer hover:bg-elevated' : 'cursor-default'
              }`}
            >
              {orgLogoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={orgLogoUrl}
                  alt={orgName}
                  data-org-logo=""
                  className="w-6 h-6 rounded-sm bg-surface object-contain flex-shrink-0"
                />
              ) : (
                <div className="w-6 h-6 rounded-sm flex items-center justify-center bg-elevated text-secondary text-[10px] font-semibold flex-shrink-0">
                  {initials}
                </div>
              )}
              <span className={`text-[12px] font-medium text-secondary leading-tight flex-1 line-clamp-2 break-words ${collapsed ? 'md:hidden' : ''}`}>
                {orgName}
              </span>
              {isAdmin && availableOrgs.length > 1 && (
                <ChevronDown className={`w-3 h-3 flex-shrink-0 text-tertiary transition-transform ${orgMenuOpen ? 'rotate-180' : ''} ${collapsed ? 'md:hidden' : ''}`} />
              )}
            </button>

            {/* Admin org dropdown */}
            {orgMenuOpen && availableOrgs.length > 1 && (
              <div className={`absolute top-full left-0 mt-1 rounded-sm overflow-hidden border border-hairline bg-surface z-50 ${collapsed ? 'md:left-full md:ml-2 md:w-60' : 'right-0'}`}
                style={{ boxShadow: 'var(--shadow-overlay)' }}>
                <p className="px-3 pt-2 pb-1 text-eyebrow text-tertiary">Switch organization</p>
                {availableOrgs.map(org => (
                  <button
                    key={org.id}
                    onClick={() => handleOrgSwitch(org.org_code)}
                    disabled={switching}
                    className="w-full flex items-center gap-2 px-3 py-2 text-left transition-colors hover:bg-elevated disabled:opacity-50"
                  >
                    {(() => {
                      const itemLogo = bundledLogoFor(org.org_code);
                      return itemLogo ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={itemLogo}
                          alt={org.name}
                          className="w-5 h-5 rounded-sm bg-surface object-contain flex-shrink-0"
                        />
                      ) : (
                        <div className="w-5 h-5 rounded-sm flex items-center justify-center bg-elevated text-secondary text-[9px] font-semibold flex-shrink-0">
                          {org.name.split(' ').slice(0, 2).map(w => w[0]).join('').toUpperCase()}
                        </div>
                      );
                    })()}
                    <span className="text-caption text-primary truncate flex-1">{org.name}</span>
                    {org.org_code === currentOrgCode && (
                      <Check className="w-3 h-3 text-accent flex-shrink-0" />
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>

          {isAdmin && !collapsed && (
            <p className="mt-1 px-2 text-eyebrow text-tertiary">Admin view</p>
          )}
        </div>

        {/* Main nav — three labelled groups. Labels hide in the rail (a hairline
            keeps the grouping legible); the title attribute keeps them a hover away. */}
        <nav className={`flex-1 py-2 overflow-y-auto ${collapsed ? 'px-3 md:px-2' : 'px-3'}`}>
          {NAV_GROUPS.map((group, gi) => {
            const items = group.items.filter(item => !item.adminOnly || isAdmin);
            if (items.length === 0) return null;
            return (
              <div key={group.label} className={gi > 0 ? `mt-2 pt-2 border-t border-hairline ${collapsed ? 'md:mt-1 md:pt-1' : ''}` : ''}>
                <p className={`fd-eyebrow px-3 pt-2 pb-1.5 text-tertiary ${collapsed ? 'md:hidden' : ''}`} style={{ fontSize: 11.5 }}>{group.label}</p>
                {items.map(({ href, label, icon: Icon }) => {
                  const active = isActive(href);
                  return (
                    <IntentLink key={href} href={href} current={active} title={collapsed ? label : undefined} aria-current={active ? 'page' : undefined}
                      className={`shell-nav-item flex items-center gap-2.5 py-[7px] text-[13px] mb-0.5 ${collapsed ? 'pl-3 pr-2 md:justify-center md:px-0' : 'pl-3 pr-2'} ${active ? 'shell-nav-active' : ''}`}>
                      <Icon className="shell-nav-icon w-4 h-4 flex-shrink-0" />
                      <span className={collapsed ? 'md:hidden' : ''}>{label}</span>
                    </IntentLink>
                  );
                })}
              </div>
            );
          })}
        </nav>

        {/* Footer */}
        <div className={`py-3 border-t border-hairline ${collapsed ? 'px-3 md:px-2' : 'px-3'}`}>
          {isAdmin && (
            <Link href="/admin" title={collapsed ? 'Admin Console' : undefined}
              className={`shell-nav-item flex items-center gap-2.5 py-[7px] text-caption mb-0.5 ${collapsed ? 'pl-3 pr-2 md:justify-center md:px-0' : 'pl-3 pr-2'}`}>
              <Shield className="shell-nav-icon w-4 h-4 flex-shrink-0" />
              <span className={collapsed ? 'md:hidden' : ''}>Admin Console</span>
            </Link>
          )}
          {userEmail && !collapsed && (
            <p className="px-3 py-1 text-eyebrow text-tertiary truncate">{userEmail}</p>
          )}
          {/* Theme toggle removed from the UI during the beta (light only). The theme
              tokens, toggleTheme() and the data-theme plumbing stay in place; set
              SHOW_THEME_TOGGLE to bring the button back. */}
          {SHOW_THEME_TOGGLE && (
            <button onClick={toggleTheme} title={collapsed ? (theme === 'dark' ? 'Light mode' : 'Dark mode') : undefined}
              className={`shell-nav-item w-full flex items-center gap-2.5 py-[7px] text-[13px] mb-0.5 ${collapsed ? 'pl-3 pr-2 md:justify-center md:px-0' : 'pl-3 pr-2'}`}>
              {theme === 'dark'
                ? <><Sun className="shell-nav-icon w-4 h-4 flex-shrink-0" /><span className={collapsed ? 'md:hidden' : ''}>Light mode</span></>
                : <><Moon className="shell-nav-icon w-4 h-4 flex-shrink-0" /><span className={collapsed ? 'md:hidden' : ''}>Dark mode</span></>
              }
            </button>
          )}
          <button onClick={handleSignOut} title={collapsed ? 'Sign out' : undefined}
            className={`shell-nav-item w-full flex items-center gap-2.5 py-[7px] text-[13px] ${collapsed ? 'pl-3 pr-2 md:justify-center md:px-0' : 'pl-3 pr-2'}`}>
            <LogOut className="shell-nav-icon w-4 h-4 flex-shrink-0" />
            <span className={collapsed ? 'md:hidden' : ''}>Sign out</span>
          </button>
        </div>
      </aside>

      {/* ── Content area — offset by the sidebar width on desktop; full width on mobile ── */}
      <div className={`flex-1 min-w-0 flex flex-col min-h-screen w-full transition-[margin] duration-200 ease-out ${collapsed ? 'md:ml-14' : 'md:ml-56'}`}>
        {/* Top bar — quiet, hairline-bottom, grid-aligned. */}
        <header className="sticky top-0 z-40 h-12 flex items-center px-4 md:px-6 gap-3 md:gap-4 bg-surface border-b border-hairline">
          {/* Mobile hamburger — opens the sidebar drawer */}
          <button
            onClick={() => setMobileNavOpen(o => !o)}
            aria-label={mobileNavOpen ? 'Close navigation' : 'Open navigation'}
            className="md:hidden w-8 h-8 -ml-1 rounded-sm flex items-center justify-center text-primary hover:bg-elevated transition-colors"
          >
            {mobileNavOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
          <div className="flex-1 min-w-0">
            <CommandPaletteTrigger onClick={() => setPaletteOpen(true)} />
          </div>
          {userEmail && orgId && (
            <TeamButton
              onClick={() => setTeamOpen(o => !o)}
              userEmail={userEmail}
            />
          )}
          <UserMenu
            userEmail={userEmail}
            userName={userName}
            userAvatar={userAvatar}
            userRole={userRole}
            orgName={orgName}
            onSignOut={handleSignOut}
          />
        </header>

        <main className="flex-1 bg-page pb-16">
          {children}
        </main>
      </div>

      {/* Team panel — fixed overlay, available on every page */}
      {userEmail && orgId && (
        <TeamPanel
          userEmail={userEmail}
          orgId={orgId}
          open={teamOpen}
          onClose={() => setTeamOpen(false)}
        />
      )}

      {/* AI grant strategist — fixed overlay, available on every page */}
      <AiAdvisor orgCode={currentOrgCode} orgId={orgId} orgName={orgName} />
    </div>
    </OrgProvider>
  );
}

/**
 * The loading state for every signed-in page (used by each route's
 * loading.tsx). Shows the shell the user was just looking at, with a content
 * skeleton, the moment a link is clicked; the real page replaces it as soon as
 * the server answers. On a first visit there is no previous shell yet, so a
 * neutral placeholder with the same proportions is shown instead.
 */
export function AppShellLoading() {
  const shell = useSyncExternalStore(subscribeShell, () => lastShell, () => null);
  if (!shell) return <ShellPlaceholder />;
  // No orgId: the team panel and its background requests wait for the real page.
  return <AppShell {...shell} orgId={undefined}><PageSkeleton /></AppShell>;
}

function Bar({ w, h = 12, className = '' }: { w: number | string; h?: number; className?: string }) {
  return <span aria-hidden className={`block rounded-sm bg-elevated motion-safe:animate-pulse ${className}`} style={{ width: w, height: h }} />;
}

function PageSkeleton() {
  return (
    <div className="px-6 md:px-8 py-6" role="status" aria-live="polite">
      <span className="sr-only">Loading…</span>
      <Bar w={140} h={10} className="mb-4" />
      <Bar w={260} h={30} className="mb-4" />
      <Bar w="min(560px, 90%)" className="mb-2" />
      <Bar w="min(420px, 70%)" className="mb-7" />
      <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))' }}>
        {[0, 1, 2].map(i => (
          <div key={i} className="bg-surface border border-hairline rounded-md p-5">
            <Bar w="45%" className="mb-4" />
            <Bar w="90%" className="mb-2.5" />
            <Bar w="75%" className="mb-2.5" />
            <Bar w="60%" />
          </div>
        ))}
      </div>
      <div className="bg-surface border border-hairline rounded-md p-5 mt-4">
        <Bar w="30%" className="mb-5" />
        {[0, 1, 2, 3, 4].map(i => <Bar key={i} w={`${92 - i * 6}%`} className="mb-3.5" />)}
      </div>
    </div>
  );
}

function ShellPlaceholder() {
  return (
    <div className="flex min-h-screen bg-page">
      <aside aria-hidden className="hidden md:flex flex-col fixed inset-y-0 left-0 w-56 border-r border-hairline bg-surface px-4 pt-4">
        <div className="flex items-center gap-2 mb-6">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/fundir-mark.png" alt="" className="w-7 h-7 object-contain" />
          <span className="text-h3 font-semibold tracking-tight text-primary">Fundir</span>
        </div>
        {[70, 55, 62, 48, 66, 52, 58, 44].map((w, i) => <Bar key={i} w={`${w}%`} className="mb-4" />)}
      </aside>
      <div className="flex-1 min-w-0 flex flex-col min-h-screen w-full md:ml-56">
        <div className="h-12 bg-surface border-b border-hairline" />
        <PageSkeleton />
      </div>
    </div>
  );
}
