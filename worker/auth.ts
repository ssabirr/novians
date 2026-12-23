import type { Env } from "./env";

const encoder = new TextEncoder();
export const SESSION_DAYS = 90;

async function hmac(key: string, message: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", encoder.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", k, encoder.encode(message));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}

function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** The password is part of the key, so changing it signs every device out. */
function signingKey(env: Env): string | null {
  if (!env.APP_PASSWORD || !env.SESSION_SECRET) return null;
  return `${env.SESSION_SECRET}:${env.APP_PASSWORD}`;
}

export async function checkPassword(env: Env, given: string): Promise<boolean> {
  const key = signingKey(env);
  if (!key) return false;
  return sameText(await hmac(key, `pw:${given}`), await hmac(key, `pw:${env.APP_PASSWORD}`));
}

export async function createSession(env: Env, now = Date.now()): Promise<string> {
  const key = signingKey(env);
  if (!key) throw new Error("Login is not configured");
  const expires = String(now + SESSION_DAYS * 86_400_000);
  return `${expires}.${await hmac(key, `session:${expires}`)}`;
}

export async function checkSession(env: Env, token: string | undefined, now = Date.now()): Promise<boolean> {
  const key = signingKey(env);
  const [expires, sig] = token?.split(".") ?? [];
  if (!key || !expires || !sig || !/^\d+$/.test(expires) || Number(expires) < now) return false;
  return sameText(sig, await hmac(key, `session:${expires}`));
}
