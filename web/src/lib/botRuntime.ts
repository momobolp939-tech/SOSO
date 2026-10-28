import type { BotPose } from '@/types';

/**
 * Mutable state for the robot body.
 *
 * The 3D scene reads this object directly inside `useFrame`, so a pose change
 * never triggers a React render. React only ever sees the small UI slices it
 * actually needs (see `useBotStore` in `lib/store.ts`).
 */
export interface BotRuntime {
  pose: BotPose;
  facing: 1 | -1;
  moveIntent: number;
  lookPitch: number;
  lookYaw: number;
  /** Timestamp until which the operator is driving (suppresses autonomous behaviour). */
  holdUntil: number;
  /** Timestamp until which Soso is talking. */
  speakUntil: number;
  /** Steps taken since the last idle, used by the behaviour engine. */
  steps: number;
  /** Live world position on the stage, written by the renderer each frame. */
  x: number;
  /** How far he may travel from the centre, in world units. */
  stageLimit: number;
  /** Extra rotation applied by dragging him around, in radians. */
  yawOffset: number;
}

export const botRuntime: BotRuntime = {
  pose: 'idle',
  facing: 1,
  moveIntent: 0,
  lookPitch: 0,
  lookYaw: 0,
  holdUntil: 0,
  speakUntil: 0,
  steps: 0,
  x: 0,
  stageLimit: 1.05,
  yawOffset: 0,
};

export function setRuntime(patch: Partial<BotRuntime>): void {
  Object.assign(botRuntime, patch);
}
