import { listDailyScores, recordScore } from "@/lib/leaderboard";

export const dynamic = "force-dynamic";

function databaseUnavailable() {
  return Response.json(
    { error: "Set DATABASE_URL in your environment to enable the Neon leaderboard." },
    { status: 503, headers: { "Cache-Control": "no-store" } },
  );
}

function databaseFailure() {
  return Response.json(
    { error: "The leaderboard database request failed. Check your Neon connection settings." },
    { status: 503, headers: { "Cache-Control": "no-store" } },
  );
}

export async function GET() {
  if (!process.env.DATABASE_URL && !process.env.database) return databaseUnavailable();

  try {
    const scores = await listDailyScores();
    return Response.json({ scores }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return databaseFailure();
  }
}

export async function POST(request) {
  if (!process.env.DATABASE_URL && !process.env.database) return databaseUnavailable();

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const name = typeof body.name === "string"
    ? body.name.trim().replace(/\s+/g, " ").slice(0, 18) || "Player"
    : "Player";
  const model = typeof body.model === "string" ? body.model.trim().slice(0, 80) : "";

  if (
    !Number.isInteger(body.score) || body.score < 0 || body.score > 10
    || !Number.isInteger(body.aiScore) || body.aiScore < 0 || body.aiScore > 10
    || !model
  ) {
    return Response.json({ error: "Invalid score or opponent." }, { status: 400 });
  }

  try {
    await recordScore({ name, score: body.score, aiScore: body.aiScore, model });
    return Response.json({ ok: true }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch {
    return databaseFailure();
  }
}
