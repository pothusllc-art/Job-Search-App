"use client";

import { ArrowUpRight, Bookmark, BriefcaseBusiness, Building2, Check, ChevronDown, Clock3, Globe2, Layers, MapPin, Search, Sparkles, Wallet, Waves } from "lucide-react";
import { useEffect, useRef, useState } from "react";

interface Result {
  matched?: string[];
  exact?: boolean;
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
  query?: string;
  mode?: "semantic" | "keyword" | "empty";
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
  const money = (n: number) => new Intl.NumberFormat("en-US", {
    style: "currency", currency: s.currency || "USD", notation: "compact", maximumFractionDigits: 1,
  }).format(n);
  const range = [s.min, s.max].filter((n): n is number => n != null).map(money).join(" – ");
  if (!range) return "";
  return (s.min == null ? "Up to " : s.max == null ? "From " : "") + range +
    (s.interval === "other" ? "" : " / " + s.interval);
}

function daysAgo(iso: string) {
  const days = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000);
  if (days < 1) return "Today";
  if (days < 30) return days === 1 ? "Yesterday" : days + " days ago";
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function JobCard({ job, saved, toggle }: { job: Result; saved: boolean; toggle: () => void }) {
  const salary = job.salary && formatSalary(job.salary);
  const [expanded, setExpanded] = useState(false);
  return <li className="job">
    <div className="company">
      <span aria-hidden className="mark" data-company={job.company}>{job.company[0]}</span>
      <div>
        <strong>{job.company}</strong>
        <p>{job.department || job.source}</p>
      </div>
      <button className="bookmark" aria-pressed={saved}
        aria-label={(saved ? "Unsave " : "Save ") + job.title + " at " + job.company}
        onClick={toggle}><Bookmark fill={saved ? "currentColor" : "none"} /></button>
    </div>
    <h3><a href={job.url} target="_blank" rel="noreferrer">{job.title}</a></h3>
    <div className="location"><MapPin />
      <span>{expanded ? job.locations.join(" · ") : job.locations[0] || "Location unspecified"}
        {job.locations.length > 1 && <button aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? "Show less" : "+" + (job.locations.length - 1) + " more"}
        </button>}
      </span>
    </div>
    <div className="tags">
      {job.workplaceType && <span><Building2 />{job.workplaceType === "onsite" ? "On-site" : job.workplaceType}</span>}
      {salary && <span className="pay"><Wallet />{salary}</span>}
      {job.matched && <span className="match"><Sparkles />{job.exact ? "Title match" : "Related role"}</span>}
    </div>
    {!!job.matched?.length && <p className="skills"><Check /> Mentions {job.matched.join(", ")}</p>}
    <footer>
      {job.postedAt ? <time dateTime={job.postedAt}><Clock3 />{daysAgo(job.postedAt)}</time> : <span>{job.source}</span>}
      <a href={job.url} target="_blank" rel="noreferrer">View job <ArrowUpRight /></a>
    </footer>
  </li>;
}

const storageKey = "rolewave.saved.v1";

export default function Home() {
  const [ai, setAi] = useState(true);
  const [text, setText] = useState("");
  const [data, setData] = useState<SearchResponse | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saved, setSaved] = useState<Result[]>([]);
  const [savedView, setSavedView] = useState(false);
  const [storageError, setStorageError] = useState(false);
  const latest = useRef(0);

  async function run(query: string, profile?: FormData) {
    const id = ++latest.current;
    setLoading(true);
    setError(false);
    setData(null);
    try {
      const response = profile
        ? await fetch("/api/recommend", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(Object.fromEntries(profile)),
          })
        : await fetch("/api/search?q=" + encodeURIComponent(query));
      if (!response.ok) throw new Error();
      const result = await response.json();
      if (latest.current === id) setData(result);
    } catch {
      if (latest.current === id) setError(true);
    } finally {
      if (latest.current === id) setLoading(false);
    }
  }

  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        const items = JSON.parse(localStorage.getItem(storageKey) || "[]");
        if (Array.isArray(items)) setSaved(items);
      } catch { setStorageError(true); }
      if (!latest.current) void run("");
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  function toggle(job: Result) {
    const next = saved.some(item => item.id === job.id)
      ? saved.filter(item => item.id !== job.id) : [job, ...saved];
    setSaved(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
      setStorageError(false);
    } catch { setStorageError(true); }
  }

  const failed = data?.boards.filter(board => board.error).map(board => board.company) ?? [];
  const jobs = savedView ? saved : data?.results ?? [];
  const unavailable = data && failed.length === data.boards.length;

  return <>
    <header><div className="wrap top">
      <div className="brand"><Waves />Rolewave</div>
      <nav>
        <button aria-pressed={!savedView} onClick={() => setSavedView(false)}><BriefcaseBusiness />Discover</button>
        <button aria-pressed={savedView} onClick={() => setSavedView(true)}><Bookmark />Saved {saved.length || ""}</button>
      </nav>
      <span className="region"><Globe2 />United States</span>
    </div></header>
    <main className="wrap">
      <section className="hero" hidden={savedView}>
        <svg className="art" viewBox="0 0 600 240" fill="none" aria-hidden>
          {Array.from({length: 40}, (_, i) => <path key={i} stroke="currentColor"
            d={`M0 ${195 + i * 2} C180 ${245 - i * 5} 210 ${-130 + i * 9} 385 ${78 + i * 2} S550 ${35 - i * 5} 640 ${15 + i * 4}`} />)}
        </svg>
        <h1>Find your next <em>role.</em></h1>
        <div className="modes">
          <button aria-pressed={ai} onClick={() => setAi(true)}><Sparkles />AI matches</button>
          <button aria-pressed={!ai} onClick={() => setAi(false)}><Search />Keyword search</button>
        </div>
        <form onSubmit={event => {
          event.preventDefault();
          run(text.trim(), ai ? new FormData(event.currentTarget) : undefined);
        }}>
          <fieldset hidden={!ai} disabled={!ai}>
            <label><Search /><input name="role" aria-label="Target role" required pattern=".*\S.*" maxLength={100} placeholder="Job title or role" /></label>
            <label><Layers /><input name="skills" aria-label="Skills, comma separated" maxLength={300} placeholder="Skills, e.g. SQL, Python" /></label>
            <label><MapPin /><input name="location" aria-label="City or state" maxLength={100} placeholder="City or state" /></label>
            <label><Building2 /><select name="workplace" aria-label="Work arrangement">
              <option value="">All work types</option><option value="remote">Remote</option>
              <option value="hybrid">Hybrid</option><option value="onsite">On-site</option>
            </select><ChevronDown className="chevron" /></label>
          </fieldset>
          {!ai && <label><Search /><input aria-label="Search jobs" value={text} maxLength={300}
            onChange={e => setText(e.target.value)} placeholder="Job title, phrase or keyword" /></label>}
          <button className="primary">{ai ? "Find matches" : "Search jobs"}</button>
        </form>
        {!ai && <div className="examples">{EXAMPLES.map(q => <button key={q} onClick={() => {
          setText(q); run(q);
        }}>{q}</button>)}</div>}
      </section>
      {savedView && <section className="saved"><h1>Saved jobs</h1><p>Saved in this browser. Check the employer’s site for availability.</p></section>}
      {storageError && <p role="alert">Browser storage unavailable. Saved jobs may disappear on reload.</p>}
      {!savedView && <div aria-live="polite">
        <div className="summary">
          <h2>{data?.mode ? "Your matches" : data?.query ? "Search results" : "Latest jobs"}
            {data && !unavailable && <span>{data.matchCount.toLocaleString()}</span>}
          </h2>
          {data && !unavailable && <p>Showing {jobs.length} {data.mode ? "best matches" : "most recent"} · {data.boards.length - failed.length} employer boards</p>}
        </div>
        {loading && <p>Checking employer boards. The first search may take a minute.</p>}
        {error && <p role="alert">Search failed. Please try again.</p>}
        {!!failed.length && <p className="warning">Unavailable boards · {failed.join(", ")}</p>}
        {data?.mode === "keyword" && <p>AI unavailable. Showing title keywords ranked by skills.</p>}
        {data && !jobs.length && <p className="empty">{unavailable ? "No boards available. Please retry later." : "No matches found. Try a broader title or fewer filters."}</p>}
      </div>}
      {savedView && !jobs.length && <div className="empty"><Bookmark /><h2>No saved jobs yet</h2>
        <p>Use the bookmark on a listing to save it here.</p>
        <button className="primary" onClick={() => setSavedView(false)}>Discover jobs</button>
      </div>}
      <ul className="jobs">
        {loading && !savedView && [1,2,3,4].map(i => <li key={i} className="skeleton" aria-hidden><i/><i/><i/></li>)}
        {jobs.map(job => <JobCard key={job.id} job={job}
          saved={saved.some(item => item.id === job.id)} toggle={() => toggle(job)} />)}
      </ul>
    </main>
  </>;
}
