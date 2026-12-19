# Rolewave

Search US openings from seven employer career boards in one place. Find related job titles with AI, narrow a search with keywords, and bookmark roles before applying on the employer’s site.

[Quick start](#quick-start) · [Search examples](#search-examples) · [API](#api) · [Development](#development)

![Rolewave desktop view with search filters and job cards showing pay, location and work arrangement](docs/images/desktop.png)

*Preview with sample listings. [See the mobile layout](docs/images/mobile.png).*

## Quick start

Use Git, Node.js and npm. The setup was tested with Node.js 22.16 and npm 10.9. No API key, database or environment file is required.

```bash
git clone https://github.com/pothusllc-art/Job-Search-App.git
cd Job-Search-App
npm ci
npm run dev:web
```

Open [localhost:3000](http://localhost:3000). The first page load fetches public listings and can take a minute. The first AI search also downloads the model. Both steps need internet access.

## Search examples

### AI matches

Enter **Software engineer** as the role and **Python, SQL** as skills. Select **Find matches**. Start with the location and work arrangement open, then narrow the results.

- **Role** is required. The app looks for the words in the title and uses a language model to find related titles.
- **Skills** are comma-separated. A mention in the title or available description improves the ranking. A listing can still appear without those skills.
- **Location and work arrangement** are strict filters. Try `TX` if the employer uses state abbreviations. Choosing **Remote** excludes listings with an unspecified arrangement.

Select the bookmark on a card to add it to **Saved**. Bookmarks are snapshots stored in this browser. They do not sync across devices. Use **View job** to confirm availability and apply directly with the employer.

### Keyword search

Switch to **Keyword search** for explicit search rules. Results appear newest first.

| Query | What it finds |
| --- | --- |
| `python sql` | Both words in the title or description, in any order |
| `"site reliability"` | The phrase in the title or description |
| `devops * manager` | Titles with “devops” followed by zero or more words and then “manager” |
| `dev* engineer` | Titles such as “DevOps Engineer” and “Development Engineer” |
| `"machine learning" OR "data scientist"` | Either phrase. Use uppercase `OR` |
| `software engineer -senior -"team lead"` | Both keywords, excluding titles containing “senior” or “team lead” |

## Coverage and ranking

| Source | Configured employers |
| --- | --- |
| Greenhouse | Stripe |
| Lever | Palantir |
| Ashby | Ramp |
| Workday | NVIDIA, Salesforce, Adobe, Target |

The [feed adapters](packages/ats/src) convert postings to a [common job format](packages/core/src/jobs.ts). Only jobs classified as US openings are included. The server caches results in memory for 30 minutes. If a board fails or rate-limits requests, the app names the unavailable board and shows results from the others.

The [discovery and ranking code](apps/web/src/lib/agents.ts) uses [MiniLM](https://huggingface.co/Xenova/all-MiniLM-L6-v2) through Transformers.js. The model runs on the Node.js server and downloads to `apps/web/.cache/models`. The server shares the public title index across searches. If the model fails to load, the app falls back to title keywords and skill ranking.

Salary and work arrangements depend on employer data. Some Workday listings lack descriptions, so fewer skill mentions may be visible. Match labels describe listing content and do not predict hiring outcomes.

## API

With the web server running, try either request from another terminal.

**Search by keyword** with `GET /api/search`. Omit `q` for the latest openings.

```bash
curl -G 'http://localhost:3000/api/search' --data-urlencode 'q="site reliability" -senior'
```

**Rank jobs by role and skills** with `POST /api/recommend`.

```bash
curl 'http://localhost:3000/api/recommend' \
  -H 'Content-Type: application/json' \
  -d '{"role":"Software engineer","skills":"Python, SQL","location":"TX","workplace":"remote"}'
```

Only `role` is required. Use `remote`, `hybrid`, `onsite` or an empty string for `workplace`. Invalid preferences return HTTP 400.

Both endpoints return `totalJobs`, `matchCount`, per-board status in `boards` and up to 50 listings in `results`. Recommendations also include `mode` (`semantic`, `keyword` or `empty`) and each listing’s `matched` skills.

## Development

Run commands from the repository root. The project uses npm workspaces.

| Command | Purpose |
| --- | --- |
| `npm test` | Run the Vitest suite |
| `npm run typecheck` | Check shared packages and workers |
| `npm exec -w apps/web -- tsc --noEmit` | Check the web app |
| `npm run lint -w apps/web` | Run ESLint on the web app |
| `npm run build -w apps/web` | Build the Next.js app for production |
| `npm run start -w apps/web` | Serve the production build |

### Add an employer board

Test a public board with the [ingestion worker](apps/workers/src/ingest.ts). This dry run prints feed counts and matching US jobs without writing to a database.

```bash
npm run ingest -- greenhouse:stripe lever:palantir ashby:ramp --search "software engineer"
```

For a supported source, add the source, board identifier and display name to `TEST_BOARDS` in [jobs.ts](apps/web/src/lib/jobs.ts). Workday identifiers use `tenant/cluster/site`. Restart the dev server to clear the in-memory cache.

### Repository guide

| Directory | Responsibility |
| --- | --- |
| [apps/web](apps/web/src) | Next.js interface, API routes, feed cache and AI matching |
| [apps/workers](apps/workers/src) | Command-line ingestion dry run |
| [packages/ats](packages/ats/src) | Employer feed adapters and tests |
| [packages/core](packages/core/src) | Job types, query parser and keyword matcher |
| [packages/db](packages/db/src) | Drizzle schema for PostgreSQL, currently unused by the web app |
