// Question bank (server only: the browser never receives the answers).
import "server-only";
import { randomInt } from "node:crypto";
import questions from "../data/questions.json";
import aiCache from "../data/ai-cache.json";

const byId = new Map(questions.map((q) => [q.id, q]));
const byTopic = new Map();
for (const q of questions) {
  if (!byTopic.has(q.topic)) byTopic.set(q.topic, []);
  byTopic.get(q.topic).push(q);
}

export const questionCount = questions.length;

export function getQuestion(id) {
  return byId.get(Number(id));
}

export function cachedAnswer(modelKey, id) {
  return aiCache?.[modelKey]?.[id] || null;
}

// How often the model was right in the saved benchmark (null if not benchmarked).
export function benchmarkAccuracy(modelKey) {
  const answers = Object.entries(aiCache?.[modelKey] || {});
  if (!answers.length) return null;
  const correct = answers.filter(([id, a]) => byId.get(Number(id))?.answer === a.choice).length;
  return { correct, total: answers.length };
}

// Pick a topic first (so a game mixes topics), then an unseen question in it.
export function pickQuestion(seenIds = new Set()) {
  const topics = [...byTopic.values()]
    .map((qs) => qs.filter((q) => !seenIds.has(q.id)))
    .filter((qs) => qs.length);
  if (!topics.length) return questions[randomInt(questions.length)]; // all seen: start over
  const qs = topics[randomInt(topics.length)];
  return qs[randomInt(qs.length)];
}

export function shuffled(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
