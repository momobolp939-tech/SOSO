/**
 * Learning from conversation.
 *
 * What the operator says is worth keeping, not just remembering that he said
 * it. After a spoken exchange Soso works out what he actually learned and
 * files it as facts, so it is part of his memory next time.
 */
import { completeJSON } from './brain/index.js';
import { saveFacts } from './memory.js';
import { getProfile } from './profile.js';

const LEARN_SYSTEM = `You are Soso, a small white robot. You have just had a conversation with your operator, Naheem. Your job is to work out what you actually LEARNED from it — not what he said, but what is now true that was not true before.

Return JSON:
{
  "facts": [
    { "subject": "who or what this is about", "predicate": "a short verb phrase, e.g. 'is building', 'prefers', 'works on'", "object": "the detail" }
  ],
  "worthRemembering": true
}

Rules:
- Only file what is durable: preferences, projects, decisions, facts about people or work.
- Do not file things that only matter to this one sentence, and do not file your own replies.
- If he said nothing worth keeping, return an empty array and "worthRemembering": false.
- At most four facts.`;

/** When he last looked through a conversation for something worth keeping. */
let lastLearnAt = 0;

function offlineFacts(heard) {
  const facts = [];
  const text = String(heard || '');

  // A cheap heuristic so the memory bank is never empty after a real talk.
  if (/\b(?:my|our)\s+(?:name is|project is|business is|goal is)\b/i.test(text)) {
    facts.push({ subject: 'Naheem', predicate: 'mentions', object: text.slice(0, 120) });
  }
  if (/\b(?:i|we)\s+(?:want|need|plan|intend)\b/i.test(text)) {
    facts.push({ subject: 'Naheem', predicate: 'is working on', object: text.slice(0, 120) });
  }
  if (/\b(?:i|we)\s+(?:prefer|like|always|never)\b/i.test(text)) {
    facts.push({ subject: 'Naheem', predicate: 'prefers', object: text.slice(0, 120) });
  }
  return facts;
}

/**
 * Work out what was learned and file it.
 *
 * @returns {Promise<number>} how many facts were filed
 */
export async function learnFromConversation(heard, reply) {
  const text = String(heard || '').trim();
  if (!text || text.length < 12) return 0;

  // A greeting or a one-word answer teaches him nothing, and every extra
  // brain call eats the day's allowance.
  if (/^\s*(hello|hi|hey|soso|yo|thanks?|ok|okay|yes|no)\b/i.test(text)) return 0;

  // A long conversation teaches him more than a lot of short ones, and the
  // brain call is not free — so only look properly every couple of minutes.
  const now = Date.now();
  if (now - lastLearnAt < 120_000) return 0;
  lastLearnAt = now;

  const profile = getProfile();
  let facts = null;

  try {
    const response = await completeJSON({
      system: LEARN_SYSTEM,
      prompt: [
        `MY OPERATOR: ${profile.name} (${profile.title}).`,
        `WHAT HE SAID: ${text}`,
        `WHAT I REPLIED: ${String(reply || '').slice(0, 600)}`,
        '',
        'What have I learned that is worth keeping?',
      ].join('\n'),
      maxTokens: 700,
      budgetMs: 20_000,
    });
    const data = response.data;
    if (data?.worthRemembering === false) return 0;
    if (Array.isArray(data?.facts)) facts = data.facts;
  } catch {
    facts = null;
  }

  if (!facts) facts = offlineFacts(text);
  if (!facts.length) return 0;

  const cleaned = facts
    .filter((f) => f && f.subject && f.predicate && f.object)
    .slice(0, 4)
    .map((f) => ({
      subject: String(f.subject).slice(0, 120),
      predicate: String(f.predicate).slice(0, 120),
      object: String(f.object).slice(0, 240),
      confidence: 0.6,
      source: 'conversation',
    }));

  if (!cleaned.length) return 0;

  const saved = saveFacts(cleaned);
  return saved.length;
}
