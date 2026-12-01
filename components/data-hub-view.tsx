'use client';

// Data Hub — React port of the Claude Design "Data hub" template, wired to real
// data end to end:
//   • Collections / documents / sizes come from the shared OneDrive folder.
//   • "Fundir" status is the REAL index state (cyc_context_chunks), not a guess.
//   • The "Reading now" queue tracks an actual upload → extract → embed request;
//     when it resolves, the chips show how many passages were really indexed.
//   • The consent checkbox genuinely controls whether the file is read.
// The metric-submission surface (site directors' workbook entries) is preserved
// as its own section so nothing the org depends on is lost.

import { StrategyResources } from '@/components/strategy-resources';
import { InstrumentlCard } from '@/components/instrumentl-card';
import { CultivationCard } from '@/components/cultivation-card';
import { GrantCalendarCard } from '@/components/grant-calendar-card';
import { PastFundersCard } from '@/components/past-funders-card';
import { GrantReportCard } from '@/components/grant-report-card';
import { BoardRosterCard } from '@/components/board-roster-card';
import { BoardSurveyCard } from '@/components/board-survey-card';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { queryTerms, scoreName, highlightRuns } from '@/lib/data-hub-search';
import {
  Search, SlidersHorizontal, Upload, UploadCloud, X, MoreVertical, FileText,
  Table2, Landmark, Users, BarChart3, AlertCircle, Loader2, Check, Plus, ExternalLink, Sparkles,
} from 'lucide-react';

const SERIF = 'var(--font-display)';

interface HubDoc {
  id: string; name: string; size: number;
  webUrl: string | null; modified: string | null; modifiedBy: string | null;
  /** Sub-folder inside Documents, when staff filed it one level down. */
  folder?: string | null;
}
interface HubRow {
  submitted: string; submittedBy: string; site: string;
  period: string; metric: string; value: string; notes: string;
}
interface QueueItem {
  id: string; name: string; pct: number; stage: string;
  signals: string[]; failed?: boolean;
}

/** One document the search found inside, as /api/data-hub/search returns it. */
export interface DocSearchHit {
  docId: string; docName: string; score: number; passages: number; allTerms: boolean;
  snippets: Array<{ chunkIx: number | null; snippet: string }>;
}
export interface DocSearchResponse { documents: DocSearchHit[]; unavailable?: boolean; error?: string }
type CollectionKey = 'outcome' | 'financial' | 'narrative' | 'board';

/**
 * Lets /lab render the Data Hub on specimen data without Microsoft 365 or the
 * database. Production never passes it, so the page talks to the real routes.
 */
export interface DataHubDemo {
  state: Record<string, unknown>;
  search: (q: string, mode: 'words' | 'meaning') => Promise<DocSearchResponse>;
}

async function searchInside(q: string, mode: 'words' | 'meaning', signal: AbortSignal, demo?: DataHubDemo): Promise<DocSearchResponse> {
  if (demo) return demo.search(q, mode);
  const res = await fetch(`/api/data-hub/search?q=${encodeURIComponent(q)}${mode === 'meaning' ? '&mode=meaning' : ''}`, { signal });
  const body = await res.json().catch(() => ({})) as DocSearchResponse;
  if (!res.ok) throw new Error(body.error || 'Search is unavailable right now');
  return body;
}

const PAGE_SIZE = 25;

const METRICS = [
  'Enrollment', 'Average daily attendance %', 'Youth served',
  'Program sessions delivered', 'Parent & family engagement events',
  'Meals served', 'Staff count', 'Other…',
];

const STAGES = ['Uploading', 'Extracting text', 'Reading', 'Updating profile', 'Indexed'];

// ── Collection classification ───────────────────────────────────────────────
// Collections are derived from the file name, its sub-folder (if staff filed
// it under e.g. "Financials" in SharePoint) and its type — no folder structure
// is required. Keyword match wins; otherwise spreadsheets read as outcome data
// and prose as narrative, which keeps every file in exactly one bucket
// (counts always sum to the real total).
const COLLECTIONS = [
  { key: 'outcome',   label: 'Outcome data',            icon: BarChart3, color: 'var(--accent)', tint: 'rgba(101,154,128,.14)',
    re: /outcome|metric|attendance|enroll|participant|impact|program data|youth served|demographic/i },
  { key: 'financial', label: 'Financials & audits',     icon: Landmark,  color: '#5B7383',       tint: 'rgba(91,115,131,.14)',
    re: /financ|audit|990|budget|statement|balance|expense|revenue|irs|p&l|cash flow/i },
  { key: 'narrative', label: 'Narratives & boilerplate', icon: FileText,  color: '#9C7A2A',      tint: 'rgba(156,122,42,.14)',
    re: /narrative|boilerplate|proposal|loi|letter|case for|story|about us|program description/i },
  { key: 'board',     label: 'Board & governance',      icon: Users,     color: '#0C6B5A',       tint: 'rgba(12,107,90,.12)',
    re: /board|governance|bylaw|roster|minutes|policy|conflict of interest|trustee/i },
] as const;

const ext = (n: string) => n.toLowerCase().slice(n.lastIndexOf('.') + 1);

// A fiscal-year tag ("FY27 …") is on almost everything the tenant files, so it only
// counts when no real keyword matched — otherwise "FY27 Board list" reads as
// a financial. Board & governance is checked first for the same reason.
const FISCAL_YEAR = /(?<![a-z])fy\s?'?\d{2}(?!\d)/i;
const CHECK_ORDER: Array<typeof COLLECTIONS[number]['key']> = ['board', 'financial', 'outcome', 'narrative'];
function collectionOf(d: Pick<HubDoc, 'name' | 'folder'>): typeof COLLECTIONS[number]['key'] {
  const { name } = d;
  const haystack = d.folder ? `${d.folder}/${name}` : name;
  for (const key of CHECK_ORDER) {
    const c = COLLECTIONS.find(x => x.key === key)!;
    if (c.re.test(haystack)) return key;
  }
  if (FISCAL_YEAR.test(haystack)) return 'financial';
  return ['xlsx', 'xls', 'csv', 'tsv'].includes(ext(name)) ? 'outcome' : 'narrative';
}

function fmtSize(bytes: number): string {
  if (!bytes) return '—';
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(2)} GB`;
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1e3))} KB`;
}

function fmtWhen(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const day = new Date(d); day.setHours(0, 0, 0, 0);
  const diff = Math.round((today.getTime() - day.getTime()) / 86400000);
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  if (diff === 0) return `Today, ${time}`;
  if (diff === 1) return `Yesterday, ${time}`;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function currentMonth() {
  const d = new Date();
  return `${d.toLocaleString('en-US', { month: 'long' })} ${d.getFullYear()}`;
}

export function DataHubView({ orgName, userEmail, demo }: { orgName: string; userEmail: string; demo?: DataHubDemo }) {
  const [docs, setDocs]           = useState<HubDoc[]>([]);
  const [rows, setRows]           = useState<HubRow[]>([]);
  const [indexedIds, setIndexed]  = useState<Set<string>>(new Set());
  const [corpus, setCorpus]       = useState({ documents: 0, chunks: 0 });
  const [docsUrl, setDocsUrl]     = useState<string | null>(null);
  const [workbookUrl, setWbUrl]   = useState<string | null>(null);
  const [connected, setConnected] = useState<boolean | null>(null);
  const [location, setLocation]   = useState<{ kind: 'sharepoint' | 'personal'; label: string; webUrl: string | null } | null>(null);
  const [loading, setLoading]     = useState(true);
  const [error, setError]         = useState('');
  const [query, setQuery]         = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  // Filters apply to search results and to the documents table alike.
  const [colFilter, setColFilter] = useState<CollectionKey | null>(null);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const filterRef = useRef<HTMLDivElement>(null);
  const [shown, setShown]         = useState(PAGE_SIZE);
  const [allNames, setAllNames]   = useState(false);
  const [allInside, setAllInside] = useState(false);

  // Search inside the documents. Results are kept with the query they answer,
  // so "still searching" is derived (key differs) rather than set by hand, and a
  // slow answer to an old query can never overwrite a newer one.
  const terms = useMemo(() => queryTerms(query), [query]);
  const termsKey = terms.join(' ');
  const [inside, setInside]   = useState<{ key: string; docs: DocSearchHit[]; error?: string } | null>(null);
  const [related, setRelated] = useState<{ key: string; docs: DocSearchHit[] } | null>(null);
  useEffect(() => {
    if (!termsKey) return;
    const ctrl = new AbortController();
    const q = query;
    const t = setTimeout(async () => {
      try {
        const words = await searchInside(q, 'words', ctrl.signal, demo);
        if (ctrl.signal.aborted) return;
        setInside({ key: termsKey, docs: words.documents ?? [] });
        // When few documents hold every word, also look for passages on the same topic.
        if ((words.documents ?? []).filter(d => d.allTerms).length < 3 && q.trim().length >= 3) {
          const meaning = await searchInside(q, 'meaning', ctrl.signal, demo).catch(() => ({ documents: [] as DocSearchHit[] }));
          if (ctrl.signal.aborted) return;
          const seen = new Set((words.documents ?? []).map(d => d.docId));
          setRelated({ key: termsKey, docs: (meaning.documents ?? []).filter(d => !seen.has(d.docId)) });
        } else {
          setRelated({ key: termsKey, docs: [] });
        }
      } catch (e) {
        if (ctrl.signal.aborted) return;
        setInside({ key: termsKey, docs: [], error: e instanceof Error ? e.message : 'Search is unavailable right now' });
        setRelated({ key: termsKey, docs: [] });
      }
    }, 280);
    return () => { clearTimeout(t); ctrl.abort(); };
    // `query` is read through termsKey: re-running on spacing or punctuation alone would just repeat the search.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [termsKey, demo]);

  // "/" jumps to the search box from anywhere on the page; Escape clears it.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const el = e.target as HTMLElement;
      const typing = el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable;
      if (e.key === '/' && !typing && !e.metaKey && !e.ctrlKey) { e.preventDefault(); searchRef.current?.focus(); }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Close the filter menu on an outside click.
  useEffect(() => {
    if (!filterOpen) return;
    function onDown(e: MouseEvent) { if (filterRef.current && !filterRef.current.contains(e.target as Node)) setFilterOpen(false); }
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [filterOpen]);

  const [queue, setQueue]         = useState<QueueItem[]>([]);
  const [reading, setReading]     = useState<null | { done: number; left: number | null }>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [consent, setConsent]     = useState(true);
  const fileRef = useRef<HTMLInputElement>(null);

  // Reading the folder from Microsoft 365 takes a moment, so the last copy this
  // tab saw is shown at once and refreshed in the background ("Updating…").
  // sessionStorage: per tab, cleared when the tab closes, never sent anywhere.
  const cacheKey = `fundir-hub-state:${orgName}`;
  const [stale, setStale] = useState(false);
  const applyState = useCallback((res: Record<string, never>) => {
    setConnected(!!res.connected);
    setDocs(res.documents ?? []);
    setRows(res.rows ?? []);
    setIndexed(new Set<string>(res.indexedDocIds ?? []));
    setCorpus(res.corpus ?? { documents: 0, chunks: 0 });
    setDocsUrl(res.docsUrl ?? null);
    setWbUrl(res.workbookUrl ?? null);
    setLocation(res.location ?? null);
  }, []);

  const load = useCallback(async (fromCache = false) => {
    if (fromCache && !demo) {
      let cached: Record<string, never> | null = null;
      try { const raw = sessionStorage.getItem(cacheKey); cached = raw ? JSON.parse(raw) : null; } catch { cached = null; }
      if (cached?.connected) {
        await Promise.resolve();
        applyState(cached);
        setStale(true);
        setLoading(false);
      }
    }
    try {
      const res = demo ? demo.state as Record<string, never> : await fetch('/api/data-hub/state').then(r => r.json());
      if (res.error) throw new Error(res.error);
      applyState(res);
      setError('');
      if (!demo && res.connected) {
        try {
          const raw = JSON.stringify(res);
          if (raw.length < 2_000_000) sessionStorage.setItem(cacheKey, raw);
        } catch { /* storage full or blocked: the page still works, just without the instant copy */ }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the data hub');
    } finally {
      setLoading(false);
      setStale(false);
    }
  }, [demo, cacheKey, applyState]);

  useEffect(() => { load(true); }, [load]);

  // ── Upload + live indexing ────────────────────────────────────────────────
  async function uploadFiles(files: File[]) {
    setUploadOpen(false);
    for (const file of files.slice(0, 6)) {
      const id = `${file.name}:${Date.now()}:${Math.random()}`;
      setQueue(q => [...q, { id, name: file.name, pct: 4, stage: STAGES[0], signals: [] }]);

      // Advance the visible stages while the request is genuinely in flight.
      // It never reaches 100% on its own — only the real response completes it.
      const tick = setInterval(() => {
        setQueue(q => q.map(f => {
          if (f.id !== id) return f;
          const pct = Math.min(92, f.pct + 2 + Math.random() * 3);
          return { ...f, pct, stage: STAGES[Math.min(STAGES.length - 2, Math.floor(pct / 24))] };
        }));
      }, 180);

      try {
        const form = new FormData();
        form.append('file', file);
        form.append('index', consent ? 'true' : 'false');
        const res = await fetch('/api/data-hub/documents', { method: 'POST', body: form });
        const body = await res.json();
        clearInterval(tick);
        if (!res.ok) throw new Error(body?.error || 'Upload failed');

        const chunks: number = body.indexed ?? 0;
        const signals = chunks > 0
          ? [`${chunks} passage${chunks === 1 ? '' : 's'} indexed`, fmtSize(file.size), ext(file.name).toUpperCase()]
          : [body.skipped === 'not indexed by request' ? 'Stored, not read' : 'No text found', fmtSize(file.size)];
        setQueue(q => q.map(f => f.id === id
          ? { ...f, pct: 100, stage: chunks > 0 ? 'Indexed' : 'Stored', signals, failed: chunks === 0 }
          : f));
        await load();
      } catch (e) {
        clearInterval(tick);
        setQueue(q => q.map(f => f.id === id
          ? { ...f, pct: 100, stage: 'Failed', failed: true, signals: [e instanceof Error ? e.message : 'Upload failed'] }
          : f));
      }
      // Let the finished row linger briefly, then clear it.
      setTimeout(() => setQueue(q => q.filter(f => f.id !== id)), 6000);
    }
  }

  const passesFilters = (d: HubDoc) =>
    (!colFilter || collectionOf(d) === colFilter) && (!unreadOnly || !indexedIds.has(d.id));
  const tableDocs = docs.filter(passesFilters);
  const visible = tableDocs.slice(0, shown);
  const docById = new Map(docs.map(d => [d.id, d] as const));

  const searching = termsKey.length > 0;
  const nameHits = searching
    ? docs
        .map(d => ({ d, s: scoreName({ name: d.name, folder: d.folder, collection: COLLECTIONS.find(c => c.key === collectionOf(d))!.label }, terms, query) }))
        .filter(x => x.s > 0 && passesFilters(x.d))
        .sort((a, b) => b.s - a.s || (b.d.modified ?? '').localeCompare(a.d.modified ?? ''))
        .map(x => x.d)
    : [];
  const insideLoading = searching && inside?.key !== termsKey;
  const insideError = !insideLoading && inside?.key === termsKey ? inside.error : undefined;
  // A hit for a document that is no longer in the folder (deleted since it was
  // read) is dropped; one filtered out by the collection filter is too.
  const insideHits = !insideLoading && inside?.key === termsKey
    ? inside.docs.filter(h => { const d = docById.get(h.docId); return !d || passesFilters(d); }).filter(h => docById.has(h.docId) || docs.length === 0)
    : [];
  const relatedLoading = searching && !insideLoading && !insideError && inside!.docs.filter(d => d.allTerms).length < 3 && query.trim().length >= 3 && related?.key !== termsKey;
  const relatedHits = !relatedLoading && related?.key === termsKey
    ? related.docs.filter(h => { const d = docById.get(h.docId); return !!d && passesFilters(d); })
    : [];
  const filterCount = (colFilter ? 1 : 0) + (unreadOnly ? 1 : 0);
  const clearSearch = () => { setQuery(''); setAllNames(false); setAllInside(false); };

  const counts = COLLECTIONS.map(c => {
    const mine = docs.filter(d => collectionOf(d) === c.key);
    return { ...c, files: mine.length, bytes: mine.reduce((s, d) => s + (d.size || 0), 0) };
  });

  const totalBytes = docs.reduce((s, d) => s + (d.size || 0), 0);
  const notIndexed = docs.filter(d => !indexedIds.has(d.id)).length;

  // Files dropped straight into SharePoint never pass through the upload
  // route, so nothing has read them; this reads them in batches until none
  // are left, refreshing the table after each batch.
  const readUnread = useCallback(async () => {
    setReading({ done: 0, left: null });
    let done = 0;
    try {
      for (let i = 0; i < 12; i++) {
        const res = await fetch('/api/data-hub/reindex', { method: 'POST' }).then(r => r.json());
        if (res.error) throw new Error(res.error);
        done += Number(res.indexed ?? 0);
        setReading({ done, left: Number(res.remaining ?? 0) });
        await load();
        if (!res.remaining) break;
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not read the documents');
    } finally {
      setReading(null);
    }
  }, [load]);
  const sites   = new Set(rows.map(r => r.site).filter(Boolean));
  const periods = new Set(rows.map(r => r.period).filter(Boolean));
  const thisMonth = rows.filter(r => r.period === currentMonth()).length;

  const gaps: string[] = [];
  if (notIndexed > 0) gaps.push(`${notIndexed} document${notIndexed === 1 ? '' : 's'} not yet read by Fundir`);
  if (thisMonth === 0) gaps.push(`No metric entries for ${currentMonth()} yet`);
  for (const c of counts) if (c.files === 0) gaps.push(`No files in ${c.label}`);

  if (connected === false) {
    // The two workbook imports write to Fundir's own tables, so they work before
    // (and without) Microsoft 365. Only document storage needs the connection.
    return (
      <div className="px-6 md:px-8 py-10 max-w-3xl mx-auto space-y-5">
        <div>
          <p className="fd-eyebrow text-tertiary mb-2.5">{orgName}</p>
          <h1 style={{ fontFamily: SERIF, fontWeight: 400, fontSize: 'clamp(1.9rem,3vw,2.5rem)', lineHeight: 1.04, letterSpacing: '-.018em', margin: 0 }}>Data hub</h1>
          <p className="mt-2.5 text-[13.5px] leading-relaxed text-secondary max-w-[62ch]">Refresh the spreadsheets Fundir runs on here. Nothing is written until you have seen what would change.</p>
        </div>
        <GrantReportCard />
        <InstrumentlCard />
        <CultivationCard />
        <GrantCalendarCard />
        <BoardRosterCard />
        <BoardSurveyCard />
        <PastFundersCard />
        <div className="bg-surface border border-hairline rounded-md p-8 text-center">
          <UploadCloud className="w-8 h-8 text-tertiary mx-auto mb-4" />
          <h2 className="text-[17px] font-semibold text-primary mb-2">Document storage needs Microsoft 365</h2>
          <p className="text-[13px] text-secondary mb-5">
            Narratives, financials and board documents are stored in your organization’s shared SharePoint / OneDrive folder. The imports above work without it.
          </p>
          <a href="/settings" className="inline-flex items-center gap-2 h-9 px-4 rounded-md bg-accent text-white text-[13px] font-semibold">
            Connect in Settings
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="dh-root">
      <style>{CSS}</style>
      <main className="px-6 md:px-[26px] pt-6 pb-10">

        {/* ── Header ── */}
        <div className="flex items-end justify-between gap-7 flex-wrap mb-5">
          <div>
            <p className="fd-eyebrow text-tertiary mb-2.5">{orgName}</p>
            <h1 style={{ fontFamily: SERIF, fontWeight: 400, fontSize: 'clamp(1.9rem,3vw,2.5rem)', lineHeight: 1.04, letterSpacing: '-.018em', margin: 0 }}>
              Data hub
            </h1>
            <p className="mt-2.5 text-[13.5px] leading-relaxed text-secondary max-w-[62ch]">
              Everything the organization has written, in one place. Fundir reads each file as it arrives
              and adds what it finds to the {orgName} profile.
            </p>
          </div>
          <button
            onClick={() => setUploadOpen(true)}
            className="inline-flex items-center gap-2 h-10 px-4 rounded-md bg-accent text-white text-[12.5px] font-medium hover:bg-accent-hover transition-colors"
          >
            <Upload className="w-3.5 h-3.5" />
            Upload files
          </button>
        </div>

        {/* ── Toolbar ── */}
        <div className="flex items-center gap-2.5 mb-5 flex-wrap">
          <label className="flex-1 min-w-[min(100%,300px)] max-w-[520px] flex items-center gap-2.5 bg-surface border border-hairline rounded-md px-3 h-[38px] focus-within:border-[var(--accent)] transition-colors">
            {insideLoading || relatedLoading
              ? <Loader2 className="w-3.5 h-3.5 text-tertiary flex-none animate-spin" aria-hidden />
              : <Search className="w-3.5 h-3.5 text-tertiary flex-none" aria-hidden />}
            <input
              ref={searchRef}
              id="dh-search"
              type="search"
              value={query}
              onChange={e => { setQuery(e.target.value); setAllNames(false); setAllInside(false); }}
              onKeyDown={e => { if (e.key === 'Escape') { clearSearch(); (e.target as HTMLInputElement).blur(); } }}
              placeholder="Search names and contents"
              aria-label="Search documents by name or content"
              aria-controls="dh-results"
              autoComplete="off"
              className="flex-1 min-w-0 border-none bg-transparent text-[13px] text-primary h-full [&::-webkit-search-cancel-button]:hidden"
              // The box's border carries the focus state; a second ring inside it is noise.
              style={{ outline: 'none' }}
            />
            {query
              ? <button type="button" onClick={() => { clearSearch(); searchRef.current?.focus(); }} aria-label="Clear search" className="text-tertiary hover:text-primary flex-none"><X className="w-3.5 h-3.5" /></button>
              : <kbd className="font-mono text-[10.5px] text-tertiary border border-hairline rounded-xs px-1.5 leading-[18px] flex-none" title="Press / to search">/</kbd>}
          </label>
          <div ref={filterRef} className="relative">
            <button type="button" onClick={() => setFilterOpen(o => !o)} aria-expanded={filterOpen} aria-haspopup="true"
              className={`inline-flex items-center gap-2 h-[38px] px-3.5 rounded-md border text-[12.5px] transition-colors ${filterCount ? 'border-[var(--accent)] text-accent bg-[var(--accent-tint)]' : 'border-hairline bg-surface text-secondary hover:bg-elevated'}`}>
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Filter{filterCount ? ` · ${filterCount}` : ''}
            </button>
            {filterOpen && (
              <div role="menu" className="absolute left-0 top-[42px] z-30 w-[260px] bg-surface border border-hairline rounded-md p-1.5" style={{ boxShadow: 'var(--shadow-overlay)', animation: 'fd-fade .15s ease' }}>
                <p className="fd-eyebrow text-tertiary px-2 pt-1.5 pb-1">Collection</p>
                {[{ key: null as CollectionKey | null, label: 'All collections' }, ...COLLECTIONS.map(c => ({ key: c.key as CollectionKey | null, label: c.label }))].map(o => (
                  <button key={o.label} type="button" role="menuitemradio" aria-checked={colFilter === o.key}
                    onClick={() => { setColFilter(o.key); setShown(PAGE_SIZE); }}
                    className="w-full flex items-center gap-2 px-2 py-1.5 rounded-sm text-left text-[12.5px] text-primary hover:bg-elevated">
                    <span className="flex-1">{o.label}</span>
                    {colFilter === o.key && <Check className="w-3.5 h-3.5 text-accent" />}
                  </button>
                ))}
                <div className="h-px bg-[var(--border-hairline)] my-1.5" />
                <button type="button" role="menuitemcheckbox" aria-checked={unreadOnly}
                  onClick={() => { setUnreadOnly(u => !u); setShown(PAGE_SIZE); }}
                  className="w-full flex items-center gap-2 px-2 py-1.5 rounded-sm text-left text-[12.5px] text-primary hover:bg-elevated">
                  <span className="flex-1">Only documents Fundir hasn’t read</span>
                  {unreadOnly && <Check className="w-3.5 h-3.5 text-accent" />}
                </button>
                {filterCount > 0 && (
                  <button type="button" onClick={() => { setColFilter(null); setUnreadOnly(false); setFilterOpen(false); }}
                    className="w-full px-2 py-1.5 mt-1 rounded-sm text-left text-[12px] text-accent hover:bg-elevated">Clear filters</button>
                )}
              </div>
            )}
          </div>
          {colFilter && (
            <button type="button" onClick={() => setColFilter(null)} className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border border-hairline bg-surface text-[12px] text-secondary hover:text-primary">
              {COLLECTIONS.find(c => c.key === colFilter)!.label}<X className="w-3 h-3" aria-label="Remove filter" />
            </button>
          )}
          {unreadOnly && (
            <button type="button" onClick={() => setUnreadOnly(false)} className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md border border-hairline bg-surface text-[12px] text-secondary hover:text-primary">
              Not read yet<X className="w-3 h-3" aria-label="Remove filter" />
            </button>
          )}
          <span className="flex-1" />
          <span className="fd-eyebrow text-tertiary whitespace-nowrap">Shared with everyone at {orgName}</span>
          {location && (
            <span
              title={location.kind === 'sharepoint'
                ? `These files live in ${location.label}, owned by ${orgName} — not in any one person's account.`
                : `These files live in the OneDrive of the person who connected Microsoft 365. Reconnect once SharePoint access is granted to move them to a library ${orgName} owns.`}
              className="fd-eyebrow whitespace-nowrap px-2 py-1 rounded-md border border-hairline"
              style={{
                color: location.kind === 'sharepoint' ? 'var(--accent)' : 'var(--text-tertiary)',
                background: location.kind === 'sharepoint' ? 'var(--accent-tint)' : 'transparent',
              }}
            >
              {location.kind === 'sharepoint' ? location.label : 'Personal OneDrive'}
            </span>
          )}
        </div>

        {error && (
          <div className="mb-5 px-4 py-3 rounded-md border border-hairline bg-surface text-[12.5px] text-critical">{error}</div>
        )}

        {/* ── Search results: shown right under the box, not down the page ── */}
        {searching && (
          <section id="dh-results" aria-live="polite" aria-label={`Search results for ${query}`}
            className="mb-5 bg-surface border border-hairline rounded-md overflow-hidden" style={{ animation: 'fd-fade .2s ease' }}>
            <div className="flex items-center gap-3 px-5 py-3.5 border-b border-hairline flex-wrap">
              <h2 className="text-[15px] font-semibold text-primary min-w-0 truncate">Results for “{query.trim()}”</h2>
              <span className="font-mono text-[11px] text-tertiary tabular-nums whitespace-nowrap">
                {nameHits.length} by name{insideLoading ? ' · searching inside…' : ` · ${insideHits.length} inside`}
              </span>
              <span className="flex-1" />
              <button type="button" onClick={clearSearch} className="fd-eyebrow text-accent whitespace-nowrap">Clear search</button>
            </div>

            {loading ? (
              <p className="px-5 py-6 text-[12.5px] text-tertiary"><Loader2 className="w-4 h-4 animate-spin inline mr-2" />Loading documents…</p>
            ) : (
              <>
                {/* File names */}
                <ResultGroup title="File names" count={nameHits.length}>
                  {nameHits.length === 0
                    ? <p className="px-5 pb-3 text-[12.5px] text-tertiary">No file names contain every word.</p>
                    : (allNames ? nameHits : nameHits.slice(0, 6)).map(d => (
                        <DocRow key={d.id} d={d} terms={terms} indexed={indexedIds.has(d.id)} />
                      ))}
                  {nameHits.length > 6 && (
                    <button type="button" onClick={() => setAllNames(v => !v)} className="mx-5 mb-3 fd-eyebrow text-accent">
                      {allNames ? 'Show fewer' : `Show all ${nameHits.length}`}
                    </button>
                  )}
                </ResultGroup>

                {/* Inside documents */}
                <ResultGroup title="Inside documents" count={insideLoading ? null : insideHits.length}>
                  {insideLoading && <p className="px-5 pb-3 text-[12.5px] text-tertiary"><Loader2 className="w-3.5 h-3.5 animate-spin inline mr-2" />Searching the text Fundir has read…</p>}
                  {insideError && <p className="px-5 pb-3 text-[12.5px] text-critical">{insideError}. File-name results above still work.</p>}
                  {!insideLoading && !insideError && insideHits.length === 0 && (
                    <p className="px-5 pb-3 text-[12.5px] text-tertiary">No passage contains these words.</p>
                  )}
                  {(allInside ? insideHits : insideHits.slice(0, 6)).map(h => (
                    <InsideRow key={h.docId} h={h} d={docById.get(h.docId)} terms={terms} />
                  ))}
                  {insideHits.length > 6 && (
                    <button type="button" onClick={() => setAllInside(v => !v)} className="mx-5 mb-3 fd-eyebrow text-accent">
                      {allInside ? 'Show fewer' : `Show all ${insideHits.length}`}
                    </button>
                  )}
                </ResultGroup>

                {/* Related by meaning, only when the exact words found little */}
                {(relatedLoading || relatedHits.length > 0) && (
                  <ResultGroup title="Related passages" count={relatedLoading ? null : relatedHits.length}
                    note="About the same topic, without your exact words">
                    {relatedLoading && <p className="px-5 pb-3 text-[12.5px] text-tertiary"><Loader2 className="w-3.5 h-3.5 animate-spin inline mr-2" />Looking for passages on the same topic…</p>}
                    {relatedHits.map(h => <InsideRow key={h.docId} h={h} d={docById.get(h.docId)} terms={terms} related />)}
                  </ResultGroup>
                )}

                {/* Nothing anywhere */}
                {!insideLoading && !relatedLoading && nameHits.length === 0 && insideHits.length === 0 && relatedHits.length === 0 && !insideError && (
                  <div className="px-5 pb-4 text-[12.5px] text-secondary">
                    Nothing matches “{query.trim()}”{filterCount ? ' with the current filters' : ''}. Try fewer words or a shorter word: <i className="not-italic font-mono">attend</i> also finds <i className="not-italic font-mono">attendance</i>.
                    {filterCount > 0 && <> <button type="button" onClick={() => { setColFilter(null); setUnreadOnly(false); }} className="text-accent">Clear filters</button></>}
                  </div>
                )}

                {/* Coverage: content search only reaches documents Fundir has read */}
                {notIndexed > 0 && (
                  <div className="flex items-center gap-3 px-5 py-3 border-t border-hairline bg-page flex-wrap">
                    <AlertCircle className="w-3.5 h-3.5 flex-none" style={{ color: '#9C7A2A' }} />
                    <span className="text-[12.5px] text-secondary flex-1 min-w-[220px]">
                      {notIndexed} document{notIndexed === 1 ? '' : 's'} {notIndexed === 1 ? 'hasn’t' : 'haven’t'} been read yet, so {notIndexed === 1 ? 'its' : 'their'} contents can’t be searched. Names still can.
                    </span>
                    <button type="button" onClick={readUnread} disabled={reading !== null}
                      className="inline-flex items-center gap-2 h-7 px-3 rounded-md border border-hairline bg-surface text-[12px] text-primary hover:bg-elevated disabled:opacity-60">
                      {reading ? <Loader2 className="w-3 h-3 animate-spin" /> : null}
                      {reading ? `Reading… ${reading.done} done` : `Read ${notIndexed === 1 ? 'it' : 'them'} now`}
                    </button>
                  </div>
                )}
              </>
            )}
          </section>
        )}

        <div data-hub-cols className="grid gap-5 items-start" style={{ gridTemplateColumns: 'minmax(0,1fr) 344px' }}>
          <div className="min-w-0 flex flex-col gap-5">

            {/* ── Collections ── */}
            <div>
              <div className="flex items-baseline justify-between gap-3 mb-3">
                <h2 className="text-[17px] font-semibold text-primary">Collections</h2>
                {docsUrl && (
                  <a href={docsUrl} target="_blank" rel="noopener noreferrer" className="fd-eyebrow text-accent no-underline">Open folder</a>
                )}
              </div>
              <div className="bg-surface border border-hairline rounded-md overflow-hidden">
                {counts.map(c => (
                  <button type="button" key={c.key} onClick={() => { setColFilter(f => (f === c.key ? null : c.key)); setShown(PAGE_SIZE); }}
                    aria-pressed={colFilter === c.key} title={colFilter === c.key ? 'Show every collection' : `Show only ${c.label}`}
                    className={`w-full text-left flex items-center gap-3 px-4 py-2.5 border-b border-hairline last:border-b-0 transition-colors ${colFilter === c.key ? 'bg-[var(--accent-tint)]' : 'hover:bg-elevated'}`}>
                    <span className="w-7 h-7 rounded-sm flex items-center justify-center flex-none" style={{ background: c.tint }}>
                      <c.icon className="w-3.5 h-3.5" style={{ color: c.color }} />
                    </span>
                    <b className="flex-1 min-w-0 truncate text-[13px] font-medium tracking-[-.005em] text-primary">{c.label}</b>
                    <span className="font-mono text-[11px] text-secondary tabular-nums whitespace-nowrap">{c.files} file{c.files === 1 ? '' : 's'}</span>
                    <span className="font-mono text-[11px] text-tertiary tabular-nums whitespace-nowrap w-16 text-right">{fmtSize(c.bytes)}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* ── Grant strategy resources: guides + intake forms, embedded ── */}
            <StrategyResources />

            {/* ── Workbook imports: swappable from the app ── */}
            <div>
              <div className="flex items-baseline justify-between gap-3 mb-3">
                <div>
                  <h2 className="text-[17px] font-semibold text-primary">Workbook imports</h2>
                  <p className="text-[12px] text-tertiary mt-1">Swap the tracker exports, the board roster, survey answers and donor records Fundir reads from. Each shows what would change before it writes.</p>
                </div>
              </div>
              <div className="flex flex-col gap-3">
                <GrantReportCard />
                <InstrumentlCard />
                <CultivationCard />
                <GrantCalendarCard />
                <BoardRosterCard />
                <BoardSurveyCard />
                <PastFundersCard />
              </div>
            </div>

            {/* ── Reading now (real upload + indexing) ── */}
            {queue.length > 0 && (
              <div className="bg-surface border border-hairline rounded-md overflow-hidden" style={{ animation: 'fd-fade .3s ease' }}>
                <div className="flex items-center gap-2.5 px-[18px] py-3.5 border-b border-hairline">
                  <i className="w-[5px] h-[5px] rounded-full bg-accent flex-none" style={{ animation: 'fd-pulse 1.6s ease-in-out infinite' }} />
                  <span className="fd-eyebrow text-secondary">Reading now</span>
                  <span className="flex-1" />
                  <span className="font-mono text-[10px] text-tertiary">
                    {queue.filter(f => f.pct < 100).length
                      ? `${queue.filter(f => f.pct < 100).length} of ${queue.length} in progress`
                      : 'Profile updated'}
                  </span>
                </div>
                {queue.map(f => (
                  <div key={f.id} className="px-[18px] py-3.5 border-b border-hairline last:border-b-0">
                    <div className="flex items-center gap-3 mb-2.5">
                      <span className="w-[26px] h-[26px] rounded-md bg-elevated flex items-center justify-center flex-none">
                        <FileText className="w-3 h-3 text-tertiary" />
                      </span>
                      <b className="text-[13px] font-medium text-primary min-w-0 truncate">{f.name}</b>
                      <span className="flex-1" />
                      <span className={`font-mono text-[10.5px] whitespace-nowrap ${f.failed ? 'text-warning' : 'text-secondary'}`}>{f.stage}</span>
                    </div>
                    <div className="h-[3px] rounded-sm bg-elevated overflow-hidden">
                      <i className="block h-full rounded-sm transition-[width] duration-200"
                         style={{ width: `${f.pct}%`, background: f.failed ? 'var(--warning)' : 'var(--accent)' }} />
                    </div>
                    {f.signals.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mt-2.5">
                        {f.signals.map((s, i) => (
                          <span key={i} className="font-mono text-[11.5px] text-accent border rounded-xs px-[7px] py-[3px]"
                                style={{ borderColor: 'rgba(12,107,90,.24)', animation: 'fd-fade .3s ease' }}>{s}</span>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* ── Recent documents ── */}
            <div className="bg-surface border border-hairline rounded-md pt-[18px] pb-1">
              <div className="flex items-baseline justify-between gap-3 px-5 pb-3.5">
                <div>
                  <h2 className="text-[17px] font-semibold text-primary">Documents</h2>
                  <p className="text-[12px] text-tertiary mt-1">
                    Newest first{colFilter ? ` · ${COLLECTIONS.find(c => c.key === colFilter)!.label}` : ', across every collection'}{unreadOnly ? ' · not read yet' : ''}
                  </p>
                </div>
                <span className="fd-eyebrow text-tertiary whitespace-nowrap tabular-nums inline-flex items-center gap-2">
                  {stale && <span className="inline-flex items-center gap-1 normal-case tracking-normal"><Loader2 className="w-3 h-3 animate-spin" />Updating…</span>}
                  {Math.min(visible.length, tableDocs.length)} of {tableDocs.length}
                </span>
              </div>
              {/* Fixed layout so a long file name truncates instead of widening the page on a phone. */}
              <table className="w-full border-collapse table-fixed">
                <thead>
                  <tr>
                    <Th className="pl-5">Name</Th>
                    <Th hide className="w-[84px]">Size</Th>
                    <Th hide className="w-[150px]">Last modified</Th>
                    <Th className="w-[104px]">Fundir</Th>
                    <Th className="pr-5 text-right w-[72px]">Action</Th>
                  </tr>
                </thead>
                <tbody>
                  {loading && (
                    <tr><td colSpan={5} className="px-5 py-8 text-center text-[12.5px] text-tertiary">
                      <Loader2 className="w-4 h-4 animate-spin inline mr-2" />Loading documents…
                    </td></tr>
                  )}
                  {!loading && visible.length === 0 && (
                    <tr><td colSpan={5} className="px-5 py-8 text-center text-[12.5px] text-tertiary">
                      {docs.length === 0 ? 'No documents yet — upload the first one.' : 'No documents match these filters.'}
                    </td></tr>
                  )}
                  {visible.map(d => {
                    const col = COLLECTIONS.find(c => c.key === collectionOf(d))!;
                    const isIndexed = indexedIds.has(d.id);
                    return (
                      <tr key={d.id} className="hover:bg-elevated transition-colors">
                        <td className="px-5 py-3 border-b border-hairline">
                          <div className="flex items-center gap-3">
                            <span className="w-7 h-7 rounded-md flex items-center justify-center flex-none" style={{ background: col.tint }}>
                              <col.icon className="w-3.5 h-3.5" style={{ color: col.color }} />
                            </span>
                            <span className="min-w-0">
                              <b className="block text-[13px] font-medium tracking-[-.005em] text-primary truncate">{d.name}</b>
                              <i className="not-italic text-[12px] text-tertiary">{d.folder ? `${d.folder} · ` : ''}{col.label}</i>
                            </span>
                          </div>
                        </td>
                        <td data-hub-hidecol className="px-3 py-3 border-b border-hairline font-mono text-[11.5px] text-secondary tabular-nums">{fmtSize(d.size)}</td>
                        <td data-hub-hidecol className="px-3 py-3 border-b border-hairline text-[12.5px] text-secondary whitespace-nowrap">{fmtWhen(d.modified)}</td>
                        <td className="px-3 py-3 border-b border-hairline">
                          <span className={`fd-eyebrow inline-flex items-center gap-1.5 whitespace-nowrap ${isIndexed ? 'text-accent' : 'text-tertiary'}`}>
                            <span className="w-1.5 h-1.5 rounded-full" style={{ background: isIndexed ? 'var(--accent)' : 'var(--border-hairline)' }} />
                            {isIndexed ? 'Indexed' : 'Not read'}
                          </span>
                        </td>
                        <td className="px-5 py-3 border-b border-hairline text-right">
                          {d.webUrl && (
                            <a href={d.webUrl} target="_blank" rel="noopener noreferrer" title="Open in OneDrive"
                               className="inline-flex text-tertiary hover:text-accent transition-colors">
                              <ExternalLink className="w-[15px] h-[15px]" />
                            </a>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {tableDocs.length > visible.length && (
                <div className="flex items-center gap-3 px-5 py-3">
                  <button type="button" onClick={() => setShown(n => n + PAGE_SIZE)} className="h-8 px-3.5 rounded-md border border-hairline bg-surface text-[12.5px] text-primary hover:bg-elevated">
                    Show {Math.min(PAGE_SIZE, tableDocs.length - visible.length)} more
                  </button>
                  <button type="button" onClick={() => setShown(tableDocs.length)} className="fd-eyebrow text-accent">Show all {tableDocs.length}</button>
                </div>
              )}
            </div>

            {/* ── Metric entry (preserved workbook submission) ── */}
            <MetricForm onSaved={load} workbookUrl={workbookUrl} rows={rows} userEmail={userEmail} />
          </div>

          {/* ── Rail ── */}
          <div data-hub-rail className="sticky top-[68px] flex flex-col gap-5 min-w-0">

            <div className="bg-surface border border-hairline rounded-md p-[18px]">
              <div className="flex items-center gap-2.5 mb-1.5">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/fundir-mark.png" alt="" className="w-5 h-5 object-contain flex-none" />
                <span className="fd-eyebrow text-secondary">{orgName} profile</span>
                <span className="flex-1" />
                <span className="fd-eyebrow text-accent">Live</span>
              </div>
              <p className="mt-0 mb-4 text-[12.5px] leading-relaxed text-tertiary">
                What Fundir has learned from the corpus. Every grant answer and metric suggestion draws on this.
              </p>
              <div className="flex flex-col gap-px border border-hairline rounded-md overflow-hidden mb-3.5" style={{ background: 'var(--border-hairline)' }}>
                <RailStat label="Documents read"   value={corpus.documents} />
                <RailStat label="Passages indexed" value={corpus.chunks} />
                <RailStat label="Metric entries"   value={rows.length} />
                <RailStat label="Sites reporting"  value={sites.size} />
                <RailStat label="Periods covered"  value={periods.size} />
              </div>
              <a href="/org" className="fd-eyebrow text-accent no-underline">Open full profile →</a>
            </div>

            <div className="bg-surface border border-hairline rounded-md p-[18px]">
              <div className="flex items-center gap-2.5 mb-1.5">
                <AlertCircle className="w-[15px] h-[15px] flex-none" style={{ color: '#9C7A2A' }} />
                <span className="fd-eyebrow text-secondary">Gaps worth filling</span>
              </div>
              <p className="mt-0 mb-3.5 text-[12.5px] leading-relaxed text-tertiary">
                {gaps.length ? 'Worth closing so the corpus can answer more.' : 'Nothing obvious — the corpus looks current.'}
              </p>
              <div className="flex flex-col gap-2.5">
                {gaps.map((g, i) => (
                  <div key={i} className="flex gap-2.5">
                    <i className="w-1 h-1 rounded-full flex-none mt-[6px]" style={{ background: '#9C7A2A' }} />
                    <span className="text-[12.5px] leading-[1.55] text-primary">{g}</span>
                  </div>
                ))}
              </div>
              {notIndexed > 0 && (
                <button type="button" onClick={readUnread} disabled={reading !== null}
                  className="mt-3.5 inline-flex items-center gap-2 h-8 px-3.5 rounded-md bg-accent text-white text-[12.5px] font-medium disabled:opacity-60">
                  {reading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                  {reading ? `Reading… ${reading.done} done${reading.left != null ? `, ${reading.left} left` : ''}` : `Read ${notIndexed === 1 ? 'it' : `all ${notIndexed}`} now`}
                </button>
              )}
            </div>

            <div className="bg-surface border border-hairline rounded-md p-[18px]">
              <span className="fd-eyebrow text-secondary block mb-3">Storage</span>
              <div className="flex items-baseline gap-2 mb-1">
                <b className="font-mono text-[20px] font-semibold tabular-nums text-primary">{fmtSize(totalBytes)}</b>
                <span className="font-mono text-[10px] text-tertiary tabular-nums">across {docs.length} file{docs.length === 1 ? '' : 's'}</span>
              </div>
              <p className="text-[11.5px] text-tertiary">In the shared OneDrive folder.</p>
            </div>
          </div>
        </div>
      </main>

      {/* ── Upload modal ── */}
      {uploadOpen && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center p-6">
          <button aria-label="Close" onClick={() => setUploadOpen(false)}
                  className="absolute inset-0 bg-black/40 backdrop-blur-[3px]" style={{ animation: 'fd-fade .22s ease' }} />
          <div role="dialog" aria-modal="true" aria-label="Upload files"
               className="relative w-full max-w-[540px] bg-surface border border-hairline rounded-md max-h-[calc(100vh-48px)] overflow-y-auto"
               style={{ boxShadow: '0 24px 60px rgba(16,25,23,.20)', animation: 'fd-rise .26s cubic-bezier(.2,.8,.3,1)' }}>
            <div className="flex items-start justify-between gap-4 px-[22px] pt-5">
              <div>
                <h2 style={{ fontFamily: SERIF, fontWeight: 400, fontSize: '1.6rem', lineHeight: 1.1, letterSpacing: '-.015em', margin: '0 0 6px' }}>
                  Add to the data hub
                </h2>
                <p className="m-0 text-[13px] leading-relaxed text-secondary">
                  Fundir reads each file on arrival and adds what it finds to the {orgName} profile.
                </p>
              </div>
              <button onClick={() => setUploadOpen(false)} aria-label="Close"
                      className="w-[30px] h-[30px] flex-none rounded-md border border-hairline bg-surface text-secondary flex items-center justify-center hover:bg-elevated transition-colors">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="px-[22px] pt-4 pb-[22px]">
              <label
                onDragOver={e => e.preventDefault()}
                onDrop={e => { e.preventDefault(); const f = [...e.dataTransfer.files]; if (f.length) uploadFiles(f); }}
                className="block border border-dashed rounded-md px-5 py-[30px] text-center cursor-pointer bg-page"
                style={{ borderColor: 'var(--border-hairline)' }}
              >
                <input ref={fileRef} type="file" multiple className="hidden"
                       onChange={e => { const f = [...(e.target.files || [])]; if (f.length) uploadFiles(f); e.target.value = ''; }} />
                <UploadCloud className="w-[22px] h-[22px] text-tertiary mx-auto" />
                <b className="block text-[13.5px] font-medium text-primary mt-2.5 mb-1">Drop files here, or choose from your computer</b>
                <span className="text-[12px] text-tertiary">Word, Excel, PDF, CSV · up to 4 MB each</span>
              </label>

              <label className="flex items-start gap-2.5 mt-4 cursor-pointer">
                <input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)}
                       className="w-[15px] h-[15px] mt-0.5 flex-none" style={{ accentColor: '#0C6B5A' }} />
                <span className="text-[12.5px] leading-[1.55] text-secondary">
                  Let Fundir read these files and update the {orgName} profile. Nothing is shared outside the organization.
                  {!consent && <em className="not-italic text-tertiary"> — the file will be stored but not read.</em>}
                </span>
              </label>

              <div className="flex items-center gap-2.5 mt-5">
                <span className="flex-1" />
                <button onClick={() => setUploadOpen(false)}
                        className="h-[38px] px-4 rounded-md border border-hairline bg-surface text-primary text-[12.5px] hover:bg-elevated transition-colors">
                  Cancel
                </button>
                <button onClick={() => fileRef.current?.click()}
                        className="h-[38px] px-[18px] rounded-md bg-accent text-white text-[12.5px] font-medium hover:bg-accent-hover transition-colors">
                  Choose files
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Metric submission (preserves the workbook entry flow) ───────────────────

function MetricForm({
  onSaved, workbookUrl, rows, userEmail,
}: { onSaved: () => Promise<void>; workbookUrl: string | null; rows: HubRow[]; userEmail: string }) {
  const [open, setOpen]     = useState(false);
  const [site, setSite]     = useState('');
  const [period, setPeriod] = useState(currentMonth());
  const [metric, setMetric] = useState(METRICS[0]);
  const [custom, setCustom] = useState('');
  const [value, setValue]   = useState('');
  const [notes, setNotes]   = useState('');
  const [busy, setBusy]     = useState(false);
  const [saved, setSaved]   = useState(false);
  const [err, setErr]       = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr('');
    try {
      const res = await fetch('/api/data-hub/rows', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ site, period, metric: metric === 'Other…' ? custom : metric, value, notes }),
      });
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      setValue(''); setNotes(''); setCustom('');
      setSaved(true); setTimeout(() => setSaved(false), 3500);
      await onSaved();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Could not save the entry');
    } finally {
      setBusy(false);
    }
  }

  const input = 'w-full h-9 px-2.5 rounded-md border border-hairline bg-surface text-[13px] text-primary focus:outline-none focus:ring-2 focus:ring-accent/30';

  return (
    <div className="bg-surface border border-hairline rounded-md overflow-hidden">
      <div className="flex items-center gap-3 px-5 py-4 border-b border-hairline">
        <div className="min-w-0 flex-1">
          <h2 className="text-[17px] font-semibold text-primary">Submit a metric</h2>
          <p className="text-[12px] text-tertiary mt-1">
            Goes straight into the shared workbook — visible to everyone, here and in Excel.
          </p>
        </div>
        {workbookUrl && (
          <a href={workbookUrl} target="_blank" rel="noopener noreferrer" className="fd-eyebrow text-accent no-underline whitespace-nowrap">Open workbook</a>
        )}
        <button onClick={() => setOpen(o => !o)}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-hairline bg-surface text-[12px] font-semibold text-primary hover:bg-elevated transition-colors flex-none">
          <Plus className="w-3.5 h-3.5" />
          {open ? 'Close' : 'New entry'}
        </button>
      </div>

      {open && (
        <form onSubmit={submit} className="p-5 grid gap-3" style={{ gridTemplateColumns: 'repeat(2,minmax(0,1fr))' }}>
          <label className="block"><span className="block fd-eyebrow text-tertiary mb-1.5">Site</span>
            <input required value={site} onChange={e => setSite(e.target.value)} placeholder="e.g. Elliott Donnelley" className={input} /></label>
          <label className="block"><span className="block fd-eyebrow text-tertiary mb-1.5">Period</span>
            <input value={period} onChange={e => setPeriod(e.target.value)} className={input} /></label>
          <label className="block"><span className="block fd-eyebrow text-tertiary mb-1.5">Metric</span>
            <select value={metric} onChange={e => setMetric(e.target.value)} className={input}>
              {METRICS.map(m => <option key={m}>{m}</option>)}
            </select></label>
          <label className="block"><span className="block fd-eyebrow text-tertiary mb-1.5">Value</span>
            <input required value={value} onChange={e => setValue(e.target.value)} placeholder="e.g. 128" className={input} /></label>
          {metric === 'Other…' && (
            <label className="block col-span-2"><span className="block fd-eyebrow text-tertiary mb-1.5">Metric name</span>
              <input required value={custom} onChange={e => setCustom(e.target.value)} className={input} /></label>
          )}
          <label className="block col-span-2"><span className="block fd-eyebrow text-tertiary mb-1.5">Notes</span>
            <input value={notes} onChange={e => setNotes(e.target.value)} placeholder="Optional context" className={input} /></label>
          <div className="col-span-2 flex items-center gap-3">
            {err && <span className="text-[12px] text-critical">{err}</span>}
            {saved && <span className="text-[12px] text-accent inline-flex items-center gap-1.5"><Check className="w-3.5 h-3.5" />Saved to the workbook</span>}
            <span className="flex-1" />
            <span className="text-[11px] text-tertiary truncate">as {userEmail}</span>
            <button type="submit" disabled={busy}
                    className="inline-flex items-center gap-1.5 h-9 px-4 rounded-md bg-accent text-white text-[12.5px] font-semibold hover:bg-accent-hover transition-colors disabled:opacity-50">
              {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {busy ? 'Saving…' : 'Add entry'}
            </button>
          </div>
        </form>
      )}

      {rows.length > 0 && (
        <div className="px-5 pb-4 pt-1">
          <p className="fd-eyebrow text-tertiary mb-2">Latest entries</p>
          <div className="flex flex-col gap-1.5">
            {rows.slice(0, 4).map((r, i) => (
              <div key={i} className="flex items-baseline gap-3 text-[12.5px]">
                <span className="font-mono text-[10.5px] text-tertiary tabular-nums w-[74px] flex-none truncate">{r.period}</span>
                <span className="text-primary truncate flex-1 min-w-0">{r.site} · {r.metric}</span>
                <span className="font-mono font-semibold text-primary tabular-nums">{r.value}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ── Local primitives ────────────────────────────────────────────────────────

function Highlight({ text, terms }: { text: string; terms: string[] }) {
  return (
    <>
      {highlightRuns(text, terms).map((r, i) => r.hit
        ? <mark key={i} className="rounded-[2px] px-[1px] text-primary" style={{ background: 'rgba(12,107,90,.16)' }}>{r.text}</mark>
        : <span key={i}>{r.text}</span>)}
    </>
  );
}

function ResultGroup({ title, count, note, children }: { title: string; count: number | null; note?: string; children: React.ReactNode }) {
  return (
    <div className="pt-3 border-b border-hairline last:border-b-0">
      <div className="flex items-baseline gap-2 px-5 pb-2">
        <span className="fd-eyebrow text-secondary">{title}</span>
        {count !== null && <span className="font-mono text-[10.5px] text-tertiary tabular-nums">{count}</span>}
        {note && <span className="text-[11.5px] text-tertiary">· {note}</span>}
      </div>
      {children}
    </div>
  );
}

function DocIcon({ d }: { d?: Pick<HubDoc, 'name' | 'folder'> }) {
  const col = COLLECTIONS.find(c => c.key === (d ? collectionOf(d) : 'narrative'))!;
  return (
    <span className="w-7 h-7 rounded-md flex items-center justify-center flex-none" style={{ background: col.tint }}>
      <col.icon className="w-3.5 h-3.5" style={{ color: col.color }} />
    </span>
  );
}

function OpenLink({ href }: { href: string | null | undefined }) {
  if (!href) return null;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" title="Open in OneDrive" aria-label="Open in OneDrive"
       className="inline-flex text-tertiary hover:text-accent transition-colors flex-none">
      <ExternalLink className="w-[15px] h-[15px]" />
    </a>
  );
}

function DocRow({ d, terms, indexed }: { d: HubDoc; terms: string[]; indexed: boolean }) {
  const col = COLLECTIONS.find(c => c.key === collectionOf(d))!;
  return (
    <div className="flex items-center gap-3 px-5 py-2.5 hover:bg-elevated transition-colors">
      <DocIcon d={d} />
      <span className="min-w-0 flex-1">
        <b className="block text-[13px] font-medium text-primary truncate"><Highlight text={d.name} terms={terms} /></b>
        <i className="not-italic text-[12px] text-tertiary">
          {d.folder ? <><Highlight text={d.folder} terms={terms} /> · </> : ''}{col.label} · {fmtWhen(d.modified)}
        </i>
      </span>
      <span className={`fd-eyebrow hidden sm:inline-flex items-center gap-1.5 whitespace-nowrap ${indexed ? 'text-accent' : 'text-tertiary'}`}>
        <span className="w-1.5 h-1.5 rounded-full" style={{ background: indexed ? 'var(--accent)' : 'var(--border-hairline)' }} />
        {indexed ? 'Indexed' : 'Not read'}
      </span>
      <OpenLink href={d.webUrl} />
    </div>
  );
}

function InsideRow({ h, d, terms, related }: { h: DocSearchHit; d?: HubDoc; terms: string[]; related?: boolean }) {
  return (
    <div className="flex items-start gap-3 px-5 py-2.5 hover:bg-elevated transition-colors">
      <DocIcon d={d ?? { name: h.docName, folder: null }} />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2 min-w-0">
          <b className="text-[13px] font-medium text-primary truncate">{d?.name ?? h.docName}</b>
          <span className="font-mono text-[10.5px] text-tertiary whitespace-nowrap tabular-nums">
            {related ? <><Sparkles className="w-3 h-3 inline -mt-px mr-1" />related</> : `${h.passages} passage${h.passages === 1 ? '' : 's'}${h.allTerms ? '' : ' · some words'}`}
          </span>
        </span>
        {h.snippets.map((s, i) => (
          <span key={i} className="block mt-1 text-[12.5px] leading-[1.55] text-secondary" style={{ overflowWrap: 'anywhere' }}>
            <Highlight text={s.snippet} terms={terms} />
          </span>
        ))}
      </span>
      <OpenLink href={d?.webUrl} />
    </div>
  );
}

function RailStat({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-center justify-between gap-3 px-3 py-2.5 bg-surface">
      <span className="text-[12.5px] text-primary">{label}</span>
      <b className="font-mono text-[12px] font-medium tabular-nums text-primary">{value}</b>
    </div>
  );
}

function Th({ children, hide, className = '' }: { children: React.ReactNode; hide?: boolean; className?: string }) {
  return (
    <th
      {...(hide ? { 'data-hub-hidecol': '' } : {})}
      className={`fd-eyebrow text-tertiary text-left font-medium px-3 py-2 border-t border-b border-hairline ${className}`}
    >
      {children}
    </th>
  );
}

const CSS = `
.dh-root{font-family:var(--font-sans)}
@keyframes fd-pulse{0%,100%{opacity:1}50%{opacity:.3}}
@keyframes fd-fade{from{opacity:0}to{opacity:1}}
@keyframes fd-rise{from{opacity:0;transform:translateY(10px) scale(.99)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){.dh-root *{animation-duration:.01ms!important}}
@media (max-width:1240px){.dh-root [data-hub-cols]{grid-template-columns:minmax(0,1fr)!important}.dh-root [data-hub-rail]{position:static!important}}
@media (max-width:900px){.dh-root [data-hub-hidecol]{display:none!important}}
`;
