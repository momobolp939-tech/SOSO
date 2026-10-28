import { config } from '../config.js';
import { readModelBlocks, writeModelBlock } from '../quota.js';
import { getToolSchemas, executeTool } from '../tools.js';

const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages';
const OPENAI_URL = 'https://api.openai.com/v1/chat/completions';

/** Get tool schemas for function calling */
function getTools() {
  const schemas = getToolSchemas();
  return schemas.length ? schemas : undefined;
}

async function postJson(url, options, label) {
  const res = await fetchWithDefaults(url, options);
  const raw = await res.text();
  let json;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new Error(`${label} returned non-JSON (${res.status}): ${raw.slice(0, 300)}`);
  }
  if (!res.ok) {
    const detail =
      json?.error?.message ||
      json?.message ||
      (Array.isArray(json) ? JSON.stringify(json).slice(0, 300) : raw.slice(0, 300));
    throw new Error(`${label} HTTP ${res.status}: ${detail}`);
  }
  return json;
}

/**
 * Every provider call gets a hard ceiling so a hung API can never leave the
 * operator waiting. The timeout covers the first byte — once headers
 * arrive the stream is allowed to finish.
 * 
 * Optimized: reduced max first-byte timeout from 75s to 30s, added connection keep-alive
 */
function budgetSignal(budgetMs) {
  return AbortSignal.timeout(Math.max(3_000, Math.min(budgetMs ?? 60_000, 120_000)));
}

/**
 * Shared fetch options for connection reuse and performance.
 * Note: Connection/Keep-Alive headers are hop-by-hop and managed by the HTTP agent.
 * The `keepalive: true` fetch option allows requests to outlive the page context.
 */
const FETCH_DEFAULTS = {
  keepalive: true,
};

async function fetchWithDefaults(url, options = {}) {
  return fetch(url, {
    ...FETCH_DEFAULTS,
    ...options,
  });
}

/**
 * Read an SSE body and hand each JSON payload to `onEvent`.
 * Works for the Anthropic / OpenAI / Gemini event shapes.
 */
async function readEventStream(res, onEvent, label) {
  if (!res.body) throw new Error(`${label} returned no body`);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let index;
    while ((index = buffer.indexOf('\n\n')) !== -1) {
      const frame = buffer.slice(0, index);
      buffer = buffer.slice(index + 2);

      const line = frame
        .split('\n')
        .map((l) => l.trim())
        .find((l) => l.startsWith('data:'));
      if (!line) continue;

      const payload = line.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;

      let parsed;
      try {
        parsed = JSON.parse(payload);
      } catch {
        /* keep-alive frame */
        continue;
      }
      // Errors raised by the handler must not be swallowed here.
      onEvent(parsed);
    }
  }
}

function lastUserIndex(messages) {
  return messages.map((m) => m.role).lastIndexOf('user');
}

/* ------------------------------------------------------------------ */
/*  Anthropic                                                          */
/* ------------------------------------------------------------------ */

function anthropicWire(messages, images) {
  const lastUser = lastUserIndex(messages);
  return messages.map((m, i) => {
    const parts = [];
    if (i === lastUser && images.length) {
      for (const img of images) {
        parts.push({
          type: 'image',
          source: { type: 'base64', media_type: img.media_type, data: img.data },
        });
      }
    }
    parts.push({ type: 'text', text: m.content });
    return { role: m.role, content: parts };
  });
}

export const anthropic = {
  id: 'anthropic',
  label: 'Anthropic',
  supportsVision: true,
  available: () => Boolean(config.anthropicApiKey),

  async chat({ system, messages, images = [], maxTokens = 2000, budgetMs }) {
    const json = await postJson(
      ANTHROPIC_URL,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-api-key': config.anthropicApiKey,
          'anthropic-version': '2023-06-01',
        },
        signal: budgetSignal(budgetMs),
        body: JSON.stringify({
          model: config.anthropicModel,
          max_tokens: maxTokens,
          ...(system ? { system } : {}),
          messages: anthropicWire(messages, images),
        }),
      },
      'Anthropic',
    );

    const text = (json.content || [])
      .filter((part) => part.type === 'text')
      .map((part) => part.text)
      .join('\n')
      .trim();

    return { text, raw: json };
  },

  async stream({ system, messages, images = [], maxTokens = 2000, budgetMs }, onDelta) {
    const res = await fetchWithDefaults(ANTHROPIC_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': config.anthropicApiKey,
        'anthropic-version': '2023-06-01',
      },
      signal: budgetSignal(budgetMs),
      body: JSON.stringify({
        model: config.anthropicModel,
        max_tokens: maxTokens,
        ...(system ? { system } : {}),
        messages: anthropicWire(messages, images),
        stream: true,
      }),
    });

    if (!res.ok) {
      const raw = await res.text();
      throw new Error(`Anthropic HTTP ${res.status}: ${raw.slice(0, 250)}`);
    }

    let text = '';
    await readEventStream(
      res,
      (json) => {
        if (json.type === 'content_block_delta' && typeof json.delta?.text === 'string') {
          text += json.delta.text;
          onDelta(json.delta.text);
        }
      },
      'Anthropic',
    );

    return { text: text.trim(), raw: { streamed: true } };
  },
};

/* ------------------------------------------------------------------ */
/*  OpenAI                                                             */
/* ------------------------------------------------------------------ */

function openaiWire(messages, images) {
  const lastUser = lastUserIndex(messages);
  return messages.map((m, i) => {
    if (i !== lastUser || !images.length) {
      return { role: m.role, content: m.content };
    }
    const parts = [{ type: 'text', text: m.content }];
    for (const img of images) {
      parts.push({
        type: 'image_url',
        image_url: { url: `data:${img.media_type};base64,${img.data}` },
      });
    }
    return { role: m.role, content: parts };
  });
}

export const openai = {
  id: 'openai',
  label: 'OpenAI',
  supportsVision: true,
  available: () => Boolean(config.openaiApiKey),

  async chat({ system, messages, images = [], maxTokens = 2000, budgetMs, tools }) {
    const wire = openaiWire(messages, images);
    const body = {
      model: config.openaiModel,
      max_tokens: maxTokens,
      messages: system ? [{ role: 'system', content: system }, ...wire] : wire,
    };
    
    // Add tools if available and requested
    const availableTools = getTools();
    if (availableTools && tools !== false) {
      body.tools = availableTools;
      body.tool_choice = 'auto';
      console.log('[OpenAI] Tools passed:', availableTools.map(t => t.function.name).join(', '));
    }

    const json = await postJson(
      OPENAI_URL,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${config.openaiApiKey}`,
        },
        signal: budgetSignal(budgetMs),
        body: JSON.stringify(body),
      },
      'OpenAI',
    );

    const message = json.choices?.[0]?.message || {};
    
    // Handle tool calls
    if (message.tool_calls?.length) {
      const toolResults = [];
      for (const call of message.tool_calls) {
        const result = await executeTool(call.function.name, JSON.parse(call.function.arguments));
        toolResults.push({
          role: 'tool',
          tool_call_id: call.id,
          content: JSON.stringify(result)
        });
      }
      
      // Second request with tool results
      const secondBody = {
        model: config.openaiModel,
        max_tokens: maxTokens,
        messages: [
          ...(system ? [{ role: 'system', content: system }] : []),
          ...wire,
          message,
          ...toolResults
        ],
      };
      
      const secondJson = await postJson(
        OPENAI_URL,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${config.openaiApiKey}`,
          },
          signal: budgetSignal(budgetMs),
          body: JSON.stringify(secondBody),
        },
        'OpenAI',
      );
      
      const secondMessage = secondJson.choices?.[0]?.message || {};
      const text = String(secondMessage.content || secondMessage.reasoning || '').trim();
      return { text, raw: secondJson, toolCalls: message.tool_calls };
    }

    const text = String(message.content || message.reasoning || '').trim();
    return { text, raw: json };
  },

  async stream({ system, messages, images = [], maxTokens = 2000, budgetMs, tools }, onDelta) {
    const wire = openaiWire(messages, images);
    const body = {
      model: config.openaiModel,
      max_tokens: maxTokens,
      messages: system ? [{ role: 'system', content: system }, ...wire] : wire,
      stream: true,
    };
    
    const availableTools = getTools();
    if (availableTools && tools !== false) {
      body.tools = availableTools;
      body.tool_choice = 'auto';
    }
    
    const res = await fetchWithDefaults(OPENAI_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${config.openaiApiKey}`,
      },
      signal: budgetSignal(budgetMs),
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const raw = await res.text();
      throw new Error(`OpenAI HTTP ${res.status}: ${raw.slice(0, 250)}`);
    }

    let text = '';
    let toolCalls = [];
    
    await readEventStream(
      res,
      (json) => {
        const delta = json.choices?.[0]?.delta;
        if (delta?.content) {
          text += delta.content;
          onDelta(delta.content);
        }
        // Capture tool calls from streaming
        if (delta?.tool_calls) {
          for (const tc of delta.tool_calls) {
            const idx = tc.index || 0;
            if (!toolCalls[idx]) toolCalls[idx] = { id: '', name: '', arguments: '' };
            if (tc.id) toolCalls[idx].id = tc.id;
            if (tc.function?.name) toolCalls[idx].name = tc.function.name;
            if (tc.function?.arguments) toolCalls[idx].arguments += tc.function.arguments;
          }
        }
      },
      'OpenAI',
    );

    // Handle tool calls if any
    if (toolCalls.length) {
      const toolResults = [];
      for (const call of toolCalls) {
        if (call.name && call.arguments) {
          const result = await executeTool(call.name, JSON.parse(call.arguments));
          toolResults.push({
            role: 'tool',
            tool_call_id: call.id,
            content: JSON.stringify(result)
          });
        }
      }
      
      // Second request with tool results
      const secondBody = {
        model: config.openaiModel,
        max_tokens: maxTokens,
        messages: [
          ...(system ? [{ role: 'system', content: system }] : []),
          ...wire,
          { role: 'assistant', content: null, tool_calls: toolCalls.map(tc => ({
            id: tc.id,
            type: 'function',
            function: { name: tc.name, arguments: tc.arguments }
          })) },
          ...toolResults
        ],
      };
      
      const secondRes = await fetchWithDefaults(OPENAI_URL, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${config.openaiApiKey}`,
        },
        signal: budgetSignal(budgetMs),
        body: JSON.stringify(secondBody),
      });
      
      if (!secondRes.ok) {
        const raw = await secondRes.text();
        throw new Error(`OpenAI HTTP ${secondRes.status}: ${raw.slice(0, 250)}`);
      }
      
      const secondJson = await secondRes.json();
      const secondMessage = secondJson.choices?.[0]?.message || {};
      const finalText = String(secondMessage.content || secondMessage.reasoning || '').trim();
      return { text: finalText, raw: secondJson, toolCalls };
    }

    return { text: text.trim(), raw: { streamed: true }, toolCalls: [] };
  },
};

/* ------------------------------------------------------------------ */
/*  Google Gemini                                                      */
/* ------------------------------------------------------------------ */

function geminiContents(messages, images) {
  const lastUser = lastUserIndex(messages);
  return messages.map((m, i) => {
    const parts = [];
    if (i === lastUser && images.length) {
      for (const img of images) {
        parts.push({ inline_data: { mime_type: img.media_type, data: img.data } });
      }
    }
    parts.push({ text: m.content });
    return { role: m.role === 'assistant' ? 'model' : 'user', parts };
  });
}

export const gemini = {
  id: 'gemini',
  label: 'Gemini',
  supportsVision: true,
  available: () => Boolean(config.geminiApiKey),

  async chat({ system, messages, images = [], maxTokens = 2000, budgetMs, tools }) {
    const body = {
      ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
      contents: geminiContents(messages, images),
      generationConfig: {
        maxOutputTokens: Math.max(maxTokens, 2000),
      },
    };
    
    const availableTools = getTools();
    if (availableTools && tools !== false) {
      body.tools = availableTools.map(t => ({
        function_declarations: [{
          name: t.function.name,
          description: t.function.description,
          parameters: t.function.parameters
        }]
      }));
      body.tool_config = { function_calling_config: { mode: 'AUTO' } };
    }

    const { res } = await geminiFetch('generateContent', body, '', budgetMs);
    const json = await res.json();

    if (json?.error) {
      throw new Error(`Gemini: ${providerMessage(JSON.stringify(json.error), 'request failed')}`);
    }

    // Handle function calls
    const functionCalls = json.candidates?.[0]?.content?.parts?.filter(p => p.functionCall) || [];
    if (functionCalls.length) {
      console.log('[Gemini] Function calls:', functionCalls.map(fc => fc.functionCall));
      const functionResponses = [];
      for (const part of functionCalls) {
        const fc = part.functionCall;
        const args = typeof fc.args === 'string' ? JSON.parse(fc.args) : fc.args;
        const result = await executeTool(fc.name, args);
        const resultStr = result.success ? JSON.stringify(result.result) : JSON.stringify({ error: result.error });
        functionResponses.push({
          function_response: {
            name: fc.name,
            response: { content: resultStr }
          }
        });
      }
      
      // Second request with function results
      const secondBody = {
        ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
        contents: [
          ...geminiContents(messages, images),
          { role: 'model', parts: functionCalls.map(fc => ({ 
            function_call: { 
              name: fc.functionCall.name, 
              args: fc.functionCall.args,
              ...(fc.functionCall.thought_signature !== undefined ? { thought_signature: fc.functionCall.thought_signature } : {})
            } 
          })) },
          { role: 'user', parts: functionResponses.map(fr => ({ function_response: fr.function_response })) }
        ],
        generationConfig: {
          maxOutputTokens: Math.max(maxTokens, 2000),
        },
      };
      
      try {
        const { res: secondRes } = await geminiFetch('generateContent', secondBody, '', budgetMs);
        const secondJson = await secondRes.json();
        
        const text = (secondJson.candidates?.[0]?.content?.parts || [])
          .map((p) => p.text || '')
          .join('')
          .trim();
        
        if (!text) {
          throw new Error(`Gemini sent no text after tool call`);
        }
        
        return { text, raw: secondJson, toolCalls: functionCalls.map(p => p.functionCall) };
      } catch (err) {
        // If the second request fails, throw so the provider chain falls
        // through to the next available provider instead of returning a
        // canned error message.
        throw new Error(`Gemini tool result processing failed: ${err.message}`);
      }
    }

    const text = (json.candidates?.[0]?.content?.parts || [])
      .map((p) => p.text || '')
      .join('')
      .trim();

    if (!text) {
      throw new Error(
        `Gemini sent no text (${JSON.stringify(json).slice(0, 200)})`,
      );
    }

    return { text, raw: json, toolCalls: [] };
  },

  async stream({ system, messages, images = [], maxTokens = 2000, budgetMs, tools }, onDelta) {
    const body = {
      ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
      contents: geminiContents(messages, images),
      generationConfig: {
        maxOutputTokens: Math.max(maxTokens, 2000),
      },
    };
    
    const availableTools = getTools();
    if (availableTools && tools !== false) {
      body.tools = availableTools.map(t => ({
        function_declarations: [{
          name: t.function.name,
          description: t.function.description,
          parameters: t.function.parameters
        }]
      }));
      body.tool_config = { function_calling_config: { mode: 'AUTO' } };
    }

    const { res } = await geminiFetch('streamGenerateContent', body, 'alt=sse', budgetMs);

    let text = '';
    const rawFrames = [];

    await readEventStream(
      res,
      (json) => {
        // Google can report a quota failure as 200 with the error in the body.
        if (json?.error) {
          throw new Error(
            `Gemini: ${providerMessage(JSON.stringify(json.error), 'stream failed')}`,
          );
        }
        if (rawFrames.length < 4) {
          rawFrames.push(JSON.stringify(json).slice(0, 200));
        }
        const parts = json.candidates?.[0]?.content?.parts || [];
        for (const part of parts) {
          if (typeof part.text === 'string' && part.text) {
            text += part.text;
            onDelta(part.text);
          }
        }
      },
      'Gemini',
    );

    if (!text.trim()) {
      throw new Error(
        `Gemini sent no text (${rawFrames.length ? rawFrames[0] : 'empty stream'})`,
      );
    }

    return { text: text.trim(), raw: { streamed: true }, toolCalls: [] };
  },
};

/**
 * Pull the human-readable message out of a provider error body.
 * Google wraps its message in JSON, so dig it out rather than dumping the blob.
 */
function providerMessage(raw, fallback = '') {
  const text = String(raw || '');
  try {
    const parsed = JSON.parse(text);
    const message = parsed?.error?.message || parsed?.message;
    if (message) return String(message);
  } catch {
    /* not JSON */
  }
  return (fallback || text).slice(0, 200);
}

/**
 * Google retires model names without warning and the newest flash models go
 * into high demand often. Try the configured model first, then work down this
 * list.
 *
 * The order matters: Google's free tier meters **each model separately**, so a
 * model that has run out of quota says nothing about its neighbours. The
 * `*-flash-lite` variants are the quickest and answer vision, so they lead.
 * The bigger flash models come last — they are the ones that hit the daily
 * limit first, but their quota is independent and comes back on its own.
 */
const GEMINI_FALLBACKS = [
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-flash-lite-latest',
  'gemini-3.5-flash',
  'gemini-3.8-flash',
  'gemini-3.6-flash',
];

/**
 * Models that are known to be unusable right now, so Soso stops wasting his
 * whole request budget on them.
 *
 * `until` is when we may try again. A quota message says how long ("Please
 * retry in 12h22m"); a retired model is blocked for a day. The list is kept in
 * the database so a restart does not walk straight back into a dead model.
 */
const modelCooldowns = new Map();

/** Read the "retry in 12h22m41s" hint Google puts in a 429. */
function parseRetryAfter(raw) {
  const match = /retry in\s+([\d.]+h)?\s*([\d.]+m)?\s*([\d.]+s)?/i.exec(raw);
  if (!match) return 0;

  const hours = Number(match[1]?.replace('h', '')) || 0;
  const minutes = Number(match[2]?.replace('m', '')) || 0;
  const seconds = Number(match[3]?.replace('s', '')) || 0;

  const ms = (hours * 3600 + minutes * 60 + seconds) * 1000;
  return ms > 0 ? ms : 0;
}

function blockModel(model, ms, reason) {
  const until = Date.now() + Math.max(ms, 60_000);
  modelCooldowns.set(model, { until, reason });
  try {
    writeModelBlock(model, until, reason);
  } catch {
    /* the database is optional for this */
  }
}

/** Is this model still blocked? Returns the reason, or null when it is free. */
function modelBlocked(model) {
  const entry = modelCooldowns.get(model);
  if (!entry) return null;
  if (Date.now() >= entry.until) {
    modelCooldowns.delete(model);
    return null;
  }
  return entry.reason;
}

/** Load the blocks saved by an earlier run so they survive a restart. */
function loadModelBlocks() {
  try {
    for (const [model, entry] of Object.entries(readModelBlocks())) {
      modelCooldowns.set(model, entry);
    }
  } catch {
    /* the database is optional for this */
  }
}

loadModelBlocks();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * One request across the model chain.
 *
 * `budgetMs` caps the whole thing so a busy model can never make Soso hang:
 * each attempt may use most of the remaining budget to produce its first byte,
 * and once the headers are in the stream is allowed to run to completion.
 *
 * A model that answers with a daily-quota error is remembered and skipped
 * until Google says it is worth trying again, so one exhausted model does not
 * eat the whole request.
 * 
 * Optimized: reduced max first-byte timeout from 75s to 30s
 */
async function geminiFetch(method, body, extraQuery = '', budgetMs = 90_000) {
  const all = [...new Set([config.geminiModel, ...GEMINI_FALLBACKS])].filter(Boolean);
  const candidates = all.filter((model) => !modelBlocked(model));
  const list = candidates.length ? candidates : all.slice(0, 1);

  const deadline = Date.now() + budgetMs;
  let lastError = null;

  for (const model of list) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;

      const url =
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}` +
        `:${method}?${extraQuery ? `${extraQuery}&` : ''}key=${encodeURIComponent(config.geminiApiKey)}`;

      const controller = new AbortController();
      // Reduced max first-byte timeout from 75s to 30s for faster fallback
      const firstByteMs = Math.max(5_000, Math.min(30_000, Math.floor(remaining * 0.5)));
      const timer = setTimeout(() => controller.abort(), firstByteMs);

      try {
        const res = await fetchWithDefaults(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
          signal: controller.signal,
        });

        if (res.ok) {
          clearTimeout(timer);
          return { res, model };
        }

        const raw = await res.text();
        clearTimeout(timer);
        lastError = new Error(
          `Gemini HTTP ${res.status}: ${providerMessage(raw, `model ${model} is unavailable`)}`,
        );

        // A retired or unknown model — move straight to the next name.
        if (/no longer available|not found|is not found|404|not supported/i.test(raw)) {
          blockModel(model, 24 * 3600_000, 'retired');
          break;
        }

        // A daily quota will not recover in a second — remember it and try
        // another model.
        if (res.status === 429) {
          const retryIn = parseRetryAfter(raw);
          blockModel(model, retryIn || 3600_000, 'daily quota spent');
          break;
        }

        // Busy servers are worth one more go.
        if (res.status >= 500) {
          if (attempt === 0) {
            await sleep(1200);
            continue;
          }
        }
        break;
      } catch (err) {
        clearTimeout(timer);
        lastError = err;
        if (attempt === 0 && Date.now() < deadline) {
          await sleep(1200);
          continue;
        }
        break;
      }
    }
  }

  throw lastError ?? new Error('Gemini request failed');
}

/* ------------------------------------------------------------------ */
/*  OpenRouter                                                         */
/* ------------------------------------------------------------------ */

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';

/** Known-good free models, used if the live catalogue cannot be read. */
const OPENROUTER_FREE_FALLBACKS = [
  // Vision-capable free models
  'google/gemma-4-26b-a4b-it:free',
  'google/gemma-4-31b-it:free',
  'nvidia/nemotron-3.5-super-vl:free',
  // Text-only free models (fallback)
  'nvidia/nemotron-3.5-super-vl:free',
  'nvidia/nemotron-3.5-lightning:free',
  'nvidia/nemotron-3.5-content-safety:free',
  'nvidia/nemotron-3-ultra-550b-a55b:free',
  'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
  'nvidia/nemotron-3-super-120b-a12b:free',
  'google/gemma-4-26b-a4b-it:free',
  'google/gemma-4-31b-it:free',
  'cohere/north-mini-code:free',
  'liquid/lfm-2.5-2.6b:free',
  'poolside/laguna-s-2.1:free',
  'poolside/laguna-xs-2.1:free',
  'thinkingmachines/inkling:free',
  'thinkingmachines/inkling-small:free',
  'dots-studio/dots-3-note-preview:free',
  'xingchen-agi/xing4.0-29b-a4b:free',
  'recursive/flint-v1.0:free',
];

let openrouterModels = { list: null, checkedAt: 0 };

/**
 * OpenRouter hosts dozens of free models (id ends in ":free"). Discover the
 * ones that can actually look at images so the camera keeps working on the
 * free tier, and cache the answer for an hour.
 */
async function openrouterFreeModels() {
  const now = Date.now();
  if (openrouterModels.list && now - openrouterModels.checkedAt < 3_600_000) {
    return openrouterModels.list;
  }

  let list = OPENROUTER_FREE_FALLBACKS;

  // Models known to be deprecated/removed from OpenRouter (keep updated)
  const DEPRECATED_MODELS = new Set([
    'meta-llama/llama-3.2-11b-vision-instruct:free',
    'qwen/qwen-2.5-vl-7b-instruct:free',
    'google/gemini-2.0-flash-exp:free',
    'deepseek/deepseek-chat-v3-0324:free',
    'meta-llama/llama-3.1-405b-instruct:free',
    'google/gemini-1.5-flash:free',
    'google/gemini-1.5-flash-8b:free',
  ]);

  try {
    const res = await fetch('https://openrouter.ai/api/v1/models', {
      headers: { Authorization: `Bearer ${config.openrouterApiKey}` },
      signal: AbortSignal.timeout(8000),
    });

    if (res.ok) {
      const json = await res.json();
      const free = (json.data || [])
        .filter((m) => String(m.id).endsWith(':free'))
        .filter((m) => !DEPRECATED_MODELS.has(String(m.id)))
        .map((m) => String(m.id));

      const vision = (json.data || [])
        .filter(
          (m) =>
            String(m.id).endsWith(':free') &&
            (m.architecture?.input_modalities || []).includes('image'),
        )
        .filter((m) => !DEPRECATED_MODELS.has(String(m.id)))
        .map((m) => String(m.id));

      // Vision models first, then any other free model as a text fallback.
      const merged = [...new Set([...vision, ...free])];
      if (merged.length) list = merged.slice(0, 12);
    }
  } catch {
    /* catalogue unavailable — use the static list */
  }

  openrouterModels = { list, checkedAt: now };
  return list;
}

async function openrouterModelList() {
  if (config.openrouterModel) {
    return config.openrouterModel
      .split(',')
      .map((m) => m.trim())
      .filter(Boolean);
  }
  return openrouterFreeModels();
}

export const openrouter = {
  id: 'openrouter',
  label: 'OpenRouter',
  supportsVision: true,
  available: () => Boolean(config.openrouterApiKey),

  async chat({ system, messages, images = [], maxTokens = 2000, budgetMs, tools }) {
    const models = await openrouterModelList();
    const wire = openaiWire(messages, images);
    
    const body = {
      model: models[0],
      models: models.length > 1 ? models.slice(0, 3) : undefined,
      route: models.length > 1 ? 'fallback' : undefined,
      max_tokens: Math.max(maxTokens, 2000),
      messages: system ? [{ role: 'system', content: system }, ...wire] : wire,
    };
    
    const availableTools = getTools();
    if (availableTools && tools !== false) {
      body.tools = availableTools;
      body.tool_choice = 'auto';
    }

    const json = await postJson(
      OPENROUTER_URL,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${config.openrouterApiKey}`,
          'http-referer': 'https://localhost/soso',
          'x-title': 'Soso',
        },
        signal: budgetSignal(budgetMs),
        body: JSON.stringify(body),
      },
      'OpenRouter',
    );

    const message = json.choices?.[0]?.message || {};
    
    // Handle tool calls
    if (message.tool_calls?.length) {
      const toolResults = [];
      for (const call of message.tool_calls) {
        const result = await executeTool(call.function.name, JSON.parse(call.function.arguments));
        toolResults.push({
          role: 'tool',
          tool_call_id: call.id,
          content: JSON.stringify(result)
        });
      }
      
      // Second request with tool results
      const secondBody = {
        model: models[0],
        models: models.length > 1 ? models.slice(0, 3) : undefined,
        route: models.length > 1 ? 'fallback' : undefined,
        max_tokens: Math.max(maxTokens, 2000),
        messages: [
          ...(system ? [{ role: 'system', content: system }] : []),
          ...wire,
          message,
          ...toolResults
        ],
      };
      
      const secondJson = await postJson(
        OPENROUTER_URL,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${config.openrouterApiKey}`,
            'http-referer': 'https://localhost/soso',
            'x-title': 'Soso',
          },
          signal: budgetSignal(budgetMs),
          body: JSON.stringify(secondBody),
        },
        'OpenRouter',
      );
      
      const secondMessage = secondJson.choices?.[0]?.message || {};
      const text = String(secondMessage.content || secondMessage.reasoning || '').trim();
      return { text, raw: secondJson, toolCalls: message.tool_calls };
    }

    const text = String(message.content || message.reasoning || '').trim();
    return { text, raw: json };
  },

  async stream({ system, messages, images = [], maxTokens = 2000, budgetMs, tools }, onDelta) {
    const models = await openrouterModelList();
    const wire = openaiWire(messages, images);
    
    const body = {
      model: models[0],
      models: models.length > 1 ? models.slice(0, 3) : undefined,
      route: models.length > 1 ? 'fallback' : undefined,
      max_tokens: Math.max(maxTokens, 2000),
      messages: system ? [{ role: 'system', content: system }, ...wire] : wire,
      stream: true,
    };
    
    const availableTools = getTools();
    if (availableTools && tools !== false) {
      body.tools = availableTools;
      body.tool_choice = 'auto';
    }

    const res = await fetchWithDefaults(OPENROUTER_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${config.openrouterApiKey}`,
        'http-referer': 'https://localhost/soso',
        'x-title': 'Soso',
      },
      signal: budgetSignal(budgetMs),
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const raw = await res.text();
      throw new Error(`OpenRouter HTTP ${res.status}: ${providerMessage(raw, raw.slice(0, 180))}`);
    }

    let text = '';
    let reasoning = '';
    let toolCalls = [];
    
    await readEventStream(
      res,
      (json) => {
        if (json?.error) {
          throw new Error(`OpenRouter: ${providerMessage(JSON.stringify(json.error), 'stream failed')}`);
        }
        const delta = json.choices?.[0]?.delta || {};
        const piece = typeof delta.content === 'string' ? delta.content : '';
        const thought = typeof delta.reasoning === 'string' ? delta.reasoning : '';
        if (thought) reasoning += thought;
        if (piece) {
          text += piece;
          onDelta(piece);
        }
        // Capture tool calls from streaming
        if (delta?.tool_calls) {
          for (const tc of delta.tool_calls) {
            const idx = tc.index || 0;
            if (!toolCalls[idx]) toolCalls[idx] = { id: '', name: '', arguments: '' };
            if (tc.id) toolCalls[idx].id = tc.id;
            if (tc.function?.name) toolCalls[idx].name = tc.function.name;
            if (tc.function?.arguments) toolCalls[idx].arguments += tc.function.arguments;
          }
        }
      },
      'OpenRouter',
    );

    // Handle tool calls if any
    if (toolCalls.length) {
      const toolResults = [];
      for (const call of toolCalls) {
        if (call.name && call.arguments) {
          const result = await executeTool(call.name, JSON.parse(call.arguments));
          toolResults.push({
            role: 'tool',
            tool_call_id: call.id,
            content: JSON.stringify(result)
          });
        }
      }
      
      // Second request with tool results
      const secondBody = {
        model: models[0],
        models: models.length > 1 ? models.slice(0, 3) : undefined,
        route: models.length > 1 ? 'fallback' : undefined,
        max_tokens: Math.max(maxTokens, 2000),
        messages: [
          ...(system ? [{ role: 'system', content: system }] : []),
          ...wire,
          { role: 'assistant', content: null, tool_calls: toolCalls.map(tc => ({
            id: tc.id,
            type: 'function',
            function: { name: tc.name, arguments: tc.arguments }
          })) },
          ...toolResults
        ],
      };
      
      const secondRes = await fetchWithDefaults(OPENROUTER_URL, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${config.openrouterApiKey}`,
          'http-referer': 'https://localhost/soso',
          'x-title': 'Soso',
        },
        signal: budgetSignal(budgetMs),
        body: JSON.stringify(secondBody),
      });
      
      if (!secondRes.ok) {
        const raw = await secondRes.text();
        throw new Error(`OpenRouter HTTP ${secondRes.status}: ${raw.slice(0, 250)}`);
      }
      
      const secondJson = await secondRes.json();
      const secondMessage = secondJson.choices?.[0]?.message || {};
      const finalText = String(secondMessage.content || secondMessage.reasoning || '').trim();
      return { text: finalText, raw: secondJson, toolCalls };
    }

    const final = text.trim() || reasoning.trim();
    if (!final) throw new Error('OpenRouter sent no text');

    if (!text.trim() && reasoning.trim()) onDelta(reasoning.trim());

    return { text: final, raw: { streamed: true }, toolCalls: [] };
  },
};

/* ------------------------------------------------------------------ */
/*  Ollama (fully local)                                               */
/* ------------------------------------------------------------------ */

export const ollama = {
  id: 'ollama',
  label: 'Ollama',
  supportsVision: true,
  available: () => Boolean(config.ollamaUrl),

  async chat({ system, messages, images = [], maxTokens = 2000, budgetMs }) {
    const json = await postJson(
      `${config.ollamaUrl}/api/chat`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        signal: budgetSignal(budgetMs),
        body: JSON.stringify({
          model: config.ollamaModel,
          messages: ollamaWire(system, messages, images),
          stream: false,
          options: { num_predict: maxTokens },
        }),
      },
      'Ollama',
    );

    const text = (json.message?.content || json.response || '').trim();
    return { text, raw: json };
  },

  async stream({ system, messages, images = [], maxTokens = 2000, budgetMs }, onDelta) {
    const res = await fetchWithDefaults(`${config.ollamaUrl}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal: budgetSignal(budgetMs),
      body: JSON.stringify({
        model: config.ollamaModel,
        messages: ollamaWire(system, messages, images),
        stream: true,
        options: { num_predict: maxTokens },
      }),
    });

    if (!res.ok) {
      const raw = await res.text();
      throw new Error(`Ollama HTTP ${res.status}: ${raw.slice(0, 250)}`);
    }

    let text = '';
    if (res.body) {
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let index;
        while ((index = buffer.indexOf('\n')) !== -1) {
          const line = buffer.slice(0, index).trim();
          buffer = buffer.slice(index + 1);
          if (!line) continue;
          try {
            const json = JSON.parse(line);
            const chunk = json.message?.content;
            if (typeof chunk === 'string' && chunk) {
              text += chunk;
              onDelta(chunk);
            }
          } catch {
            /* ignore */
          }
        }
      }
    }

    return { text: text.trim(), raw: { streamed: true } };
  },
};

function ollamaWire(system, messages, images) {
  const lastUser = lastUserIndex(messages);
  const wire = messages.map((m, i) => ({
    role: m.role,
    content: m.content,
    ...(i === lastUser && images.length ? { images: images.map((img) => img.data) } : {}),
  }));
  return system ? [{ role: 'system', content: system }, ...wire] : wire;
}
