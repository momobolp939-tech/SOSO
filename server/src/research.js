import { config } from './config.js';
import { completeJSON } from './brain/index.js';
import { RESEARCH_SYSTEM } from './brain/prompts.js';
import { addResearch } from './db.js';
import { broadcast } from './events.js';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

async function fetchWithTimeout(url, options = {}, timeoutMs = 12000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export function htmlToText(html) {
  return String(html)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\/(p|div|li|br|h[1-6]|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;/gi, "'")
    .replace(/&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

const decodeEntities = (value) =>
  String(value)
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&nbsp;/gi, ' ');

function normaliseDuckDuckGoUrl(href) {
  if (!href) return '';
  try {
    const parsed = new URL(href, 'https://duckduckgo.com');
    const target = parsed.searchParams.get('uddg');
    return target ? decodeURIComponent(target) : parsed.href;
  } catch {
    return href;
  }
}

/* ------------------------------------------------------------------ */
/*  Search engines                                                     */
/* ------------------------------------------------------------------ */

async function searchTavily(query) {
  const res = await fetchWithTimeout('https://api.tavily.com/search', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      api_key: config.tavilyApiKey,
      query,
      search_depth: 'basic',
      max_results: 6,
      include_answer: false,
    }),
  });
  if (!res.ok) throw new Error(`Tavily HTTP ${res.status}`);
  const json = await res.json();
  return (json.results || []).map((r) => ({
    title: r.title || '',
    url: r.url || '',
    snippet: r.content || '',
  }));
}

async function searchBrave(query) {
  const res = await fetchWithTimeout(
    `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=6`,
    { headers: { 'x-subscription-token': config.braveApiKey, accept: 'application/json' } },
  );
  if (!res.ok) throw new Error(`Brave HTTP ${res.status}`);
  const json = await res.json();
  return (json.web?.results || []).map((r) => ({
    title: r.title || '',
    url: r.url || '',
    snippet: r.description || '',
  }));
}

async function searchSerper(query) {
  const res = await fetchWithTimeout('https://google.serper.dev/search', {
    method: 'POST',
    headers: { 'X-API-KEY': config.serperApiKey, 'content-type': 'application/json' },
    body: JSON.stringify({ q: query, num: 6 }),
  });
  if (!res.ok) throw new Error(`Serper HTTP ${res.status}`);
  const json = await res.json();
  return (json.organic || []).map((r) => ({
    title: r.title || '',
    url: r.link || '',
    snippet: r.snippet || '',
  }));
}

async function searchDuckDuckGo(query) {
  const res = await fetchWithTimeout('https://html.duckduckgo.com/html/', {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      'user-agent': UA,
      'accept-language': 'en-US,en;q=0.9',
    },
    body: new URLSearchParams({ q: query }).toString(),
  });
  if (!res.ok) throw new Error(`DuckDuckGo HTTP ${res.status}`);
  const html = await res.text();

  const results = [];
  const anchorRe = /<a[^>]+class="[^"]*result__a[^"]*"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  const snippetRe = /<a[^>]+class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;

  const snippets = [];
  let match;
  while ((match = snippetRe.exec(html)) !== null) {
    snippets.push(htmlToText(match[1]));
  }

  let index = 0;
  while ((match = anchorRe.exec(html)) !== null && results.length < 8) {
    const title = htmlToText(match[2]);
    if (!title) continue;
    results.push({
      title: decodeEntities(title),
      url: normaliseDuckDuckGoUrl(match[1]),
      snippet: decodeEntities(snippets[index] || ''),
    });
    index += 1;
  }
  return results;
}

async function searchWikipedia(query) {
  const url =
    'https://en.wikipedia.org/w/api.php?action=query&format=json&list=search&srlimit=5&srsearch=' +
    encodeURIComponent(query);
  const res = await fetchWithTimeout(url, { headers: { 'user-agent': 'Soso/1.0 (research bot)' } });
  if (!res.ok) throw new Error(`Wikipedia HTTP ${res.status}`);
  const json = await res.json();
  return (json.query?.search || []).map((r) => ({
    title: r.title,
    url: `https://en.wikipedia.org/wiki/${encodeURIComponent(r.title.replace(/ /g, '_'))}`,
    snippet: htmlToText(r.snippet || ''),
  }));
}

/**
 * Try the configured engines in order of quality, falling back to the free
 * ones. Wikipedia is always appended as a stable encyclopedic anchor.
 */
export async function webSearch(query, { limit = 6 } = {}) {
  const engines = [];
  if (config.tavilyApiKey) engines.push(['Tavily', searchTavily]);
  if (config.braveApiKey) engines.push(['Brave', searchBrave]);
  if (config.serperApiKey) engines.push(['Serper', searchSerper]);
  engines.push(['DuckDuckGo', searchDuckDuckGo]);

  let results = [];
  let used = null;
  let lastError = null;

  for (const [name, fn] of engines) {
    try {
      const found = await fn(query);
      if (found.length) {
        results = found;
        used = name;
        break;
      }
    } catch (err) {
      lastError = err;
    }
  }

  if (!results.length) {
    try {
      results = await searchWikipedia(query);
      used = 'Wikipedia';
    } catch (err) {
      lastError = err;
    }
  }

  if (!results.length && lastError) {
    throw new Error(`Search failed: ${lastError.message}`);
  }

  // de-duplicate by url
  const seen = new Set();
  const unique = results.filter((r) => {
    const key = r.url.split('#')[0];
    if (!r.url || seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  return { engine: used || 'none', results: unique.slice(0, limit) };
}

/* ------------------------------------------------------------------ */
/*  Page reading                                                       */
/* ------------------------------------------------------------------ */

export async function fetchPage(url, { maxChars = 4000 } = {}) {
  try {
    const res = await fetchWithTimeout(url, {
      headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml' },
      redirect: 'follow',
    });
    if (!res.ok) return { url, title: '', text: '', error: `HTTP ${res.status}` };
    const html = await res.text();
    const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
    const title = titleMatch ? decodeEntities(htmlToText(titleMatch[1])) : '';
    const text = htmlToText(html).slice(0, maxChars);
    return { url, title, text };
  } catch (err) {
    return { url, title: '', text: '', error: err.message };
  }
}

/* ------------------------------------------------------------------ */
/*  Research task                                                      */
/* ------------------------------------------------------------------ */

export async function researchTopic({
  topic,
  observationId = null,
  note = '',
  maxPages = 3,
  notify = true,
  includeSocial = true,
}) {
  const subject = String(topic || '').trim();
  if (!subject) throw new Error('A topic is required');

  const queries = [
    subject,
    `${subject} market size 2026`,
    `${subject} how to make money monetization`,
  ];

  const collected = [];
  const urls = [];
  let engine = 'none';

  for (const query of queries) {
    let search;
    try {
      search = await webSearch(query, { limit: 5 });
    } catch {
      continue;
    }
    engine = search.engine;
    for (const hit of search.results) {
      if (urls.includes(hit.url)) continue;
      urls.push(hit.url);
      collected.push({ ...hit, query });
    }
    if (collected.length >= 6) break;
  }

  const pages = [];
  for (const hit of collected.slice(0, maxPages)) {
    const page = await fetchPage(hit.url, { maxChars: 3000 });
    pages.push({
      url: hit.url,
      title: page.title || hit.title,
      text: page.text || hit.snippet,
      error: page.error || null,
    });
  }

  // What people are saying about it right now.
  let social = null;
  if (includeSocial) {
    try {
      const { socialSearch } = await import('./social.js');
      social = await socialSearch(subject, { limit: 4 });
    } catch (err) {
      social = { query: subject, sources: [], items: [], count: 0, error: err.message };
    }
  }

  const excerpt = [
    `TOPIC: ${subject}`,
    note ? `OPERATOR NOTE: ${note}` : '',
    '',
    'SEARCH RESULTS:',
    ...collected
      .slice(0, 8)
      .map((r, i) => `${i + 1}. ${r.title}\n   ${r.url}\n   ${r.snippet}`.trim()),
    '',
    'PAGE EXCERPTS:',
    ...pages.map(
      (p, i) =>
        `--- ${i + 1}. ${p.title || p.url} (${p.url}) ---\n${(p.text || '(no readable text)').slice(0, 2500)}`,
    ),
    social?.items?.length
      ? [
          '',
          'WHAT PEOPLE ARE SAYING ABOUT IT RIGHT NOW (social media):',
          ...social.items
            .slice(0, 14)
            .map(
              (item, i) =>
                `${i + 1}. [${item.source}] ${item.title}\n   ${item.url}\n   ${item.snippet}`.trim(),
            ),
        ]
      : '',
  ]
    .filter(Boolean)
    .join('\n');

  let result = null;
  let provider = 'none';
  try {
    const response = await completeJSON({
      system: RESEARCH_SYSTEM,
      prompt: excerpt,
      maxTokens: 2200,
    });
    result = response.data;
    provider = response.provider;
  } catch (err) {
    result = {
      summary:
        `Soso searched the web for "${subject}" but could not summarise the pages (${err.message}). Raw findings were saved.`,
      keyFacts: collected.slice(0, 5).map((r) => `${r.title} — ${r.url}`),
      marketSignals: [],
      queries,
    };
  }

  const id = addResearch({
    topic: subject,
    query: queries.join(' | '),
    summary: result.summary || '',
    urls: urls.slice(0, 12),
    observation_id: observationId,
  });

  if (notify) {
    broadcast('research', {
      id,
      topic: subject,
      summary: result.summary || '',
      keyFacts: result.keyFacts || [],
      urls: urls.slice(0, 12),
      ts: Date.now(),
    });
  }

  return {
    id,
    topic: subject,
    summary: result.summary || '',
    keyFacts: result.keyFacts || [],
    marketSignals: result.marketSignals || [],
    queries: result.queries || queries,
    urls: urls.slice(0, 12),
    engine,
    social: social
      ? {
          sources: social.sources,
          items: social.items.slice(0, 20),
        }
      : null,
    pages: pages.map((p) => ({ url: p.url, title: p.title, error: p.error })),
    provider,
  };
}
