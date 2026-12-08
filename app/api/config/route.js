// GET /api/config  -> models the UI can offer, whether a key is set, and each
// model's accuracy in the saved benchmark.

import { apiKey } from "@/lib/prompt";
import { benchmarkAccuracy, questionCount } from "@/lib/questions";
import { MODELS, resolveModel } from "@/lib/systemone";

export const dynamic = "force-dynamic";

export function GET() {
  return Response.json({
    models: Object.values(MODELS).map(({ key, label, by }) => ({ key, label, by, benchmark: benchmarkAccuracy(key) })),
    defaultModel: resolveModel().key,
    live: Boolean(apiKey()),
    questions: questionCount,
  });
}
