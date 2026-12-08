// SystemOne inference API client (server only).
// Docs: https://systemonemodels.ai/docs/inference
import "server-only";
import { API_URL, MODELS, apiKey, buildRequest, parseAnswer } from "./prompt.js";
import { cachedAnswer } from "./questions.js";

export { MODELS };

export function resolveModel(key) {
  return MODELS[key] || MODELS[process.env.DEFAULT_MODEL] || MODELS.laya;
}

async function callLive(model, q, options, timeoutMs) {
  const key = apiKey();
  if (!key) throw Object.assign(new Error("No SystemOne API key set"), { code: "no_key" });

  const res = await fetch(API_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(buildRequest(model, q, options)),
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const code = body.code || body.error?.type || `http_${res.status}`;
    const retryAfter = Number(res.headers.get("retry-after")) || 0;
    throw Object.assign(new Error(body.detail || body.error?.message || `HTTP ${res.status}`), {
      code,
      retryable: res.status === 503 || res.status === 429,
      retryAfter,
    });
  }
  const parsed = parseAnswer(model, options, body);
  if (!parsed) throw Object.assign(new Error("Unexpected response shape"), { code: "bad_response" });
  return { ...parsed, source: "live" };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Live call first, retrying while the model is busy or slow (the shared
// playground can be busy for a few seconds). If it still fails, use the answer
// this model gave in the pre-event benchmark (data/ai-cache.json). Never
// invents an answer.
export async function askModel(model, q, options, { budgetMs = 10000 } = {}) {
  const deadline = Date.now() + budgetMs;
  let err;
  for (let attempt = 0; ; attempt++) {
    const remaining = deadline - Date.now();
    if (remaining < 500) break;
    try {
      return await callLive(model, q, options, Math.min(remaining, 5000));
    } catch (e) {
      err = e;
      const timedOut = e.name === "TimeoutError" || e.name === "AbortError";
      if (!(e.retryable || timedOut)) break;
      await sleep(Math.min(e.retryAfter ? e.retryAfter * 1000 : 400 * (attempt + 1), 1500, Math.max(0, deadline - Date.now() - 500)));
    }
  }
  {
    const code = err?.code || err?.name || "timeout";
    console.warn(`[systemone] ${model.id} q${q.id}: ${code} ${err?.message || "no time left"}`);
    const cached = cachedAnswer(model.key, q.id);
    if (cached && options.includes(cached.choice)) return { ...cached, source: "cache", error: code };
    return { choice: null, probabilities: null, latency_ms: null, source: "unavailable", error: code };
  }
}
