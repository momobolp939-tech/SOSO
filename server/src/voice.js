/**
 * Soso's voice.
 *
 * The browser can talk on its own (Web Speech), but that voice is whatever
 * Windows happens to have installed — and on a machine with no speech pack it
 * is silent with no error at all. A real text-to-speech model is far better:
 * the same voice everywhere, on any machine, and it does not care what is
 * installed locally.
 *
 * The server turns a sentence into audio; the browser plays it. If nothing
 * can speak, the browser falls back to its own voice.
 *
 * Two providers, tried in this order:
 *  - **Gemini TTS** — free, and it comes with the brain key you already have.
 *  - **OpenAI TTS** — the best sounding, but it needs credits on the account.
 */

import { config } from './config.js';
import { readModelBlocks, voiceQuotaStatus, spendVoiceQuota, writeModelBlock } from './quota.js';

const OPENAI_SPEECH_URL = 'https://api.openai.com/v1/audio/speech';
const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/models';

/* ------------------------------------------------------------------ */
/*  Who can talk                                                      */
/* ------------------------------------------------------------------ */

/** Is there a key that can give Soso a real voice? */
export function voiceAvailable() {
  return Boolean(config.geminiApiKey) || Boolean(config.openaiApiKey);
}

/** The order we try the speech providers in. */
function providerChain() {
  const chain = [];
  if (config.geminiApiKey && !modelOut(config.geminiTtsModel)) chain.push('gemini');
  if (config.openaiApiKey && !modelOut('tts:openai')) chain.push('openai');
  return chain;
}

/** Is this model known to be out of quota right now? */
function modelOut(model) {
  const blocks = readModelBlocks();
  const entry = blocks[model];
  return Boolean(entry && entry.until > Date.now());
}

/** Remember that a model is out of quota so it is not asked again today. */
function blockModel(model, ms, reason) {
  try {
    writeModelBlock(model, Date.now() + ms, reason);
  } catch {
    /* the database is optional for this */
  }
}

/** What the Voice tab shows: which voice he is using. */
export function voiceStatus() {
  const chain = providerChain();
  const provider = chain[0] ?? null;
  const quota = voiceQuotaStatus(config.voiceDailyBudget);
  // If today's voices are used up, there is no server voice to offer — say so
  // rather than offering one that will fail.
  const usable = chain.length > 0 && !quota.exhausted;

  return {
    server: usable,
    provider: usable ? provider : null,
    label: usable
      ? provider === 'gemini'
        ? 'Gemini TTS'
        : 'OpenAI TTS'
      : null,
    model: usable
      ? provider === 'gemini'
        ? config.geminiTtsModel
        : config.openaiTtsModel
      : null,
    voice: usable
      ? provider === 'gemini'
        ? config.sosoTtsVoice
        : config.sosoVoice
      : null,
    // The provider's terms require telling people the voice is synthetic.
    aiGenerated: usable,
    // How many of the day's voices are left.
    quota,
  };
}

/* ------------------------------------------------------------------ */
/*  Tidying the text                                                   */
/* ------------------------------------------------------------------ */

/**
 * Strip anything that would sound wrong read out loud: markdown, bullets,
 * emoji, underscores and stray code fences.
 */
export function cleanForSpeech(text) {
  return String(text || '')
    .replace(/```[\s\S]*?```/g, ' (code omitted) ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s*[-*•]\s+/gm, '')
    .replace(/^\s*\d+[.)]\s+/gm, '')
    .replace(/[*_~#>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/* ------------------------------------------------------------------ */
/*  Gemini TTS — free, and already paid for                            */
/* ------------------------------------------------------------------ */

/**
 * Gemini hands back raw 16-bit PCM. Browsers cannot play that, so it is
 * wrapped in a WAV header — no extra library needed.
 */
export function pcmToWav(pcm, { sampleRate = 24000, channels = 1, bitsPerSample = 16 } = {}) {
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;
  const header = Buffer.alloc(44);

  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16); // chunk size
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);

  return Buffer.concat([header, pcm]);
}

/** Read the sample rate out of `audio/L16;codec=pcm;rate=24000`. */
function sampleRateFromMime(mimeType) {
  const match = /rate=(\d+)/i.exec(String(mimeType || ''));
  return match ? Number(match[1]) : 24000;
}

async function speakGemini(text, { voice, signal } = {}) {
  const model = config.geminiTtsModel;
  const url = `${GEMINI_URL}/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(config.geminiApiKey)}`;

  const body = {
    contents: [{ role: 'user', parts: [{ text }] }],
    generationConfig: {
      responseModalities: ['AUDIO'],
      speechConfig: {
        voiceConfig: { prebuiltVoiceConfig: { voiceName: voice || config.sosoTtsVoice } },
      },
    },
  };

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });

  if (!res.ok) {
    const raw = await res.text().catch(() => '');
    let detail = raw.slice(0, 200);
    try {
      detail = JSON.parse(raw)?.error?.message || detail;
    } catch {
      /* not JSON */
    }
    // Google's free tier gives speech a much smaller allowance than text.
    // Remember it so the next line of dialogue does not wait for it again.
    if (res.status === 429) {
      const hours = Number(/retry in\s+([\d.]+)h/i.exec(detail)?.[1] || 0);
      // The daily allowance comes back at midnight, so never wait longer
      // than that — the hint Google gives can be much longer.
      const untilReset = voiceQuotaStatus(config.voiceDailyBudget).resetAt - Date.now();
      const wait = Math.min(hours ? hours * 3600_000 : 60 * 60_000, Math.max(60_000, untilReset));
      blockModel(config.geminiTtsModel, wait, 'out of daily speech quota');
    }
    const error = new Error(`Gemini speech failed (${res.status}): ${detail}`);
    error.status = res.status === 429 ? 429 : 502;
    throw error;
  }

  const json = await res.json();
  const part = json?.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
  if (!part?.inlineData?.data) {
    const error = new Error('Gemini sent no audio');
    error.status = 502;
    throw error;
  }

  const pcm = Buffer.from(part.inlineData.data, 'base64');
  return pcmToWav(pcm, { sampleRate: sampleRateFromMime(part.inlineData.mimeType) });
}

/* ------------------------------------------------------------------ */
/*  OpenAI TTS — the best sounding, but it needs credits               */
/* ------------------------------------------------------------------ */

async function speakOpenAI(text, { voice, instructions, signal } = {}) {
  const res = await fetch(OPENAI_SPEECH_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${config.openaiApiKey}`,
    },
    body: JSON.stringify({
      model: config.openaiTtsModel,
      input: text.slice(0, 4000),
      voice: voice || config.sosoVoice,
      instructions: instructions || config.sosoVoiceInstructions,
      response_format: 'mp3',
    }),
    signal,
  });

  if (!res.ok) {
    const raw = await res.text().catch(() => '');
    let detail = raw.slice(0, 200);
    try {
      detail = JSON.parse(raw)?.error?.message || detail;
    } catch {
      /* not JSON */
    }
    // An account with no credits needs money, not time — do not ask it again
    // for a whole day.
    if (res.status === 429 && /no credits|insufficient_quota|billing/i.test(detail)) {
      blockModel('tts:openai', 24 * 3600_000, 'the account has no credits left');
    }
    const error = new Error(`OpenAI speech failed (${res.status}): ${detail}`);
    error.status = res.status === 429 ? 429 : 502;
    throw error;
  }

  return Buffer.from(await res.arrayBuffer());
}

/* ------------------------------------------------------------------ */
/*  Speaking                                                           */
/* ------------------------------------------------------------------ */

/**
 * Turn text into audio.
 *
 * Tries every provider in turn and returns the first one that works.
 *
 * @returns {Promise<{ audio: Buffer, contentType: string, provider: string }>}
 */
export async function speak(text, { voice, instructions, signal } = {}) {
  const clean = cleanForSpeech(text);
  if (!clean) {
    const error = new Error('There is nothing to say');
    error.status = 400;
    throw error;
  }

  const chain = providerChain();
  if (!chain.length) {
    const error = new Error('No speech key is set — add GEMINI_API_KEY or OPENAI_API_KEY to server/.env');
    error.status = 503;
    throw error;
  }

  // The free tier only allows a handful of voices a day — do not waste them.
  const quota = voiceQuotaStatus(config.voiceDailyBudget);
  if (quota.exhausted) {
    const hours = Math.max(1, Math.round((quota.resetAt - Date.now()) / 3600_000));
    const error = new Error(
      `Soso's own voice is used up for today (${quota.limit} a day) — it resets in about ${hours}h`,
    );
    error.status = 429;
    throw error;
  }

  const failures = [];
  for (const provider of chain) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30_000);
    if (signal) signal.addEventListener('abort', () => controller.abort(), { once: true });

    try {
      if (provider === 'gemini') {
        const audio = await speakGemini(clean, { voice, signal: controller.signal });
        spendVoiceQuota(config.voiceDailyBudget);
        return { audio, contentType: 'audio/wav', provider: 'gemini' };
      }
      const audio = await speakOpenAI(clean, { voice, instructions, signal: controller.signal });
      spendVoiceQuota(config.voiceDailyBudget);
      return { audio, contentType: 'audio/mpeg', provider: 'openai' };
    } catch (err) {
      if (err?.name === 'AbortError') {
        failures.push(`${provider}: timed out`);
        continue;
      }
      failures.push(`${provider}: ${err.message}`);
    } finally {
      clearTimeout(timer);
    }
  }

  const error = new Error(`Could not speak — ${failures.join(' | ')}`);
  error.status = 502;
  throw error;
}
