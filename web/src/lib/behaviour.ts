import { botRuntime, setRuntime } from './botRuntime';
import { speak } from './speech';
import { listenOnceForReply, speakThenListen } from './voiceCall';
import { BREAK_PHOTO, pickSide } from './photos';
import { useSosoStore } from './store';

/**
 * Soso's own agenda.
 *
 * He does not need to be told what to do. Left alone he runs a loop of
 * behaviours — say something, walk a couple of steps one way, wait, walk four
 * steps the other way, look up, look down, scan the room, think, and finally
 * lie down and sleep for a while before starting over.
 *
 * The engine writes straight into `botRuntime` so the 3D body reacts without
 * any React re-render.
 */

/**
 * What he says when he is on his own.
 *
 * These are the small, free lines he can say without asking the brain — so
 * he never costs a call just to look alive. The brain is consulted every
 * few turns instead (see `BRAIN_PROMPTS`).
 */
const LINES: string[] = [
  "I'm still here, master.",
  'Let me take another look at that.',
  'I have been thinking about it while you were quiet.',
  'Something about that stayed with me.',
  'I am still watching, master.',
  'Give me a moment with that.',
  'That is worth another look.',
  'I will keep it safe for you.',
];

const BRAIN_PROMPTS = [
  'Give me one short thought about what I should look at next.',
  'What single money idea should I chase right now? One line.',
  'Something I noticed just now — what is worth doing about it?',
];

export type BehaviourKind =
  | 'talk'
  | 'walk'
  | 'wait'
  | 'glance'
  | 'think'
  | 'sleep'
  | 'break';

export interface BehaviourHooks {
  /** Fired whenever a behaviour starts, for the status readout. */
  onBehaviour?: (kind: BehaviourKind, label: string) => void;
  /** Fired when Soso says something on his own. */
  onTalk?: (text: string) => void;
  /** Fired occasionally so the brain can be consulted. */
  onBrain?: (prompt: string) => void;
  /** Ask the server for a break: read back a saved idea and talk it through. */
  onBreak?: () => Promise<{ message: string; topic?: string } | null>;
  /** Send what the operator said back to the brain and return the reply. */
  onBreakReply?: (heard: string) => Promise<string | null>;
  /** Go and research the topic he is discussing, and bring back what he found. */
  onBreakResearch?: (topic: string) => Promise<string | null>;
  /** Whether voice mode is on. */
  isVoiceMode?: () => boolean;
  /** False when he is powered off. */
  isAwake?: () => boolean;
}

/** The operator calling the break over. */
const END_BREAK = /\b(that'?s\s+enough|that\s+is\s+enough|let'?s\s+stop|enough\s+for\s+now|wrap\s+up|thanks?\s+soso|goodbye|bye\s+bye|good\s+night)\b/i;

interface Behaviour {
  kind: BehaviourKind;
  label: string;
  duration: number;
  dir?: -1 | 1;
  steps?: number;
  /** Where on the stage he should walk to. */
  target?: 'left' | 'right' | 'home';
  pitch?: number;
  /** Which way he turns his head. */
  glance?: -1 | 1;
  text?: string;
}

/** How long a break lasts — an hour, long enough to talk an idea through. */
const BREAK_MINUTES = 60;
const BREAK_DURATION = BREAK_MINUTES * 60_000;

/** How long he works before he takes that break — ten hours. */
const WORK_MINUTES = 600;
const WORK_DURATION = WORK_MINUTES * 60_000;

const jitter = (value: number, amount = 0.25) =>
  Math.round(value * (1 + (Math.random() * 2 - 1) * amount));

export class BehaviourEngine {
  private plan: Behaviour[] = [];
  private index = 0;
  private current: Behaviour | null = null;
  private startedAt = 0;
  private timer: number | null = null;
  private talkCount = 0;
  private running = false;
  private paused = false;
  /** Bumped whenever a break ends, so its conversation loop stops. */
  private breakToken = 0;
  /** What the break is about — he researches it while you talk. */
  private breakTopic = '';

  constructor(private hooks: BehaviourHooks = {}) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.plan = this.buildPlan();
    this.index = 0;
    this.current = null;
    this.timer = window.setInterval(() => this.tick(), 180);
  }

  stop(): void {
    this.running = false;
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
    this.finishCurrent();
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) {
      // Pausing him stops everything, including a break in progress.
      this.finishCurrent();
      setRuntime({ moveIntent: 0, pose: 'idle' });
    } else {
      this.startedAt = Date.now();
    }
  }

  isPaused(): boolean {
    return this.paused;
  }

  /** Skip whatever he is doing and start the next behaviour immediately. */
  nudge(): void {
    this.finishCurrent();
    this.index = (this.index + 1) % Math.max(1, this.plan.length);
  }

  /**
   * Go straight to a behaviour — "take a break now" rather than waiting for
   * it to come round.
   */
  jumpTo(kind: BehaviourKind, target?: 'left' | 'right' | 'home'): void {
    const at = this.plan.findIndex((b) => b.kind === kind && (!target || b.target === target));
    if (at < 0) return;
    this.finishCurrent();
    this.index = at;
    this.begin(this.plan[at]);
  }

  /** Take a break now, on request. */
  takeBreakNow(): void {
    this.jumpTo('break');
  }

  /** End the break he is on, on request. */
  endBreak(): void {
    if (this.current?.kind !== 'break') return;
    this.finishCurrent();
    // The work session starts again from the top.
    this.index = 0;
  }

  /** Is he on his break right now? */
  get onBreak(): boolean {
    return this.current?.kind === 'break';
  }

  get currentLabel(): string {
    return this.current?.label ?? 'idle';
  }

  /**
   * His plan: work for ten hours, then take an hour off, then work again.
   *
   * The work session is built by repeating a short cycle of small activities
   * until it fills the ten hours — the same behaviour objects are reused, so
   * even a few thousand entries cost nothing.
   */
  private buildPlan(): Behaviour[] {
    const cycle: Behaviour[] = [
      { kind: 'talk', label: 'talking', duration: 3200 },
      { kind: 'walk', label: 'walking left', duration: 14000, target: 'left' },
      { kind: 'wait', label: 'waiting', duration: jitter(60000, 0.15) },
      { kind: 'walk', label: 'walking right', duration: 22000, target: 'right' },
      // His only reaction is turning his head to one side — and it never
      // interrupts what he was doing.
      { kind: 'glance', label: 'glancing left', duration: 5000, glance: -1 },
      { kind: 'glance', label: 'glancing right', duration: 5000, glance: 1 },
      { kind: 'think', label: 'thinking', duration: 6000 },
    ];

    const cycleLength = cycle.reduce((sum, b) => sum + b.duration, 0);
    const repeats = Math.max(1, Math.ceil(WORK_DURATION / cycleLength));

    const plan: Behaviour[] = [];
    for (let i = 0; i < repeats; i += 1) plan.push(...cycle);
    // He comes back to the middle before he stops working.
    plan.push({ kind: 'walk', label: 'coming back to the middle', duration: 22000, target: 'home' });
    plan.push({ kind: 'break', label: 'on his break', duration: BREAK_DURATION });

    return plan;
  }



  /** Where he is heading on the stage, in world units. */
  private targetX(behaviour: Behaviour): number {
    const limit = botRuntime.stageLimit || 1.05;
    if (behaviour.target === 'left') return -limit;
    if (behaviour.target === 'right') return limit;
    return 0;
  }

  private pickLine(): string {
    if (LINES.length === 0) return '';
    const line = LINES[this.talkCount % LINES.length];
    this.talkCount += 1;
    return line;
  }

  private tick(): void {
    const now = Date.now();

    if (this.paused) return;

    // Powered off — he does nothing at all until switched back on.
    if (this.hooks.isAwake && !this.hooks.isAwake()) {
      if (this.current) this.finishCurrent();
      setRuntime({ moveIntent: 0, pose: 'sleep' });
      return;
    }

    // The operator is driving — back off and wait. A break is not interrupted
    // by this: it is a conversation, and talking to him is part of it.
    if (now < botRuntime.holdUntil) {
      if (this.current && this.current.kind !== 'wait' && this.current.kind !== 'break') {
        this.finishCurrent();
      }
      return;
    }

    if (!this.current) {
      this.begin(this.plan[this.index % this.plan.length]);
      return;
    }

    const behaviour = this.current;
    const elapsed = now - this.startedAt;

    if (behaviour.kind === 'walk') {
      const goal = this.targetX(behaviour);
      const distance = botRuntime.x - goal;

      // Keep steering toward the target until he is close enough.
      if (Math.abs(distance) > 0.06) {
        // If he is to the right of where he wants to be, he has to move in
        // the other direction. Getting this backwards sends him the wrong
        // way and he never arrives.
        const dir = distance > 0 ? -1 : 1;
        // No hold here — this is his own walking, not the operator driving.
        // A hold would make him stop the moment he started.
        setRuntime({
          moveIntent: dir,
          facing: dir as 1 | -1,
          pose: 'walk',
        });
      } else {
        setRuntime({ moveIntent: 0, pose: 'idle' });
        this.finishCurrent();
        return;
      }

      if (elapsed > behaviour.duration) this.finishCurrent();
      return;
    }

    if (elapsed >= behaviour.duration) this.finishCurrent();
  }

  private begin(behaviour: Behaviour | undefined): void {
    if (!behaviour) {
      this.index = 0;
      return;
    }
    this.current = behaviour;
    this.startedAt = Date.now();

    switch (behaviour.kind) {
      case 'walk': {
        const goal = this.targetX(behaviour);
        // The same rule as the steering: if he is to the right of where he
        // wants to be, he moves left.
        const dir = botRuntime.x > goal ? -1 : 1;
        setRuntime({ facing: dir as 1 | -1, moveIntent: dir, pose: 'walk' });
        break;
      }
      case 'glance':
        // A glance is a turn of the head, not a change of job. He keeps
        // walking, keeps thinking, keeps working — only his eyes move.
        setRuntime({
          lookYaw: (behaviour.glance ?? 1) * 0.55,
          lookPitch: 0,
        });
        break;
      case 'think':
        setRuntime({ pose: 'think', moveIntent: 0, lookPitch: 0, lookYaw: 0 });
        break;
      case 'sleep':
        setRuntime({ pose: 'sleep', moveIntent: 0, lookPitch: 0, lookYaw: 0 });
        break;
      case 'break':
        setRuntime({ pose: 'think', moveIntent: 0, lookPitch: 0 });
        void this.takeBreak();
        break;
      case 'talk':
        setRuntime({ pose: 'speak', moveIntent: 0, lookPitch: 0 });
        this.sayOnHisOwn(behaviour.text ?? this.pickLine());
        break;
      case 'wait':
      default:
        setRuntime({ pose: 'idle', moveIntent: 0, lookPitch: 0 });
        break;
    }

    this.hooks.onBehaviour?.(behaviour.kind, behaviour.label);
  }

  private sayOnHisOwn(text: string): void {
    if (!text || !text.trim()) return;
    this.hooks.onTalk?.(text);
    try {
      speak(text, {
        onEnd: () => {
          if (botRuntime.pose === 'speak') setRuntime({ pose: 'idle' });
        },
      });
    } catch {
      /* speech unavailable */
    }

    // Every few turns he checks with the brain for something worth doing.
    if (this.talkCount % 3 === 0) {
      const prompt = BRAIN_PROMPTS[Math.floor(Math.random() * BRAIN_PROMPTS.length)];
      this.hooks.onBrain?.(prompt);
    }
  }

  /**
   * Break time: he reads back a saved idea and asks the operator what he
   * thinks about it and how to bring it to life. With voice mode on he says
   * it out loud and then listens for the answer.
   *
   * The break lasts an hour — long enough to talk an idea through properly,
   * explore it, and go and do some research while you are still talking.
   */
  private async takeBreak(): Promise<void> {
    if (!this.hooks.onBreak) return;

    const token = ++this.breakToken;

    try {
      // The photograph goes up before he starts talking, and the microphone
      // belongs to him for the length of the break.
      useSosoStore.getState().setBreakActive(true);
      useSosoStore.getState().showStagePhoto({
        src: BREAK_PHOTO,
        side: pickSide(),
        kind: 'break',
      });

      const result = await this.hooks.onBreak();
      const message = result?.message ?? null;
      this.breakTopic = result?.topic ?? '';
      if (!message || token !== this.breakToken) {
        this.clearBreakPhoto();
        return;
      }
      this.hooks.onTalk?.(message);

      if (this.hooks.isVoiceMode?.()) {
        // He reads the idea out loud, then listens for what you think.
        const heard = await speakThenListen(message);
        if (heard && this.hooks.onBreakReply) {
          const reply = await this.hooks.onBreakReply(heard);
          if (reply) {
            this.hooks.onTalk?.(reply);
            // Wait for him to finish before the microphone opens again —
            // otherwise he ends up listening to himself.
            await this.speakOut(reply);
          }
        }

        // And then the real conversation: an hour of it, as long as you
        // want to keep going.
        await this.holdTheConversation(token);
      } else {
        setRuntime({ pose: 'speak' });
        speak(message, {
          onEnd: () => {
            if (botRuntime.pose === 'speak') setRuntime({ pose: 'idle' });
          },
        });
      }
    } catch {
      /* a break is a nicety — never let it break the loop */
    } finally {
      if (token === this.breakToken) {
        useSosoStore.getState().setBreakActive(false);
      }
    }
  }

  /**
   * Keep the break going: he speaks, listens, thinks, and every so often
   * goes off to do some research on what you are talking about.
   */
  private async holdTheConversation(token: number): Promise<void> {
    let turn = 0;
    let quiet = 0;

    while (token === this.breakToken && this.current?.kind === 'break') {
      turn += 1;

      // Every few turns he goes and looks something up for you.
      if (turn % 3 === 0 && this.hooks.onBreakResearch && this.breakTopic) {
        const found = await this.hooks.onBreakResearch(this.breakTopic);
        if (found && token === this.breakToken) {
          this.hooks.onTalk?.(found);
          await this.speakOut(found);
        }
      }

      const heard = await listenOnceForReply(20000);
      if (token !== this.breakToken) return;

      // Nothing said — he waits for you rather than giving up.
      if (!heard) {
        quiet += 1;
        if (quiet >= 3) {
          await this.speakOut(
            'That is enough for now, master. I will keep the idea safe and we can pick it up later.',
          );
          return;
        }
        await this.speakOut('Take your time, master — I am right here.');
        continue;
      }
      quiet = 0;

      if (END_BREAK.test(heard)) {
        this.hooks.onTalk?.(heard);
        await this.speakOut('Good — I will file it away and we can pick it up whenever you like.');
        return;
      }

      if (!this.hooks.onBreakReply) return;
      const reply = await this.hooks.onBreakReply(heard);
      if (!reply) return;
      this.hooks.onTalk?.(reply);
      await this.speakOut(reply);
    }
  }

  /** Say something out loud and wait until he has finished. */
  private speakOut(text: string): Promise<void> {
    setRuntime({ pose: 'speak' });
    return new Promise<void>((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        if (botRuntime.pose === 'speak') setRuntime({ pose: 'idle' });
        resolve();
      };
      speak(text, { onEnd: finish });
      // Safety net if the browser never fires onend.
      setTimeout(finish, Math.min(180_000, 10_000 + text.length * 90));
    });
  }

  private clearBreakPhoto(): void {
    const current = useSosoStore.getState().stagePhoto;
    if (current?.kind === 'break') useSosoStore.getState().clearStagePhoto();
  }

  private finishCurrent(): void {
    const behaviour = this.current;
    this.current = null;

    if (!behaviour) return;

    if (behaviour.kind === 'walk') {
      setRuntime({ moveIntent: 0, pose: 'idle' });
    } else if (behaviour.kind === 'sleep') {
      setRuntime({ pose: 'idle', lookPitch: 0, lookYaw: 0 });
    } else if (behaviour.kind === 'glance') {
      // The head comes back to centre.
      setRuntime({ lookYaw: 0 });
    } else if (behaviour.kind === 'think') {
      setRuntime({ pose: 'idle', lookPitch: 0, lookYaw: 0 });
    } else if (behaviour.kind === 'break') {
      // The break is over — the conversation loop stops and the photograph
      // goes away.
      this.breakToken += 1;
      this.clearBreakPhoto();
      useSosoStore.getState().setBreakActive(false);
    } else if (behaviour.kind === 'talk') {
      if (botRuntime.pose === 'speak') setRuntime({ pose: 'idle' });
    }

    this.index += 1;
    if (this.index >= this.plan.length) {
      this.index = 0;
      this.plan = this.buildPlan();
    }
  }
}

/* ------------------------------------------------------------------ */
/*  Registry so the UI can pause him                                    */
/* ------------------------------------------------------------------ */

export { registerEngine, toggleAutonomy, isAutonomyPaused, takeBreakNow, endBreak, isOnBreak } from './engineRegistry';
