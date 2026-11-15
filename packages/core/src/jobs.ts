export type AtsSource = 'greenhouse' | 'lever' | 'ashby' | 'workday';

export type WorkplaceType = 'remote' | 'hybrid' | 'onsite';

/** Whether a job is open to US-based candidates. `unknown` = no country stated (e.g. just "Remote"). */
export type UsStatus = 'us' | 'other' | 'unknown';

export interface SalaryRange {
  min: number | null;
  max: number | null;
  currency: string;
  interval: 'year' | 'month' | 'hour' | 'other';
}

/** The one shape every ATS adapter maps its feed into. */
export interface NormalizedJob {
  source: AtsSource;
  /** The company's board identifier on that ATS. */
  company: string;
  sourceJobId: string;
  title: string;
  locations: string[];
  usStatus: UsStatus;
  workplaceType: WorkplaceType | null;
  department: string | null;
  descriptionText: string;
  /** Public job page. */
  url: string;
  /** Application form. */
  applyUrl: string;
  postedAt: Date | null;
  /** Only when the employer states one in the feed. */
  salary: SalaryRange | null;
}
