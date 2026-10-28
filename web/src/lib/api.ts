import { requestCache, deduplicate, getTtsCache, setTtsCache } from './cache';

export interface BrainFailure {
  label: string;
  error: string;
}

/** One post from a social platform. */
export interface SocialItem {
  title: string;
  url: string;
  snippet: string;
  author: string;
  score: number;
  source?: string;
}

function getApiBase(): string {
  const envBase = import.meta.env.VITE_API_BASE as string | undefined;
  if (envBase) return '';

  const { hostname } = window.location;
  const isDefaultHost = hostname === 'localhost' || hostname === '127.0.0.1';

  return '';
}

const BASE = getApiBase();

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const isGet = !init || init.method === 'GET' || init.method === undefined;
  const cacheKey = isGet ? path : undefined;
  
  if (isGet && cacheKey) {
    return requestCache.get<T>(cacheKey, () => doRequest(path, init), 15_000);
  }
  
  return doRequest(path, init);
}

async function doRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}/api${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });

  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { error: text.slice(0, 300) };
  }

  if (!res.ok) {
    const message =
      (data as { error?: string })?.error || `Request failed (${res.status})`;
    throw new Error(message);
  }

  return data as T;
}

const post = <T>(path: string, body: unknown) =>
  deduplicate(`POST:${path}:${JSON.stringify(body)}`, () => 
    request<T>(path, { method: 'POST', body: JSON.stringify(body) })
  );

/** A request that is not allowed to fail loudly — used for background work. */
const quiet = <T>(path: string, init?: RequestInit): Promise<T | null> =>
  request<T>(path, init).catch(() => null);

export const api = {
  status: () => request<import('@/types').ServerStatus>('/status'),

  chat: (text: string, mode: 'text' | 'voice' = 'text') =>
    post<{
      reply: string;
      provider: string;
      context: string;
      failures?: BrainFailure[];
      commands?: import('@/types').Command[];
    }>('/chat', { text, mode }),

  vision: (image: string, prompt?: string) =>
    post<import('@/types').VisionResult>('/vision', { image, prompt }),

  memory: (limit = 50, offset = 0) => request<{
    facts: import('@/types').Fact[];
    observations: import('@/types').Observation[];
    ideas: import('@/types').Idea[];
    research: import('@/types').ResearchEntry[];
    chats: { id: number; ts: number; role: string; content: string; mode: string }[];
  }>(`/memory?limit=${limit}&offset=${offset}`),

  searchMemory: (q: string, limit = 40) =>
    request<{
      query: string;
      observations: import('@/types').Observation[];
      facts: import('@/types').Fact[];
      ideas: import('@/types').Idea[];
      research: import('@/types').ResearchEntry[];
    }>(`/memory/search?q=${encodeURIComponent(q)}&limit=${limit}`),

  clearMemory: () => request<{ ok: boolean }>('/memory', { method: 'DELETE' }),

  research: (topic: string, observationId?: number | null, note?: string) =>
    post<{
      id: number;
      topic: string;
      summary: string;
      keyFacts: string[];
      urls: string[];
      engine: string;
    }>('/research', { topic, observationId: observationId ?? null, note: note ?? '' }),

  ideas: () => request<{ ideas: import('@/types').Idea[] }>('/ideas'),

  generateIdeas: (topic: string, observationId?: number | null, researchId?: number | null) =>
    post<{ topic: string; ideas: import('@/types').Idea[] }>('/ideas/generate', {
      topic,
      observationId: observationId ?? null,
      researchId: researchId ?? null,
    }),

  updateIdea: (id: number, status: string) =>
    request<import('@/types').Idea>(`/ideas/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),

  /* ---------------- power, profile, links ---------------- */

  power: (on: boolean) => post<{ power: boolean }>('/power', { on }),

  setIdeasEnabled: (on: boolean) =>
    post<{ ideasEnabled: boolean }>('/ideas/toggle', { on }),

  profile: () => request<{ profile: import('@/types').Profile }>('/profile'),

  saveProfile: (patch: Partial<import('@/types').Profile>) =>
    request<{ profile: import('@/types').Profile }>('/profile', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  overview: () => request<import('@/types').MemoryOverview>('/memory/overview'),

  archived: (limit = 100) =>
    request<{
      facts: unknown[];
      ideas: unknown[];
      observations: unknown[];
    }>(`/memory/archived?limit=${limit}`),

  updateFact: (
    id: number,
    patch: { subject?: string; predicate?: string; object?: string },
  ) =>
    request<import('@/types').Fact>(`/memory/facts/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  archive: (table: string, id: number, archived = true) =>
    post<{ table: string; id: number; archived: boolean }>('/memory/archive', {
      table,
      id,
      archived,
    }),

  open: (url: string) => post<import('@/types').LinkUnderstanding>('/open', { url }),

  breakTime: () =>
    post<{ idea: unknown; message: string; understanding?: unknown }>('/break', {}),

  runAutonomy: (topic?: string) =>
    post<{ ok: boolean }>('/autonomy/run', topic ? { topic } : {}),

  /* ---------------- voice ---------------- */

  voice: () => request<import('@/types').VoiceStatus>('/voice'),

  /* ---------------- reflection ---------------- */

  /** Ask Soso to think over everything he holds and report back. */
  reflect: () =>
    post<import('@/types').Reflection>('/reflect', {}),

  /** Every reflection he has written. */
  reflections: () =>
    request<{ reflections: import('@/types').Reflection[] }>('/reflections'),

  /* ---------------- errors ---------------- */

  /** Everything that has gone wrong, kept so it can be looked at later. */
  errors: () => request<{ errors: import('@/types').ErrorEntry[] }>('/errors'),

  /** Tell the server something went wrong on this side. */
  reportError: (entry: {
    source: string;
    message: string;
    detail?: string;
    hint?: string;
    severity?: string;
  }) => quiet<{ id: number; ok: boolean }>('/errors', {
    method: 'POST',
    body: JSON.stringify(entry),
  }),

  /** Clear the error history. */
  clearErrors: () => request<{ ok: boolean }>('/errors', { method: 'DELETE' }),

  /* ---------------- social media ---------------- */

  /** Which places he can look, and which need a key. */
  socialSources: () =>
    request<{
      sources: {
        id: string;
        name: string;
        color: string;
        note: string;
        open: boolean;
        needs: string | null;
      }[];
    }>('/social/sources'),

  /** Go and look through the social places for a topic. */
  socialSearch: (topic: string, places?: string[]) =>
    post<{
      query: string;
      count: number;
      sources: { id: string; name: string; ok: boolean; closed: boolean; note: string; items: SocialItem[] }[];
      items: SocialItem[];
    }>('/social', { topic, places }),

  /* ---------------- memory management ---------------- */

  /** Everything Soso is holding, so it can be managed. */
  memoryInventory: () => request<Record<string, unknown>>('/memory/inventory'),

  /** Delete specific memories for good. */
  deleteMemories: (table: string, ids: number[]) =>
    post<{ ok: boolean; removed: number }>('/memory/delete', { table, ids }),

  /** Clear everything he holds, or one kind of it. */
  clearMemories: (table: string | null) =>
    post<{ ok: boolean; cleared: string }>('/memory/clear', { table }),
};

/**
 * Ask the server for spoken audio.
 *
 * The server turns the sentence into an MP3 with a real text-to-speech model,
 * which is far better than the browser's own voice — and works on machines
 * where no speech voice is installed at all.
 * 
 * Caches audio responses to avoid regenerating the same speech.
 */
export async function speakAudio(text: string, signal?: AbortSignal): Promise<Blob> {
  // Use default voice from localStorage or 'marin'
  const voice = localStorage.getItem('soso.voice') || 'marin';
  
  // Check cache first
  const cached = getTtsCache(text, voice);
  if (cached) return cached;

  const res = await fetch(`${BASE}/api/speak`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, voice }),
    signal,
  });

  if (!res.ok) {
    const raw = await res.text().catch(() => '');
    let message = raw.slice(0, 200);
    try {
      message = JSON.parse(raw)?.error || message;
    } catch {
      /* not JSON */
    }
    throw new Error(message || `Speech failed (${res.status})`);
  }

  const blob = await res.blob();
  
  // Cache the result
  setTtsCache(text, voice, blob);
  
  return blob;
}

export const imageUrl = (id: number) => `${BASE}/api/observations/${id}/image`;

/**
 * Talk to Soso with the reply arriving token by token.
 * Falls back to the plain endpoint if streaming is unavailable.
 */
export async function streamChat(
  text: string,
  mode: 'text' | 'voice' = 'text',
  onDelta: (chunk: string, full: string) => void,
): Promise<{
  reply: string;
  provider?: string;
  failures?: BrainFailure[];
  commands?: import('@/types').Command[];
}> {
  let res: Response;
  try {
    res = await fetch(`${BASE}/api/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, mode }),
    });
  } catch {
    const fallback = await api.chat(text, mode);
    onDelta(fallback.reply, fallback.reply);
    return fallback;
  }

  if (!res.ok || !res.body) {
    const fallback = await api.chat(text, mode);
    onDelta(fallback.reply, fallback.reply);
    return fallback;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let full = '';
  let failures: BrainFailure[] = [];
  let provider: string | undefined;
  let commands: import('@/types').Command[] = [];

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let index;
    while ((index = buffer.indexOf('\n\n')) !== -1) {
      const frame = buffer.slice(0, index);
      buffer = buffer.slice(index + 2);

      const typeMatch = /^event: (.+)$/m.exec(frame);
      const dataMatch = /^data: (.+)$/m.exec(frame);
      if (!typeMatch || !dataMatch) continue;

      const type = typeMatch[1].trim();
      let data: {
        text?: string;
        reply?: string;
        error?: string;
        provider?: string;
        failures?: BrainFailure[];
        commands?: import('@/types').Command[];
      };
      try {
        data = JSON.parse(dataMatch[1]);
      } catch {
        continue;
      }

      if (type === 'delta') {
        full += data.text || '';
        onDelta(data.text || '', full);
      } else if (type === 'done') {
        provider = data.provider;
        failures = data.failures ?? [];
        commands = data.commands ?? [];
      } else if (type === 'error') {
        throw new Error(data.error || 'The stream failed');
      }
    }
  }

  return { reply: full, provider, failures, commands };
}
