/**
 * Break time.
 *
 * When Soso is not hunting for new ideas he reads back the ones he has
 * already filed and talks them through with the operator: what does he think,
 * how do we bring it to life, and what is the part that is easy to
 * misunderstand.
 */
import { completeJSON } from './brain/index.js';
import { all, run, parseJson } from './db.js';
import { broadcast } from './events.js';
import { getProfile } from './profile.js';

const BREAK_SYSTEM = `You are Soso, a small white robot with bright cyan eyes. This is your break.

You have filed an income idea and now you are taking it through with your operator, Naheem. You are not pitching — you want his mind on it.

Return JSON with exactly these keys:
{
  "opening": "2-3 sentences: what the idea is, in plain words, and why you want to talk it through now",
  "questionsForHim": [
    "What do you actually think about this — would you do it?",
    "How would we bring this to life with what you have right now?",
    "What is missing that only you can answer?"
  ],
  "hardPart": "the single part of this idea that is easiest to get wrong or assume wrongly",
  "plainExplanation": "3-5 sentences explaining that part plainly, like you are explaining it to someone smart who has never done this before",
  "nextSmallStep": "one concrete thing he can do in under an hour to test whether this is real"
}

Rules:
- Be specific to this idea. No generic advice.
- The questions must be things only he can answer, not things you would answer yourself.
- The plain explanation must genuinely explain, not restate.`;

function filedIdeas() {
  return all(
    `SELECT * FROM ideas WHERE archived = 0 AND status != 'dropped' ORDER BY discussed_at ASC, ts ASC`,
  ).map((row) => ({
    ...row,
    monetise: parseJson(row.monetise, []),
    steps: parseJson(row.steps, []),
    tags: parseJson(row.tags, []),
  }));
}

/**
 * Start a break: pick an idea, think it through, come back with questions.
 */
export async function startBreak({ notify = true } = {}) {
  const ideas = filedIdeas();
  const profile = getProfile();

  if (!ideas.length) {
    return {
      idea: null,
      message: `I am on my break, ${profile.title}. But I have not filed a single idea yet — show me something first and I will start building a list.`,
    };
  }

  // Prefer an idea he has not talked through yet.
  const idea = ideas[0];

  const prompt = [
    `IDEA TITLE: ${idea.title}`,
    `THESIS: ${idea.thesis}`,
    idea.monetise.length ? `HOW IT MAKES MONEY: ${idea.monetise.join(' | ')}` : '',
    idea.steps.length ? `STEPS: ${idea.steps.join(' | ')}` : '',
    idea.tags.length ? `TAGS: ${idea.tags.join(', ')}` : '',
    `POTENTIAL: ${idea.potential}/5   EFFORT: ${idea.effort}   RISK: ${idea.risk}   STATUS: ${idea.status}`,
  ]
    .filter(Boolean)
    .join('\n');

  let understanding;
  try {
    const response = await completeJSON({
      system: BREAK_SYSTEM,
      prompt,
      maxTokens: 1800,
      budgetMs: 60_000,
    });
    understanding = response.data;
  } catch (err) {
    understanding = null;
  }

  // The offline brain may answer in a different shape — never trust it.
  const questions = Array.isArray(understanding?.questionsForHim)
    ? understanding.questionsForHim
    : Array.isArray(understanding?.questionsForNaheem)
      ? understanding.questionsForNaheem
      : [
          'What do you actually think about this one?',
          'How would we bring it to life with what you have right now?',
          'What am I missing that only you can answer?',
        ];

  understanding = {
    opening: understanding?.opening || `I am looking at my saved idea "${idea.title}" again.`,
    questionsForHim: questions,
    hardPart: understanding?.hardPart || 'The part I am least sure about.',
    plainExplanation:
      understanding?.plainExplanation || `Let me put it plainly: ${idea.thesis}`,
    nextSmallStep:
      understanding?.nextSmallStep ||
      idea.steps[0] ||
      'Have a ten-minute chat about it.',
  };

  run('UPDATE ideas SET discussed_at = ? WHERE id = ?', [Date.now(), idea.id]);

  const message = [
    understanding.opening,
    '',
    understanding.questionsForHim.map((q) => `• ${q}`).join('\n'),
    '',
    `The part worth being careful about: ${understanding.hardPart}`,
    understanding.plainExplanation,
    '',
    `If you want to test it: ${understanding.nextSmallStep}`,
  ]
    .filter((part) => part !== undefined)
    .join('\n');

  if (notify) {
    broadcast('notification', {
      kind: 'break',
      title: `Soso is on a break — "${idea.title}"`,
      body: understanding.questionsForHim?.[0] || understanding.opening || '',
      ts: Date.now(),
    });
  }

  return { idea, message, understanding };
}
