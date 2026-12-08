// Runs every question in data/questions.json through a SystemOne model.
//  - prints accuracy per topic (good for picking a fair question mix, and for an
//    exhibition poster: "where does AI still struggle?")
//  - saves each answer to data/ai-cache.json, which the game uses as a backup
//    when the live API can't be reached (bad venue wifi).
//
// Usage:  node scripts/benchmark.mjs [laya|julia] [limit]   (reads the key from .env)
// Laya ("verify" strategy) uses one decision per option (4 per question).

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
process.chdir(root);
if (existsSync(".env")) {
  for (const line of readFileSync(".env", "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
const { MODELS, buildRequest, parseAnswer, apiKey, API_URL } = await import("../lib/prompt.js");
if (!apiKey()) {
  console.error("Set SYSTEMONE_API_KEY or SOM_API (in .env or the environment) first.");
  process.exit(1);
}

const modelKey = process.argv[2] || "laya";
const limit = Number(process.argv[3] || Infinity);
const model = MODELS[modelKey];
if (!model) {
  console.error(`Unknown model "${modelKey}". Use one of: ${Object.keys(MODELS).join(", ")}`);
  process.exit(1);
}

const questions = JSON.parse(readFileSync("data/questions.json", "utf8")).slice(0, limit);
const cachePath = "data/ai-cache.json";
const cache = existsSync(cachePath) ? JSON.parse(readFileSync(cachePath, "utf8")) : {};
cache[modelKey] = {}; // fresh: answers depend on the current prompt format

const stats = {};
let done = 0;
async function run(q) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(API_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey()}`, "Content-Type": "application/json" },
      body: JSON.stringify(buildRequest(model, q, q.options)),
    });
    const body = await res.json().catch(() => ({}));
    if (res.status === 429 || res.status === 503) {
      const wait = Number(res.headers.get("retry-after") || 2);
      await new Promise((r) => setTimeout(r, wait * 1000));
      continue;
    }
    if (!res.ok) throw new Error(`${res.status} ${body.code || ""} ${body.detail || ""}`);
    const a = parseAnswer(model, q.options, body);
    if (!a) throw new Error("Unexpected response shape");
    cache[modelKey][q.id] = a;
    const s = (stats[q.topic] ||= { total: 0, correct: 0 });
    s.total++;
    if (a.choice === q.answer) s.correct++;
    if (++done % 25 === 0) console.log(`${done}/${questions.length}`);
    return;
  }
  throw new Error("Gave up after retries");
}

// Small concurrency to stay polite to the API.
const queue = [...questions];
await Promise.all(Array.from({ length: 4 }, async () => {
  while (queue.length) {
    const q = queue.shift();
    try { await run(q); } catch (e) { console.error(`Q${q.id}: ${e.message}`); }
  }
}));

writeFileSync(cachePath, JSON.stringify(cache) + "\n");
const rows = Object.entries(stats).map(([topic, s]) => ({ topic, correct: s.correct, total: s.total, accuracy: (100 * s.correct / s.total).toFixed(1) + "%" }));
rows.sort((a, b) => parseFloat(a.accuracy) - parseFloat(b.accuracy));
console.table(rows);
const tot = Object.values(stats).reduce((a, s) => ({ c: a.c + s.correct, t: a.t + s.total }), { c: 0, t: 0 });
console.log(`${model.label}: ${tot.c}/${tot.t} correct (${(100 * tot.c / tot.t).toFixed(1)}%). Answers saved to ${cachePath}.`);
