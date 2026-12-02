<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# Design and copy style

Applies to every screen, animation, document and line of copy an AI produces for Fundir. Match the live site; the CYC dashboard is the reference.

- **Type.** Inter (`var(--font-sans)`) for interface text. Instrument Serif (`var(--font-display)`) for display headings, like the dashboard greeting. JetBrains Mono (`var(--font-mono)`) only for numbers in tables and KPI values.
- **Sentence case everywhere.** No all-caps labels, eyebrows, taglines or buttons, and no wide letter-spacing. The monospace-capitals "terminal" look reads as generic AI output.
- **Heroes and animations are a token of the organization** (its logo and roots), not a slide: no narration captions, stat callouts or map labels. The logo is the only text.
- **Copy is plain and specific.** Say what something is or does, in the organization's own terms. No slogans, hype, filler or invented taglines.
- Tokens and components are in `DESIGN_SYSTEM.md`. Where it disagrees with the live CSS (`app/globals.css`), the live CSS wins.
