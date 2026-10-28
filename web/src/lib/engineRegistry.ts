/**
 * The registry that lets the interface talk to the behaviour engine.
 *
 * It lives on its own so the store and the control dock can reach the engine
 * without importing it — and the engine can import the store without a
 * circular dependency.
 */
import type { BehaviourEngine } from './behaviour';

let activeEngine: BehaviourEngine | null = null;

export function registerEngine(engine: BehaviourEngine | null): void {
  activeEngine = engine;
}

export function toggleAutonomy(): boolean {
  if (!activeEngine) return false;
  const next = !activeEngine.isPaused();
  activeEngine.setPaused(next);
  return next;
}

export function isAutonomyPaused(): boolean {
  return activeEngine?.isPaused() ?? false;
}

/** Send him on his break now. */
export function takeBreakNow(): boolean {
  if (!activeEngine) return false;
  activeEngine.takeBreakNow();
  return true;
}

/** End the break he is on. Returns true if he was on one. */
export function endBreak(): boolean {
  if (!activeEngine) return false;
  const was = activeEngine.onBreak;
  activeEngine.endBreak();
  return was;
}

/** Is he on his break right now? */
export function isOnBreak(): boolean {
  return activeEngine?.onBreak ?? false;
}
