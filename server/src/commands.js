/**
 * Commands the operator can say or type.
 *
 * They work by voice or by keyboard, and they are matched before the brain is
 * called so that "stop generating ideas" takes effect instantly instead of
 * being argued about by a language model.
 */
import { get, run } from './db.js';

const SETTINGS = {
  ideas: 'ideas_enabled',
  power: 'power_state',
};

export function isEnabled(key) {
  const row = get('SELECT value FROM settings WHERE key = ?', [key]);
  if (!row) return true;
  return row.value !== 'false';
}

export function setEnabled(key, value) {
  run(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [key, value ? 'true' : 'false'],
  );
}

export const ideasEnabled = () => isEnabled(SETTINGS.ideas);
export const setIdeasEnabled = (on) => setEnabled(SETTINGS.ideas, on);

export const powerState = () => get('SELECT value FROM settings WHERE key = ?', [SETTINGS.power])?.value !== 'false';
export const setPowerState = (on) => {
  run(
    `INSERT INTO settings (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [SETTINGS.power, on ? 'true' : 'false'],
  );
};

/* ------------------------------------------------------------------ */
/*  Matching                                                           */
/* ------------------------------------------------------------------ */

const GREETINGS = /^\s*(hello|hi|hey|hiya|yo|good\s+(morning|afternoon|evening)|soso|hey\s+soso|hi\s+soso|hello\s+soso|good\s+morning\s+soso)\b[\s,.!]*$/i;
const INTRODUCE =
  /^\s*(introduce\s+(your\s?self|yourself)|who\s+are\s+you|what\s+are\s+you|what\s+is\s+your\s+name|tell\s+me\s+about\s+yourself|describe\s+yourself)\s*\??\s*$/i;
const POWER_OFF =
  /^\s*(power\s*off|shut\s*down|switch\s*off|go\s+to\s+sleep|stop\s+working|turn\s*off)\s*\.?\s*$/i;
const POWER_ON =
  /^\s*(power\s*on|switch\s*on|turn\s*on|wake\s+up|start\s+working|come\s+online)\s*\.?\s*$/i;
const IDEAS_STOP =
  /^\s*(stop|pause|hold|cease|no\s+more|don'?t)\b[^.]{0,24}\b(generat\w*|creat\w*|fil\w*|mak\w*)?\s*(new\s+)?ideas?\b/i;
const IDEAS_RESUME =
  /^\s*(resume|continue|start|keep|go\s+back\s+to)\b[^.]{0,24}\bideas?\b|^\s*ideas?\s+(back\s+)?on\b/i;
const RESEARCH = /^\s*(?:go\s+)?(?:research|look\s+up|search\s+for|find\s+out\s+about|investigate)\b\s*(?:about|on|for)?\s*(.{2,80})/i;
const MEMORY_OVERVIEW =
  /^\s*(what\s+do\s+you\s+(know|remember)|what\s+have\s+you\s+learned|show\s+me\s+your\s+memory|your\s+memory|what'?s\s+in\s+your\s+memory|check\s+your\s+memory|look\s+in\s+your\s+memory)\b/i;
const SLEEP = /^\s*(go\s+to\s+sleep|sleep\s+now|lie\s+down|rest)\b/i;
const FORGET = /^\s*(forget|delete|erase)\s+(that|this|it)\b/i;
const URL = /https?:\/\/\S+/i;

/**
 * A command only counts when it is what you actually said.
 *
 * These are matched before the brain is called, so a false positive is
 * expensive: "I will stop working on that tomorrow" must not switch him off,
 * and "I need to rest" must not put him to sleep. So every command has to be
 * the whole message, or at least the start of it, and short.
 */
function isShort(raw, maxWords = 6) {
  return raw.split(/\s+/).length <= maxWords;
}

/**
 * Parse an operator message into commands.
 * @returns {{ type: string, value?: any, text?: string }[]}
 */
export function parseCommands(text) {
  const raw = String(text || '').trim();
  if (!raw) return [];

  const commands = [];

  if (GREETINGS.test(raw)) {
    commands.push({ type: 'greeting' });
    return commands;
  }

  if (INTRODUCE.test(raw) && isShort(raw, 8)) {
    commands.push({ type: 'introduce' });
    return commands;
  }

  if (POWER_OFF.test(raw) && isShort(raw, 5)) {
    commands.push({ type: 'power_off' });
    return commands;
  }

  if (POWER_ON.test(raw) && isShort(raw, 5)) {
    commands.push({ type: 'power_on' });
    return commands;
  }

  if (IDEAS_STOP.test(raw) && !IDEAS_RESUME.test(raw) && isShort(raw, 10)) {
    commands.push({ type: 'ideas_stop' });
    return commands;
  }

  if (IDEAS_RESUME.test(raw) && isShort(raw, 10)) {
    commands.push({ type: 'ideas_resume' });
    return commands;
  }

  if (MEMORY_OVERVIEW.test(raw) && isShort(raw, 8)) {
    commands.push({ type: 'memory_overview' });
    return commands;
  }

  if (FORGET.test(raw) && isShort(raw, 8)) {
    commands.push({ type: 'forget_last' });
    return commands;
  }

  if (SLEEP.test(raw) && isShort(raw, 4)) {
    commands.push({ type: 'sleep' });
  }

  const url = URL.exec(raw);
  if (url) {
    commands.push({ type: 'open_url', value: url[0] });
    return commands;
  }

  const research = RESEARCH.exec(raw);
  if (research && research[1]) {
    commands.push({ type: 'research', value: research[1].trim() });
  }

  return commands;
}
