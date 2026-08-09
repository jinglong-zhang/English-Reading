import type { Env } from "./env";

type JsonSchema = Record<string, unknown>;

interface StructuredOptions {
  prompt: string;
  schemaName: string;
  schema: JsonSchema;
  model?: string;
  maxTokens?: number;
}

export interface SpeechResult {
  bytes: ArrayBuffer;
  contentType: string;
  extension: "mp3" | "wav" | "audio";
  characters: number;
}

function arrayBufferToBase64(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

function compatibleUrl(env: Env, path: string) {
  return `${(env.BAILIAN_COMPATIBLE_BASE_URL || "https://dashscope.aliyuncs.com/compatible-mode/v1").replace(/\/$/, "")}${path}`;
}

async function errorDetail(response: Response) {
  const text = await response.text();
  return text.replace(/sk-[A-Za-z0-9._-]+/g, "[REDACTED]").slice(0, 500);
}

function messageText(payload: any): string {
  const content = payload?.choices?.[0]?.message?.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    const text = content
      .map((item) => (typeof item?.text === "string" ? item.text : ""))
      .filter(Boolean)
      .join("\n");
    if (text) return text;
  }
  throw new Error("百炼返回中没有可解析的文本");
}

function parseJson<T>(text: string): T {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(trimmed.slice(start, end + 1)) as T;
    throw new Error("百炼没有返回有效的 JSON");
  }
}

export async function structuredResponse<T>(
  env: Env,
  options: StructuredOptions
): Promise<{ data: T; inputTokens: number; outputTokens: number }> {
  const response = await fetch(compatibleUrl(env, "/chat/completions"), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.BAILIAN_API_KEY}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model: options.model || env.BAILIAN_TEXT_MODEL || "qwen3.5-plus",
      enable_thinking: false,
      messages: [
        {
          role: "system",
          content:
            "Return only one valid JSON object. Do not use Markdown. Follow the supplied JSON Schema exactly."
        },
        {
          role: "user",
          content: `${options.prompt}\n\nJSON SCHEMA (${options.schemaName}):\n${JSON.stringify(options.schema)}`
        }
      ],
      response_format: { type: "json_object" },
      max_tokens: options.maxTokens
    })
  });

  if (!response.ok) {
    throw new Error(`百炼文本请求失败 (${response.status}): ${await errorDetail(response)}`);
  }

  const payload = await response.json<any>();
  return {
    data: parseJson<T>(messageText(payload)),
    inputTokens: Number(payload.usage?.prompt_tokens || payload.usage?.input_tokens || 0),
    outputTokens: Number(payload.usage?.completion_tokens || payload.usage?.output_tokens || 0)
  };
}

export async function recognizeImage(
  env: Env,
  bytes: ArrayBuffer,
  mimeType: string
): Promise<{ text: string; inputTokens: number; outputTokens: number }> {
  const response = await fetch(compatibleUrl(env, "/chat/completions"), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.BAILIAN_API_KEY}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model: env.BAILIAN_OCR_MODEL || "qwen3.5-ocr",
      messages: [
        {
          role: "user",
          content: [
            {
              type: "image_url",
              image_url: { url: `data:${mimeType};base64,${arrayBufferToBase64(bytes)}` }
            },
            {
              type: "text",
              text:
                "Extract all visible English article text in reading order and preserve paragraph breaks. Also preserve visible Chinese text. If the page visibly contains a Chinese article headline, transcribe it verbatim on its own line immediately after the marker [CHINESE HEADLINE]; never translate or rewrite it. Put other Chinese parallel translation after the marker [CHINESE TRANSLATION]. Ignore page numbers, repeated headers and footers."
            }
          ]
        }
      ]
    })
  });

  if (!response.ok) {
    throw new Error(`百炼 OCR 请求失败 (${response.status}): ${await errorDetail(response)}`);
  }
  const payload = await response.json<any>();
  return {
    text: messageText(payload),
    inputTokens: Number(payload.usage?.prompt_tokens || payload.usage?.input_tokens || 0),
    outputTokens: Number(payload.usage?.completion_tokens || payload.usage?.output_tokens || 0)
  };
}

export async function recognizeSourceChineseTitle(
  env: Env,
  bytes: ArrayBuffer,
  mimeType: string
): Promise<{ titleZh: string; inputTokens: number; outputTokens: number }> {
  const response = await fetch(compatibleUrl(env, "/chat/completions"), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.BAILIAN_API_KEY}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model: env.BAILIAN_OCR_MODEL || "qwen3.5-ocr",
      messages: [
        {
          role: "user",
          content: [
            {
              type: "image_url",
              image_url: { url: `data:${mimeType};base64,${arrayBufferToBase64(bytes)}` }
            },
            {
              type: "text",
              text:
                "If this page visibly contains a Chinese headline for the main English article, transcribe that Chinese headline verbatim. Do not translate, rewrite, explain, or include labels. If there is no Chinese article headline, return exactly [NONE]."
            }
          ]
        }
      ]
    })
  });
  if (!response.ok) {
    throw new Error(`百炼中文标题识别失败 (${response.status}): ${await errorDetail(response)}`);
  }
  const payload = await response.json<any>();
  const value = messageText(payload).trim();
  return {
    titleZh: value === "[NONE]" ? "" : value,
    inputTokens: Number(payload.usage?.prompt_tokens || payload.usage?.input_tokens || 0),
    outputTokens: Number(payload.usage?.completion_tokens || payload.usage?.output_tokens || 0)
  };
}

export async function createSpeech(
  env: Env,
  text: string,
  voice: "nova" | "fable"
): Promise<SpeechResult> {
  const response = await fetch(
    env.BAILIAN_TTS_ENDPOINT ||
      "https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.BAILIAN_API_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: env.BAILIAN_TTS_MODEL || "qwen3-tts-flash",
        input: {
          text,
          voice:
            voice === "fable"
              ? env.BAILIAN_TTS_VOICE_GB || "Neil"
              : env.BAILIAN_TTS_VOICE_US || "Aiden",
          language_type: "English"
        }
      })
    }
  );
  if (!response.ok) {
    throw new Error(`百炼语音请求失败 (${response.status}): ${await errorDetail(response)}`);
  }
  const payload = await response.json<any>();
  const audioUrl = payload?.output?.audio?.url;
  if (typeof audioUrl !== "string" || !audioUrl.startsWith("http")) {
    throw new Error("百炼语音返回中没有音频地址");
  }
  const audioResponse = await fetch(audioUrl);
  if (!audioResponse.ok) throw new Error(`下载百炼音频失败 (${audioResponse.status})`);
  const contentType = audioResponse.headers.get("Content-Type") || "audio/wav";
  const extension = contentType.includes("mpeg") || contentType.includes("mp3") ? "mp3" : "wav";
  return {
    bytes: await audioResponse.arrayBuffer(),
    contentType,
    extension,
    characters: Number(payload?.usage?.characters || text.length)
  };
}
