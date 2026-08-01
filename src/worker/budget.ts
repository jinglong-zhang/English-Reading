import type { Env } from "./env";

export function monthStartShanghai(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit"
  }).formatToParts(now);
  const year = parts.find((item) => item.type === "year")?.value;
  const month = parts.find((item) => item.type === "month")?.value;
  const utcBoundary = new Date(`${year}-${month}-01T00:00:00+08:00`);
  return utcBoundary.toISOString().slice(0, 19).replace("T", " ");
}

export function shanghaiDate(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(now);
}

export function estimateArticleMicroUsd(characters: number, pages: number) {
  return Math.ceil(characters * 18 + pages * 3000);
}

export async function currentSpend(env: Env, email: string) {
  const row = await env.DB.prepare(
    "SELECT COALESCE(SUM(amount_micro_usd),0) AS total FROM usage_ledger WHERE owner_email=? AND created_at>=?"
  )
    .bind(email, monthStartShanghai())
    .first<{ total: number }>();
  return Number(row?.total || 0);
}

export async function reserveBudget(
  env: Env,
  email: string,
  articleId: string,
  amount: number
) {
  const existing = await env.DB.prepare(
    "SELECT 1 AS found FROM usage_ledger WHERE idempotency_key=?"
  )
    .bind(`reserve:${articleId}`)
    .first<{ found: number }>();
  if (existing) return;
  const settings = await env.DB.prepare(
    "SELECT monthly_budget_micro_usd AS budget FROM settings WHERE owner_email=?"
  )
    .bind(email)
    .first<{ budget: number }>();
  const spend = await currentSpend(env, email);
  const budget = Number(settings?.budget || 5_000_000);
  if (spend + amount > budget) {
    throw new Error(`本月 AI 预算不足，预计还需 $${(amount / 1_000_000).toFixed(2)}`);
  }
  await env.DB.prepare(
    "INSERT OR IGNORE INTO usage_ledger(id,owner_email,article_id,kind,amount_micro_usd,idempotency_key) VALUES (?,?,?,?,?,?)"
  )
    .bind(crypto.randomUUID(), email, articleId, "reserve", amount, `reserve:${articleId}`)
    .run();
  await env.DB.prepare("UPDATE articles SET reserved_micro_usd=? WHERE id=?")
    .bind(amount, articleId)
    .run();
}

export async function recordUsage(
  env: Env,
  email: string,
  articleId: string | null,
  kind: "text" | "speech" | "lookup",
  amount: number,
  idempotencyKey: string,
  inputUnits = 0,
  outputUnits = 0
) {
  await env.DB.prepare(
    "INSERT OR IGNORE INTO usage_ledger(id,owner_email,article_id,kind,amount_micro_usd,input_units,output_units,idempotency_key) VALUES (?,?,?,?,?,?,?,?)"
  )
    .bind(
      crypto.randomUUID(),
      email,
      articleId,
      kind,
      amount,
      inputUnits,
      outputUnits,
      idempotencyKey
    )
    .run();
}

export async function releaseReservation(env: Env, email: string, articleId: string) {
  const article = await env.DB.prepare(
    "SELECT reserved_micro_usd,reservation_released FROM articles WHERE id=? AND owner_email=?"
  )
    .bind(articleId, email)
    .first<{ reserved_micro_usd: number; reservation_released: number }>();
  if (!article || article.reservation_released) return;
  await env.DB.batch([
    env.DB.prepare(
      "INSERT OR IGNORE INTO usage_ledger(id,owner_email,article_id,kind,amount_micro_usd,idempotency_key) VALUES (?,?,?,?,?,?)"
    ).bind(
      crypto.randomUUID(),
      email,
      articleId,
      "release",
      -Number(article.reserved_micro_usd),
      `release:${articleId}`
    ),
    env.DB.prepare("UPDATE articles SET reservation_released=1 WHERE id=?").bind(articleId)
  ]);
}
