import { createRemoteJWKSet, jwtVerify } from "jose";
import type { Context, Next } from "hono";
import type { Env } from "./env";

type Variables = { userEmail: string };
const jwksByDomain = new Map<string, ReturnType<typeof createRemoteJWKSet>>();
const SESSION_COOKIE = "daily_margin_session";
const SESSION_SECONDS = 365 * 24 * 60 * 60;

function normalizeDomain(domain: string) {
  return domain.replace(/^https?:\/\//, "").replace(/\/+$/, "");
}

function basicEmail(c: Context<any>) {
  if (!c.env.APP_PASSWORD) return "";
  const authorization = c.req.header("Authorization") || "";
  if (!authorization.startsWith("Basic ")) return "";
  try {
    const decoded = atob(authorization.slice(6));
    const separator = decoded.indexOf(":");
    const email = decoded.slice(0, separator).toLowerCase();
    const password = decoded.slice(separator + 1);
    return password === c.env.APP_PASSWORD ? email : "";
  } catch {
    return "";
  }
}

function base64Url(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function decodeBase64Url(value: string) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "="));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

async function sessionKey(env: Env) {
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(env.APP_PASSWORD || ""),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

async function createSessionToken(env: Env, email: string) {
  const payload = base64Url(
    new TextEncoder().encode(JSON.stringify({ email, exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS }))
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    await sessionKey(env),
    new TextEncoder().encode(payload)
  );
  return `${payload}.${base64Url(new Uint8Array(signature))}`;
}

async function sessionEmail(c: Context<any>) {
  if (!c.env.APP_PASSWORD) return "";
  const cookies = c.req.header("Cookie") || "";
  const token = cookies
    .split(";")
    .map((item: string) => item.trim())
    .find((item: string) => item.startsWith(`${SESSION_COOKIE}=`))
    ?.slice(SESSION_COOKIE.length + 1);
  if (!token) return "";
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return "";
  try {
    const valid = await crypto.subtle.verify(
      "HMAC",
      await sessionKey(c.env),
      decodeBase64Url(signature),
      new TextEncoder().encode(payload)
    );
    if (!valid) return "";
    const data = JSON.parse(new TextDecoder().decode(decodeBase64Url(payload))) as {
      email?: string;
      exp?: number;
    };
    return data.exp && data.exp > Date.now() / 1000 ? String(data.email || "").toLowerCase() : "";
  } catch {
    return "";
  }
}

async function setSession(c: Context<any>, email: string) {
  const token = await createSessionToken(c.env, email);
  c.header(
    "Set-Cookie",
    `${SESSION_COOKIE}=${token}; Path=/; Max-Age=${SESSION_SECONDS}; HttpOnly; Secure; SameSite=Lax`
  );
}

export async function login(c: Context<{ Bindings: Env }>) {
  const body = await c.req.json<{ password?: string }>().catch(() => ({ password: "" }));
  if (!c.env.APP_PASSWORD || body.password !== c.env.APP_PASSWORD) {
    return c.json({ error: "密码不正确" }, 401);
  }
  await setSession(c, c.env.ALLOWED_EMAIL.toLowerCase());
  return c.json({ authenticated: true });
}

export async function sessionStatus(c: Context<{ Bindings: Env }>) {
  const email = (await sessionEmail(c)) || basicEmail(c);
  if (!email || email !== c.env.ALLOWED_EMAIL.toLowerCase()) {
    return c.json({ authenticated: false }, 401);
  }
  await setSession(c, email);
  return c.json({ authenticated: true });
}

export function logout(c: Context<{ Bindings: Env }>) {
  c.header(
    "Set-Cookie",
    `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`
  );
  return c.json({ authenticated: false });
}

export async function authenticate(c: Context<{ Bindings: Env; Variables: Variables }>, next: Next) {
  const env = c.env;
  let email = "";

  if (env.ENVIRONMENT === "development") {
    email = env.DEV_AUTH_EMAIL || env.ALLOWED_EMAIL;
  } else {
    email = (await sessionEmail(c)) || basicEmail(c);
    const token = c.req.header("Cf-Access-Jwt-Assertion");
    if (!email && !token) {
      return c.json({ error: "需要登录" }, 401);
    }

    if (!email && token) {
      const domain = normalizeDomain(env.ACCESS_TEAM_DOMAIN);
      let jwks = jwksByDomain.get(domain);
      if (!jwks) {
        jwks = createRemoteJWKSet(new URL(`https://${domain}/cdn-cgi/access/certs`));
        jwksByDomain.set(domain, jwks);
      }

      try {
        const { payload } = await jwtVerify(token, jwks, {
          issuer: `https://${domain}`,
          audience: env.ACCESS_AUD
        });
        email = String(payload.email || "");
      } catch {
        return c.json({ error: "登录已失效，请重新验证邮箱" }, 401);
      }
    }
  }

  if (!email || email.toLowerCase() !== env.ALLOWED_EMAIL.toLowerCase()) {
    return c.json({ error: "此邮箱没有访问权限" }, 403);
  }

  email = email.toLowerCase();
  c.set("userEmail", email);
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO users(email) VALUES (?) ON CONFLICT(email) DO UPDATE SET last_seen_at=CURRENT_TIMESTAMP"
    ).bind(email),
    env.DB.prepare(
      "INSERT INTO settings(owner_email) VALUES (?) ON CONFLICT(owner_email) DO NOTHING"
    ).bind(email)
  ]);
  await next();
}

export type AppBindings = { Bindings: Env; Variables: Variables };
