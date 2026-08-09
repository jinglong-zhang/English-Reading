import type { Env } from "./env";

const YOUDAO_TTS_ENDPOINT = "https://openapi.youdao.com/ttsapi";

function signingInput(text: string) {
  return text.length > 20 ? `${text.slice(0, 10)}${text.length}${text.slice(-10)}` : text;
}

async function sha256(value: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function createYoudaoTtsForm(
  text: string,
  appId: string,
  appSecret: string,
  accent: "en-US" | "en-GB",
  salt = crypto.randomUUID(),
  currentTime = Math.floor(Date.now() / 1000).toString()
) {
  const sign = await sha256(`${appId}${signingInput(text)}${salt}${currentTime}${appSecret}`);
  return new URLSearchParams({
    q: text,
    appKey: appId,
    salt,
    sign,
    signType: "v3",
    curtime: currentTime,
    format: "mp3",
    speed: "1",
    volume: "1",
    voiceName: accent === "en-GB" ? "youyingying" : "youxiaodao"
  });
}

export async function synthesizeYoudaoPronunciation(
  env: Env,
  word: string,
  accent: "en-US" | "en-GB"
) {
  if (!env.YOUDAO_APP_ID || !env.YOUDAO_APP_SECRET) {
    throw new Error("有道词典发音尚未配置");
  }
  const response = await fetch(YOUDAO_TTS_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: await createYoudaoTtsForm(word, env.YOUDAO_APP_ID, env.YOUDAO_APP_SECRET, accent)
  });
  const contentType = response.headers.get("Content-Type") || "";
  if (!response.ok || !contentType.toLowerCase().startsWith("audio/")) {
    let code = response.status.toString();
    try {
      code = String((await response.json<{ errorCode?: string }>()).errorCode || code);
    } catch {
      // Keep the HTTP status when the upstream body is not JSON.
    }
    throw new Error(`有道词典发音请求失败 (${code})`);
  }
  return response;
}
