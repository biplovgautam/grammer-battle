// GET /api/round?model=laya&seen=1,2,3
// Picks a question, shuffles its options, asks the AI, and returns the
// question plus a sealed token holding the AI's (hidden) answer.

import { pickQuestion, shuffled } from "@/lib/questions";
import { askModel, resolveModel } from "@/lib/systemone";
import { seal } from "@/lib/token";

export const dynamic = "force-dynamic";
export const maxDuration = 20;

export async function GET(request) {
  const params = request.nextUrl.searchParams;
  const model = resolveModel(params.get("model"));
  const seen = new Set(
    (params.get("seen") || "").split(",").map(Number).filter(Number.isInteger).slice(-600),
  );

  const q = pickQuestion(seen);
  const options = shuffled(q.options); // fresh order every round: no position bias
  const ai = await askModel(model, q, options);

  return Response.json(
    {
      question: {
        id: q.id,
        topic: q.topic,
        kind: q.kind,
        difficulty: q.difficulty,
        prompt: q.prompt,
        sentence: q.sentence,
        options,
      },
      ai: {
        model: model.label,
        by: model.by,
        ready: ai.choice !== null, // answer is locked in, but not revealed
        source: ai.source,
        latency_ms: ai.latency_ms ?? null,
      },
      token: seal({ q: q.id, o: options, m: model.key, ai }),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
