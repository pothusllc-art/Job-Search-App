# Job Search App

Subscription job search web app: direct-source jobs, lanes, wildcard search, fit scoring and bulk apply.

- Requirements: 
- Technical design: 

## Layout

| Path | What |
| --- | --- |
| `apps/web` | Next.js web app (skeleton) |
| `apps/workers` | Background workers; `src/ingest.ts` is an ingestion dry run |
| `packages/core` | Shared logic: search query parser and matcher, job types |
| `packages/ats` | Greenhouse, Lever and Ashby feed adapters |
| `packages/db` | Drizzle schema for Postgres (not yet applied to a database) |

## Commands

```bash
npm install
npm test            # unit tests
npm run typecheck
npm run dev:web     # web app on http://localhost:3000
npm run ingest -- greenhouse:stripe lever:palantir ashby:ramp --search "devops * manager"
```

## Search syntax

| Query | Meaning |
| --- | --- |
| `devops * manager` | Title has "devops", then any words, then "manager" |
| `dev* manager` | `*` attached to a word matches the rest of that word |
| `"site reliability"` | Exact phrase |
| `devops OR sre` | Either side (upper-case `OR`, lowest precedence) |
| `-senior` | Exclude titles containing the word |

Patterns match anywhere in the title, on whole words. Plain keywords and phrases match the title or the description.

## AI matches

Run `npm run dev:web`, open http://localhost:3000 and enter a target role.
Optional comma-separated skills influence the order. City or state text must
appear in a listed location, and a selected work arrangement must match the
employer feed. Listings with missing work arrangements will be excluded by
that filter. Try a state abbreviation if a full state name returns no results.

The first AI search downloads the quantized Xenova/all-MiniLM-L6-v2 model
to `apps/web/.cache/models`. Inference runs on the Node server without an
API key. The server compares the role with public job titles and falls back
to literal title keywords if inference fails. Skill mentions come from the
title and available description. Workday feeds may only supply titles.
The ranking is a heuristic, not an estimate of hiring probability.

`POST /api/recommend` accepts JSON such as
`{"role":"Software Engineer","skills":"Python, SQL","location":"TX","workplace":"remote"}`.
It returns up to 50 ranked listings with match evidence and board availability.
Searches run on demand. The server caches public feeds for 30 minutes and
shares the title index across searches. User preferences are not saved.
