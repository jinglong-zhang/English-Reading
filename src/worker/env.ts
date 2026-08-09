import type { QueueMessage } from "../shared/types";

export interface Env {
  DB: D1Database;
  PROCESSING_QUEUE: Queue<QueueMessage>;
  ASSETS: Fetcher;
  BAILIAN_API_KEY: string;
  BAILIAN_COMPATIBLE_BASE_URL: string;
  BAILIAN_TEXT_MODEL: string;
  BAILIAN_OCR_MODEL: string;
  BAILIAN_TTS_ENDPOINT: string;
  BAILIAN_TTS_MODEL: string;
  BAILIAN_TTS_VOICE_US?: string;
  BAILIAN_TTS_VOICE_GB?: string;
  BAILIAN_COSY_TTS_ENDPOINT?: string;
  BAILIAN_COSY_TTS_MODEL?: string;
  BAILIAN_COSY_VOICE_US?: string;
  MERRIAM_WEBSTER_COLLEGIATE_KEY?: string;
  YOUDAO_APP_ID?: string;
  YOUDAO_APP_SECRET?: string;
  ACCESS_TEAM_DOMAIN: string;
  ACCESS_AUD: string;
  ALLOWED_EMAIL: string;
  APP_PASSWORD?: string;
  ENVIRONMENT: string;
  DEV_AUTH_EMAIL?: string;
}
