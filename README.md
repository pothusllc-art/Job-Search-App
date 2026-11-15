# Job Search App

Subscription job search web app: direct-source jobs, lanes, wildcard search, fit scoring and bulk apply.

- Requirements: https://claude.ai/artifact/CPh7XUuo4Jdqw33GQaeDKh
- Technical design: https://claude.ai/artifact/8FwU8P5baKg1C6NzeNeExw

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
