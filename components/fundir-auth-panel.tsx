'use client';

/* ==================================================================
   FundirAuthPanel: sign in / create account (presentational).

   Same paper, header, type and glyph mark as the home page
   (public/landing-v2) and the request-access page, so moving between
   the three feels like one site. The artwork is GlyphMark, which also
   shows progress: it fills with ink while `submitting` or
   `busyProvider` is set.

   Purely presentational: it owns email/password field state, but all
   auth goes through the callbacks (onProvider / onSubmit / onForgot),
   which app/login/page.tsx wires to the EXISTING Supabase client. No
   second auth client is introduced. error / notice / submitting /
   busyProvider are passed in.

   Type comes from the tokens in globals.css (--font-sans,
   --font-display, --font-mono), loaded once in app/layout.tsx.
================================================================== */

import { useId, useState } from 'react';
import { GlyphMark } from '@/components/glyph-mark';

const SAGE = '#659A80';
const PAPER = '#F7F8F7';
const INK = '#101917';
const BODY = '#4C5B55';
const MUTED = '#64726C';
const ACCENT = '#0C6B5A';
const RULE = '#CFD7D3';
const ERR = '#A64B42';

/* Traced from the supplied logo file — do not redraw. */
const MARK_PATH =
  'M169.6 296.9C137.7 292.2 108.4 277.8 85.7 255.5C63.0 233.2 48.1 204.5 42.6 172.8L41.9 169.0L80.0 169.0C115.9 169.0 118.1 169.1 117.6 170.8C116.8 173.5 105.0 235.2 105.0 236.7C105.0 238.6 143.8 238.6 144.5 236.8C144.8 236.1 147.7 221.3 151.0 204.0C154.4 186.7 157.3 171.7 157.6 170.8C158.1 169.1 160.1 169.0 181.8 169.0C206.8 169.0 211.5 168.4 219.8 164.1C229.6 159.1 238.7 145.7 239.8 134.9L240.3 130.0L120.1 130.0L0.0 130.0L0.0 118.0L0.0 106.0L23.6 105.8L47.1 105.5L50.9 95.9C62.5 66.3 81.8 42.4 107.7 25.3C129.5 11.0 153.0 3.0 178.4 1.1C212.4 -1.4 244.5 7.1 273.1 26.2C284.4 33.7 304.2 53.1 311.6 64.0C331.3 92.9 340.1 125.1 337.9 160.0C334.7 210.8 303.8 257.8 258.4 281.2C243.0 289.2 225.9 294.6 208.7 296.9C199.6 298.2 178.2 298.1 169.6 296.9ZM169.2 110.0C169.6 107.5 170.2 104.5 170.5 103.2L171.0 101.0L205.5 101.0L240.0 101.0L240.0 108.1C240.0 114.0 240.3 115.1 241.5 114.6C242.3 114.3 255.8 106.7 271.5 97.7C292.0 85.9 299.7 81.0 298.8 80.3C296.8 78.8 243.7 48.2 241.7 47.4C240.2 46.9 240.0 47.6 240.0 53.9L240.0 61.0L189.3 61.2L138.6 61.5L134.4 83.0C132.1 94.8 129.8 106.9 129.5 109.8L128.8 115.0L148.6 114.8L168.4 114.5L169.2 110.0Z';

function FundirMark({ height }: { height: number }) {
  return (
    <svg height={height} viewBox="0 0 339 298" style={{ width: (339 / 298) * height, display: 'block', flex: 'none' }} aria-hidden="true">
      <path fillRule="evenodd" fill={SAGE} d={MARK_PATH} />
    </svg>
  );
}

function GoogleG() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
      <path fill="#FBBC05" d="M5.84 14.09A6.6 6.6 0 0 1 5.49 12c0-.73.13-1.43.35-2.09V7.07H2.18A11 11 0 0 0 1 12c0 1.78.43 3.45 1.18 4.93l3.66-2.84z" />
      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84C6.71 7.31 9.14 5.38 12 5.38z" />
    </svg>
  );
}

function EyeIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12s-3.5 6.5-9.5 6.5S2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}
function EyeOffIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 3l18 18" />
      <path d="M10.6 10.6a2 2 0 0 0 2.8 2.8" />
      <path d="M9.9 5.7A10.5 10.5 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17.6 17.6 0 0 1-2.9 3.7" />
      <path d="M6.3 6.3A17 17 0 0 0 2.5 12s3.5 6.5 9.5 6.5a9.6 9.6 0 0 0 3.7-.7" />
    </svg>
  );
}
function MicrosoftSquares() {
  return (
    <svg width="17" height="17" viewBox="0 0 23 23" aria-hidden="true">
      <rect x="1" y="1" width="10" height="10" fill="#F25022" />
      <rect x="12" y="1" width="10" height="10" fill="#7FBA00" />
      <rect x="1" y="12" width="10" height="10" fill="#00A4EF" />
      <rect x="12" y="12" width="10" height="10" fill="#FFB900" />
    </svg>
  );
}

const CSS = `
.fa-root{min-height:100dvh;display:flex;flex-direction:column;background:${PAPER};color:${INK};font-family:var(--font-sans);font-size:15px;line-height:1.6;overflow-x:clip}
.fa-root *{box-sizing:border-box}
.fa-root :focus-visible{outline:2px solid ${ACCENT};outline-offset:3px;border-radius:3px}

/* the same bar and header as the home page */
.fa-bar{flex:none;height:34px;background:${INK};color:#EDF2EF;display:flex;align-items:center;justify-content:center;gap:20px;font-size:12.5px;line-height:1;padding:0 16px;white-space:nowrap}
.fa-bar>span:first-child{display:flex;align-items:center;gap:7px}
.fa-bar i{width:6px;height:6px;border-radius:50%;background:${SAGE};flex:none}
.fa-bar a{color:inherit;text-decoration:underline;text-underline-offset:3px;text-decoration-color:rgba(230,235,232,.45)}
.fa-bar a:hover{color:#9ED6BA}
.fa-bar>span:last-child{color:#A6BCB0}
.fa-root .fa-bar :focus-visible{outline-color:#9ED6BA}
.fa-head{flex:none;height:64px;padding:0 40px;display:flex;align-items:center;justify-content:space-between}
.fa-brand{display:flex;align-items:center;gap:10px;color:inherit;text-decoration:none}
.fa-brand span{font-size:16px;font-weight:600;letter-spacing:-.01em;line-height:1}
.fa-back{display:inline-flex;align-items:center;gap:8px;background:none;border:0;padding:8px 0;cursor:pointer;font:inherit;font-size:14px;color:${INK};opacity:.78;transition:opacity .15s}
.fa-back:hover{opacity:1}

.fa-main{flex:1;width:100%;max-width:1320px;margin:0 auto;padding:24px 40px 56px;display:grid;grid-template-columns:minmax(0,420px) minmax(0,1fr);gap:clamp(40px,7vw,112px);align-items:center}
.fa-title{font-family:var(--font-display);font-weight:400;font-size:clamp(2.6rem,4.6vw,4rem);line-height:1.02;letter-spacing:-.02em;margin:0}
.fa-lede{margin:16px 0 30px;font-size:15px;line-height:1.7;color:${BODY};text-wrap:balance}
.fa-art{position:relative;height:min(74vh,680px);min-height:360px}
.fa-art canvas{position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none}

.fa-msg{margin:0 0 20px;padding-left:14px;border-left:2px solid currentColor;font-size:14.5px;line-height:1.5}
.fa-msg.err{color:${ERR}}
.fa-msg.ok{color:${ACCENT}}

.fa-sso{display:grid;gap:10px}
.fa-provider{display:flex;align-items:center;justify-content:center;gap:11px;width:100%;height:50px;background:#fff;border:1px solid ${RULE};border-radius:999px;cursor:pointer;font:inherit;font-weight:500;color:${INK};transition:border-color .15s,background .15s}
.fa-provider:hover:not(:disabled){border-color:${SAGE}}
.fa-root .fa-provider:focus-visible,.fa-root .fa-submit:focus-visible{border-radius:999px}
.fa-provider:disabled{cursor:default}
.fa-provider:disabled:not([aria-busy=true]){opacity:.5}
.fa-provider[aria-busy=true]{border-color:${ACCENT};color:${ACCENT}}

.fa-or{display:flex;align-items:center;gap:14px;margin:24px 0 20px;color:${MUTED};font-size:13.5px;line-height:1}
.fa-or::before,.fa-or::after{content:'';flex:1;height:1px;background:${RULE}}

.fa-label{display:block;font-size:14px;font-weight:500;line-height:1.3;margin-bottom:7px}
.fa-field{display:block;width:100%;height:48px;background:#fff;border:1px solid ${RULE};border-radius:5px;padding:0 14px;font:inherit;font-size:16px;color:${INK};transition:border-color .15s,box-shadow .15s}
.fa-field::placeholder{color:#8B968F}
.fa-root .fa-field:focus{outline:none;border-color:${SAGE};box-shadow:0 0 0 3px rgba(101,154,128,.16);border-radius:5px}
.fa-row{display:flex;align-items:baseline;justify-content:space-between;margin-top:16px}
.fa-pw{position:relative}
.fa-pw .fa-field{padding-right:50px}
.fa-eye{position:absolute;top:0;right:2px;height:48px;width:44px;display:flex;align-items:center;justify-content:center;background:none;border:0;padding:0;color:${MUTED};cursor:pointer}
.fa-eye:hover,.fa-eye[aria-pressed="true"]{color:${INK}}
.fa-root .fa-eye:focus-visible{outline-offset:-6px}
.fa-eye svg{width:18px;height:18px;display:block}

.fa-link{background:none;border:0;padding:0;font:inherit;font-size:14px;font-weight:500;color:${ACCENT};cursor:pointer}
.fa-link:hover{text-decoration:underline;text-underline-offset:3px}
.fa-submit{width:100%;height:50px;margin-top:22px;background:${INK};color:${PAPER};border:0;border-radius:999px;cursor:pointer;font:inherit;font-weight:500;transition:background .2s}
.fa-submit:hover:not(:disabled){background:${ACCENT}}
.fa-submit:disabled{cursor:default;opacity:.6}
.fa-submit[aria-busy=true]{opacity:1;background:${ACCENT}}
.fa-alt{margin:24px 0 0;font-size:14.5px;color:${BODY}}
.fa-alt .fa-link{font-size:inherit}

@media (max-width:900px){
  .fa-main{grid-template-columns:minmax(0,1fr);gap:20px;padding:8px 40px 56px;max-width:540px;align-content:start}
  .fa-art{order:-1;height:clamp(150px,24vh,260px);min-height:0}
  .fa-lede{margin:12px 0 24px}
}
@media (max-width:560px){
  .fa-bar{font-size:12px;gap:14px}.fa-bar .fa-wide{display:none}
  .fa-head{height:58px;padding:0 22px}
  .fa-main{padding:4px 22px 40px}
  .fa-title{font-size:clamp(2.3rem,10.5vw,2.8rem)}
}
@media (max-width:900px) and (max-height:700px){.fa-art{height:112px}}
@media (min-width:901px) and (max-height:760px){.fa-main{padding-top:0;padding-bottom:28px}.fa-title{font-size:2.9rem}.fa-lede{margin:10px 0 20px}.fa-or{margin:18px 0 14px}.fa-row{margin-top:12px}.fa-submit{margin-top:18px}.fa-alt{margin-top:16px}}
@media (prefers-reduced-motion:reduce){.fa-root *{transition:none!important}}
`;

export type AuthProvider = 'microsoft' | 'google';

export interface FundirAuthPanelProps {
  mode?: 'signin' | 'register';
  error?: string;
  notice?: string;
  submitting?: boolean;
  busyProvider?: AuthProvider | null;
  onBack?: () => void;
  onProvider: (p: AuthProvider) => void;
  onSubmit: (v: { email: string; password: string; mode: string }) => void;
  onForgot?: (email: string) => void;
  onSwitchMode?: () => void;
}

export function FundirAuthPanel({
  mode = 'signin', error, notice, submitting = false, busyProvider = null,
  onBack, onProvider, onSubmit, onForgot, onSwitchMode,
}: FundirAuthPanelProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const id = useId();
  const register = mode === 'register';
  const busy = submitting || !!busyProvider;

  return (
    <div className="fa-root">
      <style dangerouslySetInnerHTML={{ __html: CSS }} />

      <header>
        <div className="fa-bar">
          <span><i />In beta testing with <a href="https://chicagoyouthcenters.org" target="_blank" rel="noopener">Chicago Youth Centers<span className="fa-wide"> (CYC)</span></a></span>
          <span>Chicago, IL</span>
        </div>
        <div className="fa-head">
          {/* The home page is static HTML behind a rewrite, so this is a plain link rather than a client-side one. */}
          <a className="fa-brand" href="/" aria-label="Fundir home"><FundirMark height={26} /><span>Fundir</span></a>
          <button className="fa-back" type="button" onClick={onBack}>
            <svg width="15" height="12" viewBox="0 0 17 14" fill="none" aria-hidden="true">
              <path d="M7 1L1 7l6 6M1 7h15" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Back
          </button>
        </div>
      </header>

      <main className="fa-main">
        <div>
          <h1 className="fa-title">{register ? 'Create your account.' : 'Sign in to Fundir.'}</h1>
          <p className="fa-lede">{register ? 'Use your work account, or choose an email and password.' : 'Use your work account, or the email and password you set up.'}</p>

          {error ? <p className="fa-msg err" role="alert">{error}</p> : null}
          {notice ? <p className="fa-msg ok" role="status">{notice}</p> : null}

          <div className="fa-sso">
            <button className="fa-provider" type="button" disabled={busy} aria-busy={busyProvider === 'microsoft'} onClick={() => onProvider('microsoft')}>
              <MicrosoftSquares />
              {busyProvider === 'microsoft' ? 'Opening Microsoft…' : 'Continue with Microsoft'}
            </button>
            <button className="fa-provider" type="button" disabled={busy} aria-busy={busyProvider === 'google'} onClick={() => onProvider('google')}>
              <GoogleG />
              {busyProvider === 'google' ? 'Opening Google…' : 'Continue with Google'}
            </button>
          </div>

          <div className="fa-or">or use your email</div>

          <form noValidate onSubmit={(e) => { e.preventDefault(); if (!busy) onSubmit({ email, password, mode }); }}>
            <label className="fa-label" htmlFor={`${id}-email`}>Email</label>
            <input id={`${id}-email`} name="email" className="fa-field" type="email" autoComplete="email" placeholder="you@organization.org"
              value={email} onChange={(e) => setEmail(e.target.value)} />

            <div className="fa-row">
              <label className="fa-label" htmlFor={`${id}-password`}>Password</label>
              {!register && onForgot ? <button className="fa-link" type="button" onClick={() => onForgot(email)}>Forgot password?</button> : null}
            </div>
            <div className="fa-pw">
              <input id={`${id}-password`} name="password" className="fa-field" type={showPassword ? 'text' : 'password'}
                autoComplete={register ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} />
              <button className="fa-eye" type="button" onClick={() => setShowPassword((v) => !v)} aria-pressed={showPassword}
                aria-label="Show password" title={showPassword ? 'Hide password' : 'Show password'}>
                {showPassword ? <EyeOffIcon /> : <EyeIcon />}
              </button>
            </div>

            <button className="fa-submit" type="submit" disabled={busy} aria-busy={submitting}>
              {submitting ? (register ? 'Creating…' : 'Signing in…') : register ? 'Create account' : 'Sign in'}
            </button>
          </form>

          <p className="fa-alt">
            {register ? 'Already have an account? ' : "Don't have an account? "}
            <button className="fa-link" type="button" onClick={onSwitchMode}>{register ? 'Sign in' : 'Request access'}</button>
          </p>
        </div>

        <div className="fa-art"><GlyphMark busy={busy} /></div>
      </main>
    </div>
  );
}
