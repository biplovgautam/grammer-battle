import "server-only";
import { neon } from "@neondatabase/serverless";

function getDatabase() {
  const connectionString = process.env.DATABASE_URL || process.env.database;
  if (!connectionString) {
    throw new Error("Set DATABASE_URL to connect the daily leaderboard to Neon.");
  }
  return neon(connectionString);
}

async function ensureTable(sql) {
  await sql`
    CREATE TABLE IF NOT EXISTS grammar_battle_scores (
      id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      name VARCHAR(18) NOT NULL,
      score SMALLINT NOT NULL CHECK (score BETWEEN 0 AND 10),
      ai_score SMALLINT NOT NULL CHECK (ai_score BETWEEN 0 AND 10),
      model VARCHAR(80) NOT NULL,
      played_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;
}

export async function listDailyScores() {
  const sql = getDatabase();
  await ensureTable(sql);
  return sql`
    SELECT id::text AS id, name, score, ai_score AS ai, model, played_at AS at
    FROM grammar_battle_scores
    WHERE played_at >= (
      date_trunc('day', NOW() AT TIME ZONE 'Asia/Kathmandu')
      AT TIME ZONE 'Asia/Kathmandu'
    )
    AND played_at < (
      (date_trunc('day', NOW() AT TIME ZONE 'Asia/Kathmandu') + INTERVAL '1 day')
      AT TIME ZONE 'Asia/Kathmandu'
    )
    ORDER BY score DESC, played_at ASC, id ASC
    LIMIT 50
  `;
}

export async function recordScore({ name, score, aiScore, model }) {
  const sql = getDatabase();
  await ensureTable(sql);
  await sql`
    DELETE FROM grammar_battle_scores
    WHERE played_at < (
      date_trunc('day', NOW() AT TIME ZONE 'Asia/Kathmandu')
      AT TIME ZONE 'Asia/Kathmandu'
    )
  `;
  await sql`
    INSERT INTO grammar_battle_scores (name, score, ai_score, model)
    VALUES (${name}, ${score}, ${aiScore}, ${model})
  `;
}
