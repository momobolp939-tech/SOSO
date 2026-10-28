import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const SERVER_DIR = path.resolve(__dirname, '..');
export const SOSO_DIR = path.resolve(SERVER_DIR, '..');

for (const candidate of [
  path.join(SERVER_DIR, '.env'),
  path.join(SOSO_DIR, '.env'),
  path.join(SOSO_DIR, '..', '.env'),
]) {
  if (fs.existsSync(candidate)) dotenv.config({ path: candidate, override: false });
}

const num = (value, fallback) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

export const config = {
  port: num(process.env.PORT, 10000),
  host: process.env.HOST || '0.0.0.0',
  dataDir: path.resolve(SERVER_DIR, process.env.DATA_DIR || './data'),

  llmProvider: (process.env.LLM_PROVIDER || 'auto').toLowerCase(),
  anthropicApiKey: process.env.ANTHROPIC_API_KEY || '',
  anthropicModel: process.env.ANTHROPIC_MODEL || 'claude-sonnet-4-5',
  openaiApiKey: process.env.OPENAI_API_KEY || '',
  openaiModel: process.env.OPENAI_MODEL || 'gpt-4o-mini',
  openrouterApiKey: process.env.OPENROUTER_API_KEY || '',
  openrouterModel: process.env.OPENROUTER_MODEL || '',
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
  ollamaUrl: (process.env.OLLAMA_URL || 'http://localhost:11434').replace(/\/$/, ''),
  ollamaModel: process.env.OLLAMA_MODEL || 'llava',

  /* --- social media --- */
  /** Optional sessions for the places that do not let anyone in. */
  tiktokCookie: process.env.TIKTOK_COOKIE || '',
  instagramSession: process.env.INSTAGRAM_SESSION || '',
  facebookCookie: process.env.FACEBOOK_COOKIE || '',
  xBearerToken: process.env.X_BEARER_TOKEN || '',

  /* --- voice (text to speech) --- */
  /** Gemini's speech model — free, and it comes with the brain key. */
  geminiTtsModel: process.env.GEMINI_TTS_MODEL || 'gemini-2.5-flash-preview-tts',
  /** Prebuilt Gemini voices: Kore, Puck, Charon, Fenrir, Aoede, Callirrhoe… */
  sosoTtsVoice: process.env.SOSO_TTS_VOICE || 'Kore',
  /**
   * How many server-generated voices Soso may make per day. Google's free tier
   * allows ten a day for speech — far less than for text.
   */
  voiceDailyBudget: num(process.env.VOICE_DAILY_BUDGET, 10),
  openaiTtsModel: process.env.OPENAI_TTS_MODEL || 'gpt-4o-mini-tts',
  sosoVoice: process.env.SOSO_VOICE || 'marin',
  sosoVoiceInstructions:
    process.env.SOSO_VOICE_INSTRUCTIONS ||
    'Speak as Soso, a small curious white robot. Warm, bright, slightly playful, with a hint of machinery. Keep it short and clear.',

  tavilyApiKey: process.env.TAVILY_API_KEY || '',
  braveApiKey: process.env.BRAVE_API_KEY || '',
  serperApiKey: process.env.SERPER_API_KEY || '',

  autonomyIntervalMin: num(process.env.AUTONOMY_INTERVAL_MIN, 360),
  /**
   * Brain calls allowed per day. This counts *answers given*, not attempts —
   * a provider that fails is put on cooldown instead of spending budget.
   * Google's free tier allows ~20/day per model, and the chain spreads calls
   * across several models and providers, so 60 leaves real headroom.
   */
  llmDailyBudget: num(process.env.LLM_DAILY_BUDGET, 60),
  maxFrameBytes: num(process.env.MAX_FRAME_BYTES, 8 * 1024 * 1024),
};

export function ensureDataDir() {
  fs.mkdirSync(config.dataDir, { recursive: true });
  return config.dataDir;
}
