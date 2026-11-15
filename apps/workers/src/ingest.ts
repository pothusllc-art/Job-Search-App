/**
 * Ingestion dry run: fetch company boards and print what would be stored.
 * No database yet; this proves the adapters against live feeds.
 *
 *   npm run ingest -- greenhouse:stripe lever:palantir ashby:ramp
 *   npm run ingest -- greenhouse:stripe --search "devops * manager"
 */
import { fetchJobs } from '@jobapp/ats';
import { search, type AtsSource, type NormalizedJob } from '@jobapp/core';

const SOURCES: AtsSource[] = ['greenhouse', 'lever', 'ashby', 'workday'];

function parseArgs(argv: string[]) {
  const boards: { source: AtsSource; company: string }[] = [];
  let query: string | null = null;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--search') {
      query = argv[++i] ?? '';
      continue;
    }
    const [source, company] = arg.split(/:(.*)/s);
    if (!company || !SOURCES.includes(source as AtsSource)) {
      throw new Error(`Expected <source>:<company> with source in ${SOURCES.join(', ')}; got "${arg}"`);
    }
    boards.push({ source: source as AtsSource, company });
  }
  return { boards, query };
}

async function main() {
  const { boards, query } = parseArgs(process.argv.slice(2));
  if (boards.length === 0) {
    console.error('Usage: npm run ingest -- <source>:<company> [...] [--search "<query>"]');
    process.exit(1);
  }

  const all: NormalizedJob[] = [];
  for (const { source, company } of boards) {
    try {
      const jobs = await fetchJobs(source, company);
      const us = jobs.filter((j) => j.usStatus === 'us');
      const unknown = jobs.filter((j) => j.usStatus === 'unknown');
      console.log(
        `${source}:${company}  total ${jobs.length}  US ${us.length}  unclear ${unknown.length}  ` +
          `with salary ${us.filter((j) => j.salary).length}`,
      );
      all.push(...us);
    } catch (error) {
      console.error(`${source}:${company}  FAILED  ${(error as Error).message}`);
      process.exitCode = 1;
    }
  }

  if (query !== null) {
    const hits = search(
      query,
      all.map((j) => ({ ...j, text: j.descriptionText })),
    );
    console.log(`\n${hits.length} US jobs match "${query}":`);
    for (const j of hits.slice(0, 25)) {
      console.log(`  ${j.title}  |  ${j.company}  |  ${j.locations.join('; ')}`);
    }
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
