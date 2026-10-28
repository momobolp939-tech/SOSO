import { config } from './config.js';
import { completeJSON } from './brain/index.js';
import { VISION_SYSTEM } from './brain/prompts.js';
import { addObservation, addFrame, parseJson } from './db.js';
import { deriveFacts, saveFacts } from './memory.js';
import { buildIdentityContext } from './profile.js';
import { broadcast } from './events.js';


const DATA_URL_RE = /^data:([\w/+.-]+);base64,(.*)$/s;

/**
 * Accepts either a raw base64 payload or a full data URL.
 * Returns { mime, data } with the base64 body only.
 */
export function parseImagePayload(payload) {
  if (!payload) throw new Error('No image payload');
  let mime = 'image/jpeg';
  let data = String(payload);

  const dataUrl = DATA_URL_RE.exec(data);
  if (dataUrl) {
    mime = dataUrl[1];
    data = dataUrl[2];
  } else if (data.startsWith('data:')) {
    const comma = data.indexOf(',');
    mime = data.slice(5, data.indexOf(';') === -1 ? comma : data.indexOf(';'));
    data = data.slice(comma + 1);
  }

  data = data.replace(/\s/g, '');
  if (!data) throw new Error('Image payload was empty');

  const approxBytes = Math.floor((data.length * 3) / 4);
  if (approxBytes > config.maxFrameBytes) {
    throw new Error(
      `Frame too large (${Math.round(approxBytes / 1024)}KB). Reduce the camera resolution.`,
    );
  }

  return { mime, data };
}

/**
 * Look at a camera frame, identify what is in it, and file it in memory.
 */
export async function analyzeFrame({ image, prompt, saveImage = true, source = 'camera' }) {
  const { mime, data } = parseImagePayload(image);

  if (saveImage) addFrame(mime, Buffer.from(data, 'base64'));

  const question = prompt?.trim()
    ? prompt
    : 'What am I looking at? Identify the objects, brands, text and any opportunities here.';

  const { data: result, provider, failures } = await completeJSON({
    system: `${VISION_SYSTEM}\n\n${buildIdentityContext()}`,
    prompt: question,
    images: [{ media_type: mime, data }],
    maxTokens: 2000,
    budgetMs: 90_000,
  });

  const observation = {
    kind: 'camera',
    title: result.title || result.topic || 'Camera observation',
    content: result.observation || result.content || '',
    topic: result.topic || 'observation',
    confidence: typeof result.confidence === 'number' ? result.confidence : 0.5,
    objects: Array.isArray(result.objects) ? result.objects : [],
    text: Array.isArray(result.text) ? result.text : [],
    questions: Array.isArray(result.questions) ? result.questions : [],
    person: result.person || null,
    source,
  };

  const id = addObservation({
    ...observation,
    image: saveImage ? Buffer.from(data, 'base64') : null,
  });

  const facts = deriveFacts(observation);
  if (Array.isArray(result.facts)) facts.push(...result.facts);

  // Did he recognise his operator? Remember the face so he knows next time.
  const person = result.person;
  if (person?.present && person.isOperator && person.appearance) {
    facts.push({
      subject: 'his operator',
      predicate: 'looks like',
      object: `${person.appearance} (seen through the camera)`,
      confidence: 0.8,
      source: 'camera',
    });
  }

  saveFacts(facts, id);

  broadcast('observation', {
    id,
    title: observation.title,
    topic: observation.topic,
    content: observation.content,
    objects: observation.objects,
    ts: Date.now(),
  });

  return { id, ...observation, provider, failures: failures ?? [] };
}

export function observationById(id) {
  const rows = all('SELECT * FROM observations WHERE id = ?', [id]);
  if (!rows.length) return null;
  const row = rows[0];
  return { ...row, objects: parseJson(row.objects, []), hasImage: Boolean(row.image) };
}
