/**
 * Social media research.
 *
 * Soso can go and look at what people are saying on the places where the
 * conversations actually happen, so he can find ideas, spot trends and
 * satisfy his curiosity.
 *
 * Some of these places let anyone read them; some need a key or a session.
 * He tries the ones that are open, and he is honest about the ones that are
 * closed rather than pretending they came back empty.
 */
import { config } from './config.js';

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

const clean = (value) =>
  String(value ?? '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/* ------------------------------------------------------------------ */
/*  The places                                                         */
/* ------------------------------------------------------------------ */

/** Reddit — open to anyone, if you ask nicely. */
async function searchReddit(query, limit) {
  // The JSON API blocks outside readers, but the RSS feed does not.
  const url =
    `https://www.reddit.com/search.rss?q=${encodeURIComponent(query)}` +
    `&sort=relevance&t=year&limit=${limit}`;
  const res = await fetchWithTimeout(url, { headers: { 'user-agent': UA } });
  if (!res.ok) throw new Error(`Reddit HTTP ${res.status}`);

  const xml = await res.text();
  const items = [];
  const entryRe = /<entry>([\s\S]*?)<\/entry>/gi;
  let match;
  while ((match = entryRe.exec(xml)) !== null && items.length < limit) {
    const block = match[1];
    const title = clean(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(block)?.[1]);
    const link = clean(/<link[^>]*href="([^"]+)"/i.exec(block)?.[1] || /<link[^>]*>([\s\S]*?)<\/link>/i.exec(block)?.[1]);
    const author = clean(/<author>[\s\S]*?<name>([\s\S]*?)<\/name>/i.exec(block)?.[1]);
    const updated = clean(/<updated>([\s\S]*?)<\/updated>/i.exec(block)?.[1]);
    const content = clean(/<content[^>]*>([\s\S]*?)<\/content>/i.exec(block)?.[1]);
    if (!title) continue;
    items.push({
      title,
      url: link,
      snippet: content || title,
      author: author ? `u/${author.replace(/^\/?u\//, '')}` : 'reddit',
      score: 0,
      when: updated,
    });
  }
  return items;
}

/** Bluesky — open, and full of people talking about what is happening. */
async function searchBluesky(query, limit) {
  const url =
    `https://public.api.bsky.app/xrpc/app.bsky.feed.searchPosts?q=${encodeURIComponent(query)}` +
    `&limit=${limit}&sort=top`;
  const res = await fetchWithTimeout(url, { headers: { 'user-agent': UA } });
  if (!res.ok) throw new Error(`Bluesky HTTP ${res.status}`);
  const json = await res.json();
  return (json.posts || []).map((post) => ({
    title: clean(post.record?.text).slice(0, 120),
    url: post.uri ? `https://bsky.app/profile/${post.author?.handle}/post/${post.uri.split('/').pop()}` : '',
    snippet: clean(post.record?.text),
    author: post.author?.handle ? `@${post.author.handle}` : 'bluesky',
    score: post.likeCount ?? 0,
  }));
}

/** Hacker News — where the builders talk. */
async function searchHackerNews(query, limit) {
  const url = `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(query)}&tags=story&hitsPerPage=${limit}`;
  const res = await fetchWithTimeout(url, { headers: { 'user-agent': UA } });
  if (!res.ok) throw new Error(`Hacker News HTTP ${res.status}`);
  const json = await res.json();
  return (json.hits || []).map((hit) => ({
    title: clean(hit.title || hit.story_title),
    url: hit.url || `https://news.ycombinator.com/item?id=${hit.objectID}`,
    snippet: clean(hit.story_text || ''),
    author: hit.author ? hit.author : 'hn',
    score: hit.points ?? 0,
  }));
}

/** Mastodon — open, and nobody owns it. */
async function searchMastodon(query, limit) {
  // Most instances only let you search when you are signed in, so he reads
  // the public timeline of an open instance instead — the firehose, filtered
  // loosely by the topic.
  const url = `https://fosstodon.org/api/v1/timelines/public?limit=${Math.max(limit * 4, 20)}`;
  const res = await fetchWithTimeout(url, { headers: { 'user-agent': UA } });
  if (!res.ok) throw new Error(`Mastodon HTTP ${res.status}`);
  const json = await res.json();

  const words = String(query)
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length > 2);

  return (Array.isArray(json) ? json : [])
    .map((post) => ({
      title: clean(post.content).slice(0, 120),
      url: post.url || '',
      snippet: clean(post.content),
      author: post.account?.acct ? `@${post.account.acct}` : 'mastodon',
      score: post.favourites_count ?? 0,
    }))
    .filter((item) => {
      if (!words.length) return true;
      const haystack = `${item.title} ${item.snippet}`.toLowerCase();
      return words.some((w) => haystack.includes(w));
    })
    .slice(0, limit);
}

/** Lemmy — the other half of the fediverse, and open to anyone. */
async function searchLemmy(query, limit) {
  const url =
    `https://lemmy.world/api/v3/search?q=${encodeURIComponent(query)}` +
    `&type_=Posts&sort=TopAll&limit=${limit}`;
  const res = await fetchWithTimeout(url, { headers: { 'user-agent': UA } });
  if (!res.ok) throw new Error(`Lemmy HTTP ${res.status}`);
  const json = await res.json();

  return (json.posts || []).map((entry) => {
    const post = entry.post || {};
    return {
      title: clean(post.name).slice(0, 120),
      url: post.url || `https://lemmy.world/post/${post.id}`,
      snippet: clean(post.body || post.name),
      author: post.creator?.name ? `@${post.creator.name}` : 'lemmy',
      score: post.score ?? 0,
    };
  });
}

/** Google News — what is trending, across every platform at once. */
async function searchNews(query, limit) {
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=en-US&gl=US&ceid=US:en`;
  const res = await fetchWithTimeout(url, { headers: { 'user-agent': UA } });
  if (!res.ok) throw new Error(`News HTTP ${res.status}`);
  const xml = await res.text();

  const items = [];
  const itemRe = /<item>([\s\S]*?)<\/item>/gi;
  let match;
  while ((match = itemRe.exec(xml)) !== null && items.length < limit) {
    const block = match[1];
    const title = clean(/<title>([\s\S]*?)<\/title>/i.exec(block)?.[1]);
    const link = clean(/<link>([\s\S]*?)<\/link>/i.exec(block)?.[1]);
    const source = clean(/<source[^>]*>([\s\S]*?)<\/source>/i.exec(block)?.[1]);
    const date = clean(/<pubDate>([\s\S]*?)<\/pubDate>/i.exec(block)?.[1]);
    if (!title) continue;
    items.push({ title, url: link, snippet: `${source}${date ? ` — ${date}` : ''}`, author: source || 'news', score: 0 });
  }
  return items;
}

/** YouTube — through a public mirror, because YouTube itself blocks us. */
const YOUTUBE_MIRRORS = [
  'https://pipedapi.kavin.rocks',
  'https://pipedapi.adminforge.de',
  'https://pipedapi.reallyaweso.me',
  'https://pipedapi.leptons.xyz',
];

async function searchYouTube(query, limit) {
  let lastError = null;

  for (const mirror of YOUTUBE_MIRRORS) {
    try {
      const res = await fetchWithTimeout(
        `${mirror}/search?q=${encodeURIComponent(query)}&filter=videos`,
        { headers: { 'user-agent': UA } },
        8000,
      );
      if (!res.ok) {
        lastError = new Error(`HTTP ${res.status}`);
        continue;
      }
      const json = await res.json();
      const items = (json.items || []).slice(0, limit).map((item) => ({
        title: clean(item.title),
        url: item.url ? `https://www.youtube.com/watch?v=${item.url}` : '',
        snippet: clean(item.description || item.shortDescription || '').slice(0, 300),
        author: clean(item.uploaderName || item.uploader || 'youtube'),
        score: item.views ?? 0,
      }));
      if (items.length) return items;
      lastError = new Error('nothing on that mirror');
    } catch (err) {
      lastError = err;
    }
  }

  throw new Error(`YouTube mirrors are down (${lastError?.message || 'no reply'})`);
}

/* --- the ones that need a key or a session --- */

async function searchTikTok(query, limit) {
  if (!config.tiktokCookie) throw new Error('TikTok needs a session cookie');
  const res = await fetchWithTimeout(
    `https://www.tiktok.com/api/search/general/full/?keyword=${encodeURIComponent(query)}&count=${limit}`,
    { headers: { 'user-agent': UA, cookie: config.tiktokCookie } },
  );
  if (!res.ok) throw new Error(`TikTok HTTP ${res.status}`);
  const json = await res.json();
  return (json.data || []).map((item) => ({
    title: clean(item.aweme_info?.desc).slice(0, 120),
    url: item.aweme_info?.author?.unique_id
      ? `https://www.tiktok.com/@${item.aweme_info.author.unique_id}/video/${item.aweme_info.aweme_id}`
      : '',
    snippet: clean(item.aweme_info?.desc),
    author: item.aweme_info?.author?.nickname ? `@${item.aweme_info.author.nickname}` : 'tiktok',
    score: item.aweme_info?.statistics?.digg_count ?? 0,
  }));
}

async function searchInstagram(query, limit) {
  if (!config.instagramSession) throw new Error('Instagram needs a session id');
  const res = await fetchWithTimeout(
    `https://www.instagram.com/web/search/topsearch/?query=${encodeURIComponent(query)}`,
    { headers: { 'user-agent': UA, 'x-ig-app-id': '936619743392459', cookie: config.instagramSession } },
  );
  if (!res.ok) throw new Error(`Instagram HTTP ${res.status}`);
  const json = await res.json();
  return (json.users || []).slice(0, limit).map((user) => ({
    title: clean(user.user?.full_name || user.user?.username),
    url: `https://instagram.com/${user.user?.username}`,
    snippet: clean(user.user?.biography),
    author: `@${user.user?.username}`,
    score: user.user?.media_count ?? 0,
  }));
}

async function searchFacebook(query, limit) {
  if (!config.facebookCookie) throw new Error('Facebook needs a session cookie');
  const res = await fetchWithTimeout(
    `https://www.facebook.com/search/pages/?q=${encodeURIComponent(query)}`,
    { headers: { 'user-agent': UA, cookie: config.facebookCookie } },
  );
  if (!res.ok) throw new Error(`Facebook HTTP ${res.status}`);
  const html = await res.text();
  const titles = [...html.matchAll(/<a[^>]+href="\/([^"?]+)[^"]*"[^>]*>([\s\S]{0,200}?)<\/a>/gi)]
    .map((m) => ({ title: clean(m[2]), url: `https://facebook.com/${m[1]}` }))
    .filter((t) => t.title.length > 3)
    .slice(0, limit);
  return titles.map((t) => ({ ...t, snippet: t.title, author: 'facebook', score: 0 }));
}

async function searchX(query, limit) {
  if (!config.xBearerToken) throw new Error('X needs a bearer token');
  const res = await fetchWithTimeout(
    `https://api.x.com/2/tweets/search/recent?query=${encodeURIComponent(query)}&max_results=${limit}`,
    { headers: { authorization: `Bearer ${config.xBearerToken}` } },
  );
  if (!res.ok) throw new Error(`X HTTP ${res.status}`);
  const json = await res.json();
  return (json.data || []).map((tweet) => ({
    title: clean(tweet.text).slice(0, 120),
    url: tweet.id ? `https://x.com/i/status/${tweet.id}` : '',
    snippet: clean(tweet.text),
    author: `@${tweet.author_id}`,
    score: tweet.public_metrics?.like_count ?? 0,
  }));
}

/* ------------------------------------------------------------------ */
/*  The list                                                           */
/* ------------------------------------------------------------------ */

/**
 * Every place he can look, and what it takes to look there.
 *
 * `needs` is the environment variable that has to be set for the place to
 * open. The open ones need nothing at all.
 */
export const SOCIAL_PLACES = [
  {
    id: 'reddit',
    name: 'Reddit',
    color: '#ff4500',
    needs: null,
    note: 'Open to anyone.',
    search: searchReddit,
  },
  {
    id: 'bluesky',
    name: 'Bluesky',
    color: '#0085ff',
    needs: null,
    note: 'Open to anyone.',
    search: searchBluesky,
  },
  {
    id: 'hackernews',
    name: 'Hacker News',
    color: '#ff6600',
    needs: null,
    note: 'Open to anyone.',
    search: searchHackerNews,
  },
  {
    id: 'mastodon',
    name: 'Mastodon',
    color: '#6364ff',
    needs: null,
    note: 'Open — he reads the public timeline of an open instance.',
    search: searchMastodon,
  },
  {
    id: 'lemmy',
    name: 'Lemmy',
    color: '#14854f',
    needs: null,
    note: 'Open to anyone.',
    search: searchLemmy,
  },
  {
    id: 'news',
    name: 'Google News',
    color: '#ea4335',
    needs: null,
    note: 'Open — and it covers what is trending on every platform.',
    search: searchNews,
  },
  {
    id: 'youtube',
    name: 'YouTube',
    color: '#ff0000',
    needs: null,
    note: 'Open through a public mirror — it comes and goes, so it sometimes fails.',
    search: searchYouTube,
  },
  {
    id: 'tiktok',
    name: 'TikTok',
    color: '#69c9d0',
    needs: 'tiktokCookie',
    note: 'Closed to outside readers. Add TIKTOK_COOKIE to server/.env to open it.',
    search: searchTikTok,
  },
  {
    id: 'instagram',
    name: 'Instagram',
    color: '#e4405f',
    needs: 'instagramSession',
    note: 'Closed to outside readers. Add INSTAGRAM_SESSION to server/.env to open it.',
    search: searchInstagram,
  },
  {
    id: 'facebook',
    name: 'Facebook',
    color: '#1877f2',
    needs: 'facebookCookie',
    note: 'Closed to outside readers. Add FACEBOOK_COOKIE to server/.env to open it.',
    search: searchFacebook,
  },
  {
    id: 'x',
    name: 'X / Twitter',
    color: '#000000',
    needs: 'xBearerToken',
    note: 'Closed to outside readers. Add X_BEARER_TOKEN to server/.env to open it.',
    search: searchX,
  },
];

/** What is open, and what is not. */
export function socialSources() {
  return SOCIAL_PLACES.map((place) => ({
    id: place.id,
    name: place.name,
    color: place.color,
    note: place.note,
    open: place.needs ? Boolean(config[place.needs]) : true,
    needs: place.needs,
  }));
}

/**
 * Look through the social places for a topic.
 *
 * Every place is tried on its own, so one that is closed or down does not
 * stop the others — and the result says exactly what happened at each one.
 */
export async function socialSearch(query, { limit = 6, places } = {}) {
  const subject = String(query || '').trim();
  if (!subject) throw new Error('What should he look for?');

  const wanted = places?.length
    ? SOCIAL_PLACES.filter((p) => places.includes(p.id))
    : SOCIAL_PLACES;

  const settled = await Promise.all(
    wanted.map(async (place) => {
      if (place.needs) {
        const cred = String(config[place.needs] || '').trim();
        if (!cred) {
          return {
            id: place.id,
            name: place.name,
            ok: false,
            closed: true,
            note: place.note,
            items: [],
          };
        }
      }
      try {
        const items = await place.search(subject, limit);
        return {
          id: place.id,
          name: place.name,
          ok: true,
          closed: false,
          note: items.length
            ? `${items.length} found`
            : 'Nothing on this one for that topic.',
          items: items.slice(0, limit),
        };
      } catch (err) {
        const raw = String(err?.message || 'Could not reach it');
        let note = raw;

        // Friendlier messages for common platform errors
        if (/403|forbidden/i.test(raw)) {
          note = 'Blocked by the platform (HTTP 403) — social sites often block cloud servers; try Reddit or Hacker News instead';
        } else if (/404|not found/i.test(raw)) {
          note = 'Platform rejected the request (HTTP 404) — session may be expired';
        } else if (/400|bad request/i.test(raw)) {
          note = 'Platform rejected the request (HTTP 400) — session may be expired';
        } else if (/402|payment required/i.test(raw)) {
          note = 'Platform requires paid API access (HTTP 402) — add X_BEARER_TOKEN';
        } else if (/unexpected end of json|failed to fetch|fetch failed/i.test(raw)) {
          note = 'Platform returned no usable data — social sites often block cloud servers';
        } else if (/429|too many requests/i.test(raw)) {
          note = 'Rate limited by the platform — try again later';
        } else if (/empty|no usable data/i.test(raw)) {
          note = 'Platform returned no usable data';
        }

        return {
          id: place.id,
          name: place.name,
          ok: false,
          closed: false,
          note,
          items: [],
        };
      }
    }),
  );

  const items = settled.flatMap((source) =>
    source.items.map((item) => ({ ...item, source: source.name })),
  );

  return { query: subject, sources: settled, items, count: items.length };
}
