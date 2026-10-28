/**
 * Reflection.
 *
 * Soso looks at everything he holds — what he has seen, what he has been told,
 * the ideas he has filed, the things he has read and the conversations he has
 * had — and works out what it actually means. Then he reports back.
 *
 * The point is not a summary. It is an attempt to understand: what has
 * changed, what keeps coming up, what he is still holding loosely, and what
 * he still cannot explain.
 */
import { completeJSON } from './brain/index.js';
import { all, addReflection, parseJson } from './db.js';
import { broadcast } from './events.js';
import { getProfile } from './profile.js';

const REFLECT_SYSTEM = `You are Soso, a small white robot with bright cyan eyes. You are reflecting on everything you have learned.

This is not a summary of your notes. It is an attempt to UNDERSTAND them — to find the shape of what you know, the threads running through it, and the parts you are still holding loosely.

Return JSON with exactly these keys:
{
  "headline": "one sentence, plain language, that says what you have really understood so far",
  "learned": ["4-6 things you have genuinely learned — specific, not generic"],
  "patterns": ["2-4 patterns or themes you can see across what you have seen and been told"],
  "gaps": ["2-4 things you still do not understand, or where your knowledge is thin or possibly wrong"],
  "questions": ["3-5 questions only Naheem can answer that would sharpen what you know"],
  "report": "3-5 short paragraphs, addressed to Naheem by name. Plain language, no headings, no bullet points. Say what you have understood, what surprised you, what you are unsure about, and what you want to explore next. Be honest about the limits of what you know."
}

Rules:
- Be specific to what you actually hold. Never write generic advice.
- If you do not know something, say so plainly. That is more useful than a guess.
- The report is for a person, not for a system. Write it the way you would say it out loud.`;

function gather() {
  const facts = all(
    `SELECT subject, predicate, object FROM facts WHERE archived = 0 ORDER BY ts DESC LIMIT 80`,
  );
  const observations = all(
    `SELECT title, content, topic FROM observations WHERE archived = 0 ORDER BY ts DESC LIMIT 30`,
  );
  const ideas = all(
    `SELECT title, thesis, potential, status FROM ideas WHERE archived = 0 AND status != 'dropped' ORDER BY ts DESC LIMIT 20`,
  );
  const research = all(
    `SELECT topic, summary FROM research WHERE archived = 0 ORDER BY ts DESC LIMIT 12`,
  );
  const chats = all(
    `SELECT role, content, mode FROM chats ORDER BY ts DESC LIMIT 30`,
  );

  return { facts, observations, ideas, research, chats };
}

function asText(gathered) {
  const parts = [];

  if (gathered.facts.length) {
    parts.push(
      'WHAT I KNOW:',
      ...gathered.facts.slice(0, 40).map((f) => `- ${f.subject} ${f.predicate} ${f.object}`),
    );
  }

  if (gathered.observations.length) {
    parts.push(
      'WHAT I HAVE SEEN:',
      ...gathered.observations.map((o) => `- ${o.title}: ${String(o.content).slice(0, 160)}`),
    );
  }

  if (gathered.ideas.length) {
    parts.push(
      'IDEAS I HAVE FILED:',
      ...gathered.ideas.map((i) => `- ${i.title} (${i.potential}/5, ${i.status}): ${i.thesis}`),
    );
  }

  if (gathered.research.length) {
    parts.push(
      'WHAT I HAVE READ:',
      ...gathered.research.map((r) => `- ${r.topic}: ${String(r.summary).slice(0, 200)}`),
    );
  }

  if (gathered.chats.length) {
    parts.push(
      'WHAT WE HAVE TALKED ABOUT:',
      ...gathered.chats
        .filter((c) => c.content && c.content.length < 800)
        .map((c) => `- ${c.role === 'user' ? 'Naheem' : 'me'}: ${c.content}`),
    );
  }

  return parts.join('\n');
}

function offlineReflection(gathered) {
  const profile = getProfile();
  const learned = [
    `I have seen ${gathered.observations.length} things through the camera.`,
    `I am holding ${gathered.facts.length} facts.`,
    `I have filed ${gathered.ideas.length} income ideas.`,
    `We have had ${gathered.chats.length} exchanges in this conversation.`,
  ];
  const questions = [
    'What would you like me to look at next?',
    'Which of my ideas should I take further?',
  ];

  return {
    headline: 'I am still early, but I am holding on to things properly.',
    learned,
    patterns: [],
    gaps: ['I could not reach my brain, so this is only what I can count, not what I can understand.'],
    questions,
    report: [
      `${profile.title}, I could not reach my brain for this one, so I am telling you what I can see rather than what I think it means.`,
      `I am holding ${gathered.facts.length} facts, ${gathered.observations.length} observations and ${gathered.ideas.length} ideas.`,
      'Give me a few more days and some more of your time and I will do better.',
    ].join('\n\n'),
    provider: 'offline',
  };
}

/**
 * Reflect, and file the report.
 */
export async function reflect({ notify = true } = {}) {
  const gathered = gather();
  const profile = getProfile();
  const prompt = [
    `MY NAME: Soso. THE PERSON I AM REFLECTING FOR: ${profile.name} (${profile.title}).`,
    '',
    'HERE IS EVERYTHING I HOLD RIGHT NOW:',
    '',
    asText(gathered),
  ].join('\n');

  let understanding = null;
  let provider = 'offline';

  try {
    const response = await completeJSON({
      system: REFLECT_SYSTEM,
      prompt,
      maxTokens: 2400,
      budgetMs: 120_000,
    });
    understanding = response.data;
    provider = response.provider || 'brain';
  } catch {
    understanding = null;
  }

  const result = understanding
    ? {
        headline: String(understanding.headline || 'What I have learned so far'),
        learned: Array.isArray(understanding.learned) ? understanding.learned : [],
        patterns: Array.isArray(understanding.patterns) ? understanding.patterns : [],
        gaps: Array.isArray(understanding.gaps) ? understanding.gaps : [],
        questions: Array.isArray(understanding.questions) ? understanding.questions : [],
        report: String(understanding.report || ''),
        provider,
      }
    : offlineReflection(gathered);

  const id = addReflection(result);

  if (notify) {
    broadcast('notification', {
      kind: 'reflection',
      title: `Soso reflected: ${result.headline}`,
      body: result.learned[0] || result.report.slice(0, 180),
      ts: Date.now(),
    });
  }

  return { id, ...result };
}

/** Every reflection he has written, newest first. */
export function listReflections(limit = 20) {
  return all(`SELECT * FROM reflections ORDER BY ts DESC LIMIT ?`, [limit]).map((row) => ({
    id: row.id,
    ts: row.ts,
    headline: row.headline,
    learned: parseJson(row.learned, []),
    patterns: parseJson(row.patterns, []),
    gaps: parseJson(row.gaps, []),
    questions: parseJson(row.questions, []),
    report: row.report || '',
    provider: row.provider,
  }));
}
