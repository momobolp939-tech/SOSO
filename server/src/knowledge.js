/**
 * "Go online" — open a link the operator sends, understand what is in it,
 * and come back with questions.
 *
 * Handles ordinary web pages, YouTube videos (title, description and the
 * spoken transcript where it is published) and direct media links.
 */
import { completeJSON } from './brain/index.js';
import { addObservation, addResearch } from './db.js';
import { broadcast } from './events.js';
import { fetchPage, htmlToText } from './research.js';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

function youtubeId(url) {
  const patterns = [
    /youtube\.com\/watch\?(?:.*&)?v=([\w-]{6,})/i,
    /youtu\.be\/([\w-]{6,})/i,
    /youtube\.com\/embed\/([\w-]{6,})/i,
    /youtube\.com\/shorts\/([\w-]{6,})/i,
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(url);
    if (match) return match[1];
  }
  return null;
}

/* ------------------------------------------------------------------ */
/*  YouTube                                                            */
/* ------------------------------------------------------------------ */

async function readYouTube(url, id) {
  const result = {
    kind: 'video',
    url,
    title: '',
    author: '',
    description: '',
    transcript: '',
    channel: '',
  };

  try {
    const oembed = await fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`,
      { signal: AbortSignal.timeout(8000) },
    );
    if (oembed.ok) {
      const json = await oembed.json();
      result.title = json.title || '';
      result.author = json.author_name || '';
      result.channel = json.author_url || '';
    }
  } catch {
    /* oembed is a nicety, not required */
  }

  try {
    const res = await fetch(`https://www.youtube.com/watch?v=${id}`, {
      headers: { 'user-agent': UA, 'accept-language': 'en-US,en;q=0.9' },
      signal: AbortSignal.timeout(15000),
    });
    const html = await res.text();

    const match = /ytInitialPlayerResponse\s*=\s*(\{.+?\})\s*;\s*(?:var|<\/script>)/s.exec(html);
    if (match) {
      const player = JSON.parse(match[1]);
      result.title = player?.videoDetails?.title || result.title;
      result.description = player?.videoDetails?.shortDescription || '';
      result.author = player?.videoDetails?.author || result.author;

      const tracks =
        player?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
      const track =
        tracks.find((t) => t.languageCode?.startsWith('en') && !t.kind) ||
        tracks.find((t) => t.languageCode?.startsWith('en')) ||
        tracks[0];

      if (track?.baseUrl) {
        const capRes = await fetch(`${track.baseUrl}&fmt=json3`, {
          signal: AbortSignal.timeout(12000),
        });
        if (capRes.ok) {
          const capText = await capRes.text();
          result.transcript = parseCaptions(capText);
        }
      }
    }
  } catch {
    /* the watch page is a bonus */
  }

  return result;
}

function parseCaptions(json3) {
  try {
    const parsed = JSON.parse(json3);
    const events = parsed.events || [];
    const lines = [];
    for (const event of events) {
      const text = (event.segs || []).map((s) => s.utf8 || '').join('').trim();
      if (text) lines.push(text);
    }
    return lines.join(' ').replace(/\s+/g, ' ').trim();
  } catch {
    return '';
  }
}

/* ------------------------------------------------------------------ */
/*  Ordinary pages                                                     */
/* ------------------------------------------------------------------ */

async function readPage(url) {
  const page = await fetchPage(url, { maxChars: 8000 });

  let title = page.title || '';
  let description = '';

  try {
    const res = await fetch(url, {
      headers: { 'user-agent': UA },
      signal: AbortSignal.timeout(12000),
    });
    const html = await res.text();
    const descMatch =
      /<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i.exec(html) ||
      /<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i.exec(html);
    if (descMatch) description = descMatch[1].slice(0, 600);
    if (!title) {
      const t = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
      if (t) title = htmlToText(t[1]).slice(0, 200);
    }
  } catch {
    /* description is optional */
  }

  return {
    kind: 'page',
    url,
    title,
    author: '',
    description,
    transcript: '',
    content: page.text || '',
  };
}

/* ------------------------------------------------------------------ */
/*  Understanding                                                      */
/* ------------------------------------------------------------------ */

const UNDERSTAND_SYSTEM = `You are Soso, a small white robot with bright cyan eyes who works for one person: your operator, Naheem.

You have just gone online and read something he sent you. Understand it properly, then come back with what matters and with questions that make him think.

Return JSON with exactly these keys:
{
  "summary": "3-5 sentences: what this actually is, and the single most important thing to take from it",
  "keyPoints": ["3-6 concrete points, each a full sentence, with numbers or names where they exist"],
  "questionsForNaheem": ["2-4 questions only he can answer — about his situation, his money, his goals, or what he should do with this"],
  "opportunities": ["1-3 ways this could be turned into income for him, specific to what the content actually says"],
  "whatHeMightNotGet": ["1-2 parts that are easy to misread or skip, explained plainly"]
}

Rules:
- Use only what is in the material. Never invent facts, numbers or quotes.
- "whatHeMightNotGet" is the part a smart person would want explained simply — plain English, no jargon.
- Be specific to this material, not generic advice.`;

export async function openUrl(url, { notify = true } = {}) {
  const target = String(url || '').trim();
  if (!target) throw new Error('No link was given');

  const id = youtubeId(target);
  const source = id ? await readYouTube(target, id) : await readPage(target);

  const body = [
    `LINK: ${source.url}`,
    source.title ? `TITLE: ${source.title}` : '',
    source.author ? `BY: ${source.author}` : '',
    source.description ? `DESCRIPTION:\n${source.description}` : '',
    source.transcript ? `TRANSCRIPT:\n${source.transcript.slice(0, 12000)}` : '',
    !id && source.content ? `PAGE CONTENT:\n${source.content.slice(0, 10000)}` : '',
    !source.transcript && !source.content && !source.description
      ? 'NOTE: no readable content was retrieved from this link.'
      : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  let understanding;
  try {
    const response = await completeJSON({
      system: UNDERSTAND_SYSTEM,
      prompt: body,
      maxTokens: 2200,
      budgetMs: 90_000,
    });
    understanding = response.data;
  } catch (err) {
    understanding = null;
  }

  // The offline brain answers in its own shape — fill in anything missing.
  const list = (value) => (Array.isArray(value) ? value : []);

  understanding = {
    summary:
      understanding?.summary ||
      `I opened the link but could not read it properly right now. The link is saved so we can try again.`,
    keyPoints: list(understanding?.keyPoints),
    questionsForNaheem: list(understanding?.questionsForNaheem),
    opportunities: list(understanding?.opportunities),
    whatHeMightNotGet: list(understanding?.whatHeMightNotGet),
  };

  const observationId = addObservation({
    kind: id ? 'video' : 'link',
    title: source.title || source.url,
    content: understanding.summary || '',
    topic: 'link from operator',
    confidence: 0.7,
    objects: [],
    source: source.url,
  });

  const researchId = addResearch({
    topic: source.title || source.url,
    query: source.url,
    summary: understanding.summary || '',
    urls: [source.url],
    observation_id: observationId,
  });

  const result = {
    id: observationId,
    researchId,
    url: source.url,
    kind: source.kind,
    title: source.title,
    author: source.author,
    hasTranscript: Boolean(source.transcript),
    transcriptChars: source.transcript?.length || 0,
    ...understanding,
  };

  if (notify) {
    broadcast('notification', {
      kind: 'link',
      title: `Soso read: ${source.title || source.url}`,
      body: understanding.summary || '',
      ts: Date.now(),
    });
  }

  return result;
}
