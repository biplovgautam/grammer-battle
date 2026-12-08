import "server-only";

// The AI's answer is decided when the round starts, but the browser must not
// see it until the human locks in. We seal it into an encrypted token
// (AES-256-GCM) that only the server can open in /api/reveal. Stateless, so it
// works on serverless functions with no database.

import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

const MAX_AGE_MS = 15 * 60 * 1000;

function key() {
  const secret = process.env.TOKEN_SECRET || process.env.SYSTEMONE_API_KEY || process.env.SOM_API || "local-dev-only-secret";
  return createHash("sha256").update("grammar-battle:" + secret).digest();
}

export function seal(payload) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify({ ...payload, iat: Date.now() }), "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64url");
}

export function open(token) {
  try {
    const buf = Buffer.from(String(token), "base64url");
    const decipher = createDecipheriv("aes-256-gcm", key(), buf.subarray(0, 12));
    decipher.setAuthTag(buf.subarray(12, 28));
    const payload = JSON.parse(Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString("utf8"));
    if (Date.now() - payload.iat > MAX_AGE_MS) return null;
    return payload;
  } catch {
    return null;
  }
}
