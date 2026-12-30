# Landing page v2

The home page lives in `public/landing-v2/` and is served at `/` by a rewrite in `next.config.ts`. Run `pnpm dev` and open http://localhost:3000 to see it.

## Go back to the old page

In `next.config.ts`, point `/` back at `/landing/index.html`, and do the same for the home-page path in `tests/site-seo.test.ts`. The old page is still in `public/landing/`. Keep that folder either way: the request-access and onboarding pages load files from it.

## What is where

| File | Holds |
| --- | --- |
| `index.html` | All copy, search tags and markup. Edit words here. |
| `css/landing.css` | Colours and type (top of file), layout, breakpoints |
| `js/field.js` | The hero mark, the pointer circle and the four-step scroll story |
| `js/main.js` | Nav, the network figure, relationship map, agent, prospecting pass, footer |
| `fonts/` | Instrument Serif, Inter and JetBrains Mono, self-hosted (SIL Open Font License) |

There is no build step. Unlike v1, this page is not a Claude Design export, so `scripts/build-landing.mjs` does not touch it.

## Real and specimen data

Rows for Joyce, Polk Bros., Field and Lloyd A. Fry are real, from IRS filings via the ProPublica Nonprofit Explorer API (read December 2026):

| Foundation | EIN | Period ending | Grants paid | Total assets, book |
| --- | --- | --- | --- | --- |
| Joyce Foundation | 36-6079185 | Dec 2023 | $59,379,627 | $1,243,336,859 |
| Polk Bros. Foundation | 36-6108293 | Aug 2024 | $24,504,571 | $319,274,988 |
| Field Foundation of Illinois | 36-6059408 | Apr 2024 | $9,799,287 | $47,779,647 |
| Lloyd A. Fry Foundation | 36-6108775 | Jun 2023 | $8,130,543 | $198,005,600 |

Aldergate, Calloway, Merrow, Wrenfield and Harbor Street, and every named person, are specimens and are labelled that way on the page.
