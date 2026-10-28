import { config } from '../config.js';

/**
 * The offline brain. Runs with zero API keys so Soso is never dead weight:
 * he still captures frames, keeps records, searches the web and files ideas —
 * he just thinks with rules instead of a frontier model.
 */

const KEYWORDS = [
  {
    match: /coffee|espresso|cafe|café|latte|brew|roast/i,
    topic: 'specialty coffee',
    ideas: [
      {
        title: 'Micro-roaster subscription for local cafes',
        thesis:
          'Small cafes buy green beans inconsistently and hate ordering samples. A curated 500g/month roast subscription at a premium price gives them predictable supply and a story to put on the wall.',
        monetise: ['Monthly subscription (retainer)', 'One-off bag markup', 'Equipment referral commission'],
        steps: ['Source 3 small roasters with wholesale prices', 'Build a 1-page PDF price sheet', 'DM 20 cafes with a free sample bag'],
      },
      {
        title: 'Cafe-side "best in town" content page',
        thesis:
          'Rank local cafes on taste, price and wifi. Traffic is the product; cafes pay to be listed and pay again for placement.',
        monetise: ['Sponsored listing', 'Pay-per-lead coupon', 'Display ad network'],
        steps: ['Photograph 30 cafes with owner permission', 'Score on a consistent rubric', 'Launch a one-page directory'],
      },
    ],
  },
  {
    match: /gpu|chip|server|data ?center|nvidia|cuda|hpc|hardware/i,
    topic: 'AI hardware',
    ideas: [
      {
        title: 'GPU capacity broker for indie researchers',
        thesis:
          'Researchers with one consumer GPU cannot scale; small startups cannot afford a cluster. Act as the broker between idle GPUs and burst workloads.',
        monetise: ['15-25% take rate per rental', 'Setup + teardown fee', 'Priority-lane premium'],
        steps: ['Map spare GPUs on HuggingFace/community servers', 'Write a simple rental agreement', 'Pilot with 5 researchers'],
      },
      {
        title: 'Inference cost consultancy',
        thesis:
          'Teams overpay on inference by 2-5x. A fixed-fee audit that benchmarks their exact workload and hands back a cheaper routing plan.',
        monetise: ['Fixed audit fee', 'Implementation retainer', 'Performance-linked bonus'],
        steps: ['Benchmark vLLM vs hosted APIs', 'Build a one-page savings calculator', 'Sell to 10 seed-stage teams'],
      },
    ],
  },
  {
    match: /phone|mobile|iphone|android|app|screenshot/i,
    topic: 'mobile apps',
    ideas: [
      {
        title: 'Screenshot-to-shopping-link service',
        thesis:
          'Someone shows Soso a product photo. Turn that into a price-comparison link the moment they ask.',
        monetise: ['Affiliate commission per click', 'White-label API for creators'],
        steps: ['Build the capture flow (this app already has it)', 'Add affiliate feeds', 'Share demo clips'],
      },
      {
        title: 'Micro-SaaS for app-specific pain',
        thesis:
          'Screenshots often expose a missing feature in someone\'s app. Cluster the requests and sell the fix.',
        monetise: ['Monthly micro-SaaS', 'One-off build fee'],
        steps: ['Collect 50 screenshots', 'Cluster pain points', 'Ship the smallest paid fix'],
      },
    ],
  },
  {
    match: /plant|leaf|tree|garden|flower|succulent/i,
    topic: 'plants',
    ideas: [
      {
        title: 'Plant-doctor identification service',
        thesis:
          'People photograph sad leaves weekly. Identify the plant + disease, sell the right treatment and the products.',
        monetise: ['Per-diagnosis fee', 'Product affiliate', 'Care-plan subscription'],
        steps: ['Build a 30-species visual reference', 'Partner with a garden supply store', 'Post free diagnosis teasers'],
      },
      {
        title: 'Neighbourhood plant swap marketplace',
        thesis:
          'Local plant swapping is already happening in private groups. Give it a map, a trust score and a listing fee.',
        monetise: ['Listing fee', 'Featured placement', 'Sponsored nursery'],
        steps: ['Recruit 3 plant shops', 'Build a simple map + chat', 'Run the first swap day'],
      },
    ],
  },
];

const GENERIC = [
  {
    title: 'Niche intelligence brief for this topic',
    thesis:
      'Most people only need the two most useful facts and a shortcut. Package a weekly brief on this topic and sell it to people who would rather pay than search.',
    monetise: ['Paid newsletter', 'Premium archive access', 'Sponsorship slots'],
    steps: ['Write 10 one-page briefs', 'Post 3 free samples', 'Convert readers to paid'],
  },
  {
    title: 'Done-for-you "research pack"',
    thesis:
      'Turn everything Soso learns about this topic into a downloadable pack: comparison tables, shortlist, pitfalls, and a starter checklist.',
    monetise: ['One-off pack price', 'Subscription to new packs', 'B2B licence'],
    steps: ['Automate the pack generation', 'Design one clean PDF template', 'Seed with 20 free samples'],
  },
  {
    title: 'Micro-tool that answers one question about this topic',
    thesis:
      'Strip the topic down to the single question people ask most and make a tiny tool that answers it instantly.',
    monetise: ['Freemium SaaS', 'Usage-based pricing', 'White-label licensing'],
    steps: ['Find the top 10 questions asked in forums', 'Ship a one-screen tool', 'Charge after 50 free uses'],
  },
];

export const local = {
  id: 'local',
  label: 'Offline brain',
  supportsVision: false,
  available: () => true,

  async chat({ system, messages, images = [], json, failures = [] }) {
    const prompt = messages.map((m) => m.content).join('\n');
    const wantsJson = json || /return json/i.test(system || '');

    if (wantsJson) {
      return {
        text: JSON.stringify(localJson(prompt, images.length, failures)),
        raw: { offline: true },
      };
    }

    return { text: localText(prompt, images.length, failures), raw: { offline: true } };
  },
};

/**
 * Turn provider failures into one honest sentence.
 * "No model attached" and "the model was busy" are very different problems
 * and Soso must not pretend they are the same.
 */
export function describeFailures(failures = []) {
  if (!failures.length) return '';

  return failures.map((f) => `${f.label}: ${cleanReason(f.error)}`).join(' | ');
}

/** Keep punctuation tidy — provider messages often end in a full stop. */
function sentence(text) {
  const cleaned = String(text)
    .replace(/\.{2,}/g, '.')
    .replace(/\s+\./g, '.')
    .trim();
  return cleaned.endsWith('.') ? cleaned : `${cleaned}.`;
}

/**
 * Pull the human-readable part out of a provider error. Google wraps its
 * message in a JSON body, so dig that out rather than dumping the blob.
 */
function cleanReason(raw) {
  let text = String(raw || 'unknown error');

  const brace = text.indexOf('{');
  if (brace !== -1) {
    try {
      const parsed = JSON.parse(text.slice(brace));
      const message = parsed?.error?.message || parsed?.message;
      if (message) text = String(message);
    } catch {
      /* not JSON — keep the raw text */
    }
  }

  // A daily quota is the most common cause and deserves a plain answer.
  if (/quota|too many requests|rate limit/i.test(text)) {
    const reset = /retry in ([^.\n]+)/i.exec(text);
    return reset
      ? `daily quota exhausted — resets in ${reset[1].trim()}`
      : 'daily quota exhausted';
  }

  return text
    .replace(/^[A-Za-z ]+ HTTP \d+: /, '')
    .replace(/^(Gemini|Anthropic|OpenAI|Ollama|Offline brain):\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160);
}

function localJson(prompt, imageCount, failures = []) {
  const topic = detectTopic(prompt);
  const lower = prompt.toLowerCase();
  const trouble = describeFailures(failures);

  if (/identify|what is this|what do you see|describe|look at/i.test(lower) && imageCount > 0) {
    return {
      observation: trouble
        ? `Frame captured and stored, but I could not look at it — ${sentence(trouble)} The frame is in my memory bank; try again in a moment and I will name it.`
        : 'Frame captured and stored. The offline brain has no vision model attached, so it cannot name what is in the picture yet — attach an ANTHROPIC_API_KEY, OPENAI_API_KEY, GEMINI_API_KEY or run Ollama with a vision model and Soso will start naming things.',
      objects: [],
      text: [],
      topic,
      confidence: trouble ? 0.1 : 0.15,
      questions: ['What brand or model is this?', 'What is it used for?', 'Could this be sold, made or shared?'],
    };
  }

  if (/IDEA TITLE:|break/i.test(prompt)) {
    const title = /IDEA TITLE: (.+)/.exec(prompt)?.[1]?.trim() || 'that idea';
    const thesis = /THESIS: (.+)/.exec(prompt)?.[1]?.trim() || '';
    const steps = /STEPS: (.+)/.exec(prompt)?.[1]?.split('|').map((s) => s.trim()) || [];

    return {
      opening: `I am looking at the idea I saved — "${title}" — while I am on my break.`,
      questionsForHim: [
        'What do you actually think about this one?',
        'How would we bring it to life with what you have right now?',
        'What am I missing that only you can answer?',
      ],
      hardPart: 'The part of this I am least sure about.',
      plainExplanation: thesis
        ? `Let me put it plainly: ${thesis}`
        : 'I cannot read my own notes properly right now, so let me ask you what it should be.',
      nextSmallStep: steps[0] || 'Give me ten minutes of your thinking on it.',
    };
  }

  if (/idea|income|moneti[sz]|money|revenue|profit/i.test(lower)) {
    return {
      ideas: ideasFor(topic).map((idea) => ({
        title: idea.title,
        thesis: idea.thesis,
        monetise: idea.monetise,
        steps: idea.steps,
        effort: 'medium',
        potential: 4,
        risk: 'medium',
        tags: [topic],
      })),
    };
  }

  if (/search|research|look up|find out|internet/i.test(lower)) {
    return {
      summary: trouble
        ? `I searched for "${topic}" and saved the links, but I could not read the pages properly — ${sentence(trouble)} The raw sources are in my research log.`
        : `Offline notes on "${topic}": Soso filed this for research. Without a brain key he cannot summarise pages yet, but the search results and URLs are saved to the research log.`,
      queries: [`${topic} overview`, `${topic} how to make money`],
      urls: [],
    };
  }

  return {
    reply: trouble
      ? `Noted, but I had to answer from my offline brain — ${sentence(trouble)}`
      : `Noted. The offline brain stored this under "${topic}". It has no language model attached, so it is reflecting rather than thinking — add an API key to give Soso a real mind.`,
    topic,
  };
}

function localText(prompt, imageCount, failures = []) {
  const topic = detectTopic(prompt);
  const trouble = describeFailures(failures);

  if (imageCount > 0) {
    return trouble
      ? `Frame stored under "${topic}", but I could not look at it — ${sentence(trouble)}`
      : `Frame stored under "${topic}". Offline brain: no vision model attached, so I cannot name it yet. Add a brain key and I will start identifying things.`;
  }
  return trouble
    ? `I could not reach my brain, so I am answering from the offline one — ${sentence(trouble)}`
    : `Stored under "${topic}". Offline brain active — no language model attached, so this is a stub reply. Attach a brain key in server/.env to wake Soso up.`;
}

export function detectTopic(text) {
  const raw = String(text || '');

  // Prefer an explicit topic line so memory context never hijacks the subject.
  const explicit = /^\s*TOPIC:\s*(.+)$/im.exec(raw);
  const source = explicit ? explicit[1] : raw;

  const hit = KEYWORDS.find((k) => k.match.test(source));
  if (hit) return hit.topic;

  const words = source
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 4)
    .filter((w) => !/^(what|this|that|with|from|have|about|would|could|please|there|which|their|tell|show|image|photo|picture|thing|things|here|look|think|make|money|topic|ranked|income)$/.test(w));
  const freq = new Map();
  for (const w of words) freq.set(w, (freq.get(w) || 0) + 1);
  const ranked = [...freq.entries()].sort((a, b) => b[1] - a[1]).map(([w]) => w);
  return ranked.slice(0, 3).join(' ') || 'general observation';
}

export function ideasFor(topic) {
  const hit = KEYWORDS.find((k) => k.match.test(topic) || k.match.test(topic + ' '));
  return hit ? hit.ideas : GENERIC;
}
