import path from "node:path";

async function createEncoder() {
  const { pipeline } = await import("@huggingface/transformers");
  const model = await pipeline("feature-extraction", "Xenova/all-MiniLM-L6-v2", {
    dtype: "q8",
    cache_dir: path.resolve(".cache/models"),
  });
  return async (texts: string[]) => {
    const vectors = await model(texts, { pooling: "mean", normalize: true });
    return vectors.tolist() as number[][];
  };
}

let encoder: ReturnType<typeof createEncoder> | undefined;
let index: Promise<Map<string, number[]>> | undefined;
let indexedTitles: string[] = [];

async function buildIndex(titles: string[], encode: Awaited<ReturnType<typeof createEncoder>>) {
  const result = new Map<string, number[]>();
  for (let i = 0; i < titles.length; i += 32) {
    const batch = titles.slice(i, i + 32);
    const vectors = await encode(batch.map(title => title.slice(0, 160)));
    batch.forEach((title, j) => result.set(title, vectors[j]));
  }
  return result;
}

// Share only the public title index. User vectors live for one request.
export async function similarities(role: string, titles: string[]) {
  encoder ??= createEncoder().catch(error => {
    encoder = undefined;
    throw error;
  });
  const encode = await encoder;
  if (!index || indexedTitles.length !== titles.length ||
      titles.some((title, i) => title !== indexedTitles[i])) {
    indexedTitles = titles;
    index = buildIndex(titles, encode).catch(error => {
      index = undefined;
      throw error;
    });
  }
  const [vectors, [query]] = await Promise.all([index, encode([role])]);
  const scores = new Map<string, number>();
  for (const [title, vector] of vectors) {
    scores.set(title, vector.reduce((sum, n, i) => sum + n * query[i], 0));
  }
  return scores;
}
