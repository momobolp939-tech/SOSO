import { completeJSON } from './brain/index.js';
import { IDEAS_SYSTEM } from './brain/prompts.js';
import { addIdea, get } from './db.js';
import { broadcast } from './events.js';

function normaliseIdea(raw, topic) {
  const title = String(raw?.title || 'Untitled idea').slice(0, 140);
  const thesis = String(raw?.thesis || '').slice(0, 1200);
  const monetise = (Array.isArray(raw?.monetise) ? raw.monetise : []).slice(0, 6).map((m) => String(m).slice(0, 220));
  const steps = (Array.isArray(raw?.steps) ? raw.steps : []).slice(0, 8).map((s) => String(s).slice(0, 220));
  const effort = ['low', 'medium', 'high'].includes(String(raw?.effort).toLowerCase())
    ? String(raw.effort).toLowerCase()
    : 'medium';
  const risk = ['low', 'medium', 'high'].includes(String(raw?.risk).toLowerCase())
    ? String(raw.risk).toLowerCase()
    : 'medium';
  const potential = Math.min(5, Math.max(1, Number(raw?.potential) || 3));
  const tags = (Array.isArray(raw?.tags) ? raw.tags : [])
    .slice(0, 5)
    .map((t) => String(t).slice(0, 40))
    .filter(Boolean);
  if (!tags.length && topic) tags.push(String(topic).slice(0, 40));

  return { title, thesis, monetise, steps, effort, potential, risk, tags };
}

/**
 * Turn a topic (and optional research) into filed, ranked income ideas.
 * Every idea fires a notification so the operator hears about it immediately.
 */
export async function generateIdeas({
  topic,
  context = '',
  observationId = null,
  researchId = null,
  researchSummary = '',
  socialSummary = '',
  notify = true,
}) {
  const subject = String(topic || '').trim() || 'general opportunities';
  const prompt = [
    `TOPIC: ${subject}`,
    researchSummary ? `\nRESEARCH FINDINGS:\n${researchSummary}` : '',
    socialSummary ? `\nWHAT PEOPLE ARE SAYING RIGHT NOW (social media):\n${socialSummary}` : '',
    context ? `\nWHAT SOSO KNOWS:\n${context}` : '',
    '',
    'Give 3-4 ranked income ideas for this topic.',
  ]
    .filter(Boolean)
    .join('\n');

  const { data, provider, failures } = await completeJSON({
    system: IDEAS_SYSTEM,
    prompt,
    maxTokens: 2600,
    budgetMs: 120_000,
  });

  const list = Array.isArray(data?.ideas) ? data.ideas : [];
  const ideas = list.map((raw) => normaliseIdea(raw, subject));

  const saved = [];
  for (const idea of ideas) {
    const id = addIdea({ ...idea, observation_id: observationId, research_id: researchId });
    const row = get('SELECT * FROM ideas WHERE id = ?', [id]);
    saved.push({ ...row, monetise: idea.monetise, steps: idea.steps, tags: idea.tags });
  }

  if (notify) {
    for (const idea of saved) {
      broadcast('idea', {
        id: idea.id,
        title: idea.title,
        thesis: idea.thesis,
        potential: idea.potential,
        effort: idea.effort,
        risk: idea.risk,
        tags: idea.tags,
        ts: idea.ts,
      });
    }
    if (saved.length) {
      broadcast('notification', {
        kind: 'ideas',
        title: `Soso found ${saved.length} idea${saved.length > 1 ? 's' : ''} on "${subject}"`,
        body: saved.map((i) => i.title).join(' • '),
        ts: Date.now(),
      });
    }
  }

  return { topic: subject, ideas: saved, provider, failures: failures ?? [] };
}

/**
 * Look at an observation + its research and decide whether it is worth filing
 * ideas about. Returns null when the topic is too thin to be worth money.
 */
export function isWorthIdeas(observation, research) {
  // Anything he actually researched is worth thinking about monetising.
  if (research?.summary && research.summary.trim().length > 40) return true;

  if (!observation) return false;

  const content = `${observation.title || ''} ${observation.content || ''}`.toLowerCase();
  const signals = [
    'tool', 'machine', 'device', 'product', 'brand', 'retail', 'gpu', 'camera', 'lens',
    'coffee', 'food', 'drink', 'plant', 'seed', 'phone', 'laptop', 'chip', 'server',
    'fabric', 'wood', 'metal', 'parts', 'component', 'model', 'kit', 'gear', 'shop',
  ];
  return signals.some((signal) => content.includes(signal));
}
