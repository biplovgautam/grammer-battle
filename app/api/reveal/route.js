// POST /api/reveal  { token, choice }   (choice = null when the timer ran out)
// Opens the sealed AI answer, checks both answers against the bank, scores.

import { getQuestion } from "@/lib/questions";
import { MODELS } from "@/lib/systemone";
import { open } from "@/lib/token";

export const dynamic = "force-dynamic";

export async function POST(request) {
  const body = await request.json().catch(() => null);
  if (!body) return Response.json({ error: "Invalid JSON" }, { status: 400 });

  const round = open(body.token);
  if (!round) return Response.json({ error: "Round expired or invalid. Start a new round." }, { status: 400 });

  const q = getQuestion(round.q);
  if (!q) return Response.json({ error: "Unknown question" }, { status: 400 });

  const humanChoice = round.o.includes(body.choice) ? body.choice : null;
  const humanCorrect = humanChoice === q.answer;
  const aiCorrect = round.ai.choice === q.answer;

  return Response.json(
    {
      answer: q.answer,
      why: q.why,
      human: { choice: humanChoice, correct: humanCorrect, points: humanCorrect ? 1 : 0 },
      ai: {
        model: MODELS[round.m]?.label,
        choice: round.ai.choice,
        correct: aiCorrect,
        points: aiCorrect ? 1 : 0,
        probabilities: round.ai.probabilities,
        latency_ms: round.ai.latency_ms ?? null,
        source: round.ai.source,
        error: round.ai.error || null,
      },
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
