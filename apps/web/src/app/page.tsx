"use client";

import { useEffect, useRef, useState } from "react";

interface Result {
  id: string;
  title: string;
  company: string;
  source: string;
  locations: string[];
  workplaceType: string | null;
  department: string | null;
  url: string;
  postedAt: string | null;
  salary: { min: number | null; max: number | null; currency: string; interval: string } | null;
}

interface SearchResponse {
  totalJobs: number;
  matchCount: number;
  boards: { source: string; company: string; usJobs: number; error: string | null }[];
  results: Result[];
}

const EXAMPLES = [
  "devops * manager",
  "* engineering manager -senior",
  "dev* engineer",
  '"machine learning" OR "data scientist"',
  "software engineer -staff -senior -principal",
];

function formatSalary(s: NonNullable<Result["salary"]>) {
  const money = (n: number) =>
    n >= 1000 ? `$${Math.round(n / 1000)}K` : `$${n}`;
  const range = [s.min, s.max].filter((n): n is number => n != null).map(money).join(" – ");
  return `${range} / ${s.interval}`;
}

function daysAgo(iso: string | null) {
  if (!iso) return null;
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  return days <= 0 ? "today" : `${days}d ago`;
}

export default function Home() {
  const [text, setText] = useState("* engineering manager");
  const [submitted, setSubmitted] = useState("* engineering manager");
  const [data, setData] = useState<SearchResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const latest = useRef(0);

  useEffect(() => {
    const requestId = ++latest.current;
    setLoading(true);
    setError(null);
    fetch(`/api/search?q=${encodeURIComponent(submitted)}`)
      .then((r) => {
        if (!r.ok) throw new Error(`Search failed (HTTP ${r.status})`);
        return r.json() as Promise<SearchResponse>;
      })
      .then((json) => {
        if (requestId === latest.current) setData(json);
      })
      .catch((e: Error) => {
        if (requestId === latest.current) setError(e.message);
      })
      .finally(() => {
        if (requestId === latest.current) setLoading(false);
      });
  }, [submitted]);

  const run = (q: string) => {
    setText(q);
    setSubmitted(q);
  };

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-10">
      <h1 className="text-2xl font-semibold">Job search</h1>
      <p className="mt-1 text-sm text-zinc-500">
        Local test build. Searches live US jobs from a few company boards.
      </p>

      <form
        className="mt-6 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          run(text.trim());
        }}
      >
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder='Try: devops * manager -senior'
          aria-label="Search jobs"
          className="min-w-0 flex-1 rounded-lg border border-zinc-300 bg-transparent px-3 py-2 font-mono text-sm outline-none focus:border-blue-500 dark:border-zinc-700"
        />
        <button
          type="submit"
          className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
        >
          Search
        </button>
      </form>

      <div className="mt-3 flex flex-wrap gap-2">
        {EXAMPLES.map((q) => (
          <button
            key={q}
            type="button"
            onClick={() => run(q)}
            className="rounded-full border border-zinc-300 px-3 py-1 font-mono text-xs text-zinc-600 hover:border-blue-500 hover:text-blue-600 dark:border-zinc-700 dark:text-zinc-400"
          >
            {q}
          </button>
        ))}
      </div>

      <div className="mt-6 text-sm text-zinc-500" aria-live="polite">
        {loading && "Searching… the first search loads the job boards and can take up to a minute."}
        {!loading && error && <span className="text-red-600">{error}</span>}
        {!loading && !error && data && (
          <>
            <span className="font-medium text-zinc-900 dark:text-zinc-100">
              {data.matchCount.toLocaleString()}
            </span>{" "}
            of {data.totalJobs.toLocaleString()} jobs match
            {data.matchCount > data.results.length && `, showing the newest ${data.results.length}`}
            {" · "}
            {data.boards.map((b) => (b.error ? `${b.company} (failed)` : `${b.company} ${b.usJobs.toLocaleString()}`)).join(", ")}
          </>
        )}
      </div>

      <ul className="mt-4 divide-y divide-zinc-200 dark:divide-zinc-800">
        {!loading &&
          data?.results.map((job) => (
            <li key={job.id} className="py-3">
              <a
                href={job.url}
                target="_blank"
                rel="noreferrer"
                className="font-medium text-blue-700 hover:underline dark:text-blue-400"
              >
                {job.title}
              </a>
              <div className="mt-0.5 text-sm text-zinc-600 dark:text-zinc-400">
                <span>{job.company}</span>
                {" · "}
                {job.locations.join("; ") || "Location not stated"}
                {job.workplaceType && ` · ${job.workplaceType}`}
              </div>
              <div className="mt-0.5 text-xs text-zinc-500">
                {[job.salary && formatSalary(job.salary), daysAgo(job.postedAt), job.department, job.source]
                  .filter(Boolean)
                  .join(" · ")}
              </div>
            </li>
          ))}
      </ul>

      {!loading && !error && data?.matchCount === 0 && (
        <p className="mt-4 text-sm text-zinc-500">No jobs match. Try fewer words or a wildcard.</p>
      )}
    </main>
  );
}
