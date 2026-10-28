import { create } from 'zustand';
import { shallow } from 'zustand/shallow';
import { api, streamChat } from './api';
import { speak, stopSpeaking } from './speech';
import { botRuntime, setRuntime } from './botRuntime';
import { endBreak, takeBreakNow } from './engineRegistry';
import { isGreeting, pickGreetingPhoto, pickSide } from './photos';
import type {
  AppNotification,
  AutonomyStatus,
  BotPose,
  BrainStatus,
  ChatMessage,
  Command,
  Fact,
  Idea,
  Observation,
  Profile,
  ResearchEntry,
  ServerStatus,
} from '@/types';

export type Tab = 'talk' | 'voice' | 'vision' | 'memory' | 'ideas' | 'reflect' | 'logs';

let poseTimer: ReturnType<typeof setTimeout> | null = null;
let cancelSpeech: (() => void) | null = null;
let glanceTimer: ReturnType<typeof setTimeout> | null = null;

const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

let greetingTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * He is being called by name or greeted — put a photograph of the operator
 * beside him for a moment.
 *
 * This happens the instant he is spoken to, before the brain has finished
 * thinking, so it feels like a reaction rather than a reply.
 */
function greetWithPhoto(text: string): void {
  if (!isGreeting(text)) return;

  const store = useSosoStore.getState();
  // If a break photograph is up, remember it — the greeting puts its own up
  // for a moment and then hands the stage back.
  const previous = store.stagePhoto?.kind === 'break' ? store.stagePhoto : null;

  store.showStagePhoto({
    src: pickGreetingPhoto(),
    side: pickSide(),
    kind: 'greeting',
  });

  if (greetingTimer) clearTimeout(greetingTimer);
  greetingTimer = setTimeout(() => {
    greetingTimer = null;
    const current = useSosoStore.getState().stagePhoto;
    if (current?.kind !== 'greeting') return;
    if (previous) useSosoStore.getState().showStagePhoto(previous);
    else useSosoStore.getState().clearStagePhoto();
  }, 11_000);
}

function readVoiceMode(): boolean {
  try {
    return localStorage.getItem('soso.voiceMode') !== 'false';
  } catch {
    return true;
  }
}

interface SosoState {
  /* ---------------- bot ---------------- */
  pose: BotPose;
  facing: 'left' | 'right';
  moveIntent: number;
  lookPitch: number;
  lookYaw: number;
  manualHoldUntil: number;
  battery: number;

  /* ---------------- ui ---------------- */
  tab: Tab;
  messages: ChatMessage[];
  notifications: AppNotification[];
  ideas: Idea[];
  observations: Observation[];
  facts: Fact[];
  research: ResearchEntry[];
  autonomy: AutonomyStatus | null;
  brain: BrainStatus | null;
  status: ServerStatus | null;
  speakReplies: boolean;
  busy: boolean;
  thinking: boolean;
  lastIdea: Idea | null;
  /** What Soso is doing at the moment, shown next to him. */
  activity: string;
  /** The master switch. */
  power: boolean;
  /** Hide the 3D bot on stage so text is easier to read on a phone. */
  hideSoso: boolean;
  /** Whether he is allowed to file new ideas. */
  ideasEnabled: boolean;
  profile: Profile | null;
  /** Voice mode — he speaks aloud and listens back. */
  voiceMode: boolean;
  /** Live state of the phone-style call. */
  callState: 'idle' | 'connecting' | 'listening' | 'thinking' | 'speaking';
  /** What he last heard you say, for the voice panel. */
  lastHeard: string;
  /** A photograph standing beside him on the stage. */
  stagePhoto: { src: string; side: 'left' | 'right'; kind: 'break' | 'greeting' } | null;
  /** Hands-free: the mic stays open and he answers out loud. */
  handsFree: boolean;
  /** Messages typed while he was busy, waiting their turn. */
  queuedMessages: { text: string; mode: 'text' | 'voice' }[];
  /** True while he is taking a break — the microphone belongs to him then. */
  breakActive: boolean;

  /* ---------------- theme & layout ---------------- */
  theme: 'cyan' | 'white';
  layout: 'split' | 'compact' | 'focus';
  splitRatio: number; // 0-1, left panel width ratio

  /* ---------------- actions ---------------- */
  setTab: (tab: Tab) => void;
  setPose: (pose: BotPose, ttl?: number) => void;
  /** Mirror a pose into the UI without owning its lifetime. */
  mirrorPose: (pose: BotPose) => void;
  setMoveIntent: (dir: number, manual?: boolean) => void;
  lookBy: (delta: number) => void;
  /** Turn his head to one side without interrupting his work. */
  glance: (dir: -1 | 1) => void;
  setFacing: (facing: 'left' | 'right') => void;
  toggleLie: () => void;
  toggleSleep: () => void;
  toggleHideSoso: () => void;
  wake: () => void;
  setSpeakReplies: (on: boolean) => void;
  setBehaviour: (label: string) => void;
  setActivity: (activity: string) => void;
  setPower: (on: boolean) => Promise<void>;
  setIdeasEnabled: (on: boolean) => Promise<void>;
  applyCommands: (commands: Command[]) => Promise<void>;
  setVoiceMode: (on: boolean) => void;
  setCallState: (state: 'idle' | 'connecting' | 'listening' | 'thinking' | 'speaking') => void;
  pushUserMessage: (content: string, mode?: 'text' | 'voice') => void;
  pushAssistantMessage: (content: string, mode?: 'text' | 'voice') => void;
  /** Report something that went wrong — shown now and kept in the log. */
  reportError: (entry: {
    source: string;
    message: string;
    title?: string;
    detail?: string;
    hint?: string;
    severity?: string;
  }) => void;
  /** Put a photograph beside Soso, or take it away. */
  showStagePhoto: (photo: { src: string; side: 'left' | 'right'; kind: 'break' | 'greeting' }) => void;
  clearStagePhoto: () => void;
  setHandsFree: (on: boolean) => void;
  setBreakActive: (on: boolean) => void;
  /** Send him on his break now, or end the break he is on. */
  takeBreak: () => void;
  endBreak: () => void;
  /** Say something to him and get his answer, without taking over the mic. */
  chatWith: (text: string, mode?: 'text' | 'voice') => Promise<string | null>;

  /* ---------------- theme & layout ---------------- */
  setTheme: (theme: 'cyan' | 'white') => void;
  setLayout: (layout: 'split' | 'compact' | 'focus') => void;
  setSplitRatio: (ratio: number) => void;

  sendMessage: (text: string, mode?: 'text' | 'voice') => Promise<void>;
  /** Soso says something on his own — no brain involved. */
  sayLocally: (text: string) => void;
  pushNotification: (n: Omit<AppNotification, 'id' | 'ts'>) => void;
  dismissNotification: (id: string) => void;
  clearNotifications: () => void;

  refreshStatus: () => Promise<void>;
  refreshMemory: () => Promise<void>;
  updateIdeaStatus: (id: number, status: string) => Promise<void>;
  runAutonomy: (topic?: string) => Promise<void>;
  clearMemory: () => Promise<void>;
}

export const useSosoStore = create<SosoState>((set, get) => ({
  pose: 'idle',
  facing: 'right',
  moveIntent: 0,
  lookPitch: 0,
  lookYaw: 0,
  manualHoldUntil: 0,
  battery: 0.92,

  tab: 'talk',
  messages: [],
  notifications: [],
  ideas: [],
  observations: [],
  facts: [],
  research: [],
  autonomy: null,
  brain: null,
  status: null,
  speakReplies: true,
  busy: false,
  thinking: false,
  lastIdea: null,
  activity: 'idle',
  power: true,
  hideSoso: false,
  ideasEnabled: true,
  profile: null,
  voiceMode: readVoiceMode(),
  callState: 'idle',
  lastHeard: '',
  stagePhoto: null,
  handsFree: false,
  queuedMessages: [],
  breakActive: false,
  theme: 'cyan',
  layout: 'split',
  splitRatio: 0.35,

  setVoiceMode: (voiceMode) => {
    set({ voiceMode });
    try {
      localStorage.setItem('soso.voiceMode', voiceMode ? 'true' : 'false');
    } catch {
      /* private mode */
    }
    if (!voiceMode) {
      set({ callState: 'idle' });
      stopSpeaking();
    }
  },

  setCallState: (callState) => set({ callState }),

  pushUserMessage: (content, mode = 'text') => {
    greetWithPhoto(content);
    set((s) => ({
      messages: [
        ...s.messages,
        { id: uid(), role: 'user', content, mode, ts: Date.now() },
      ],
      lastHeard: content,
    }));
  },

  pushAssistantMessage: (content, mode = 'text') =>
    set((s) => ({
      messages: [
        ...s.messages,
        { id: uid(), role: 'assistant', content, mode, ts: Date.now() },
      ],
    })),

  /**
   * Something went wrong.
   *
   * It is shown as a notification straight away, and written to the server's
   * log so it is still there when the notification has gone.
   */
  reportError: (entry) => {
    const message = entry.message || 'Something went wrong';
    get().pushNotification({
      kind: 'error',
      title: entry.title || `Something went wrong: ${entry.source}`,
      body: entry.hint ? `${message} — ${entry.hint}` : message,
    });

    void api.reportError({
      source: entry.source,
      message,
      detail: entry.detail,
      hint: entry.hint,
      severity: entry.severity,
    });
  },

  showStagePhoto: (photo) => set({ stagePhoto: photo }),

  clearStagePhoto: () => set({ stagePhoto: null }),

  setHandsFree: (handsFree) => set({ handsFree }),

  setBreakActive: (breakActive) => set({ breakActive }),

  takeBreak: () => {
    if (!takeBreakNow()) return;
    get().pushNotification({
      kind: 'system',
      title: 'Soso is taking a break',
      body: 'He will read back an idea and talk it through with you.',
    });
  },

  endBreak: () => {
    if (!endBreak()) return;
    get().pushNotification({
      kind: 'system',
      title: 'Break over',
      body: 'He is back to work.',
    });
  },

  /**
   * Talk to him without taking over the microphone.
   *
   * The break uses this: it is a conversation, but the break keeps its own
   * voice and its own turn — so nothing here takes the mic, and nothing here
   * stops the behaviour engine.
   */
  chatWith: async (text, mode = 'text') => {
    const trimmed = text.trim();
    if (!trimmed) return null;

    get().pushUserMessage(trimmed, mode);

    try {
      const result = await api.chat(trimmed, mode);
      get().pushAssistantMessage(result.reply, mode);

      if (result.commands?.length) {
        await get().applyCommands(result.commands);
      }

      return result.reply;
    } catch {
      return null;
    }
  },

  setTab: (tab) => set({ tab }),

  setPose: (pose, ttl) => {
    if (poseTimer) {
      clearTimeout(poseTimer);
      poseTimer = null;
    }
    set({ pose });
    setRuntime({ pose });
    if (ttl) {
      poseTimer = setTimeout(() => {
        if (get().pose === pose) {
          const next = pose === 'sleep' ? 'sleep' : 'idle';
          set({ pose: next });
          setRuntime({ pose: next });
        }
      }, ttl);
    }
  },

  mirrorPose: (pose) => {
    set({ pose });
    setRuntime({ pose });
  },

  setMoveIntent: (dir, manual = true) => {
    const next = dir > 0 ? 1 : dir < 0 ? -1 : 0;
    const state = get();
    const facing = next === 0 ? state.facing : next > 0 ? 'right' : 'left';
    const pose = next !== 0 ? 'walk' : state.pose === 'walk' ? 'idle' : state.pose;

    if (manual) {
      const holdUntil = Date.now() + 900;
      set({ moveIntent: next, manualHoldUntil: holdUntil, facing, pose });
      setRuntime({ moveIntent: next, facing: facing === 'left' ? -1 : 1, pose, holdUntil });
      return;
    }
    set({ moveIntent: next, facing, pose });
    setRuntime({ moveIntent: next, facing: facing === 'left' ? -1 : 1, pose });
  },

  lookBy: (delta) => {
    const pitch = Math.max(-0.6, Math.min(0.6, get().lookPitch + delta));
    const state = get();
    const pose = state.pose === 'walk' ? 'walk' : 'look';
    set({ lookPitch: pitch, pose });
    setRuntime({ lookPitch: pitch, pose, holdUntil: Date.now() + 900 });
    if (poseTimer) clearTimeout(poseTimer);
    poseTimer = setTimeout(() => {
      if (get().pose === 'look') {
        set({ pose: 'idle' });
        setRuntime({ pose: 'idle', lookPitch: 0 });
      }
    }, 1600);
  },

  /**
   * Turn his head to one side without stopping anything.
   *
   * This is his only reaction: the head moves, the work carries on.
   */
  glance: (dir: -1 | 1) => {
    set({ lookYaw: dir * 0.55 });
    setRuntime({ lookYaw: dir * 0.55 });
    if (glanceTimer) clearTimeout(glanceTimer);
    glanceTimer = setTimeout(() => {
      glanceTimer = null;
      set({ lookYaw: 0 });
      setRuntime({ lookYaw: 0 });
    }, 2600);
  },

  setFacing: (facing) => {
    set({ facing });
    setRuntime({ facing: facing === 'left' ? -1 : 1 });
  },

  toggleLie: () => {
    const state = get();
    if (state.pose === 'sleep') return;
    const lying = state.pose !== 'lie';
    const pose = lying ? 'lie' : 'idle';
    set({ pose, moveIntent: 0 });
    setRuntime({ pose, moveIntent: 0 });
  },

  toggleSleep: () => {
    const state = get();
    const pose = state.pose === 'sleep' ? 'idle' : 'sleep';
    set({ pose, moveIntent: 0 });
    setRuntime({ pose, moveIntent: 0 });
  },

  toggleHideSoso: () => set((s) => ({ hideSoso: !s.hideSoso })),

  wake: () => {
    set({ pose: 'idle', moveIntent: 0, lookPitch: 0 });
    setRuntime({ pose: 'idle', moveIntent: 0, lookPitch: 0 });
  },

  setSpeakReplies: (speakReplies) => set({ speakReplies }),

  setBehaviour: (behaviour) => set({ activity: behaviour }),

  setActivity: (activity) => set({ activity }),

  setPower: async (on) => {
    try {
      const result = await api.power(on);
      const pose: BotPose = result.power ? 'idle' : 'sleep';
      set({ power: result.power, pose, moveIntent: 0 });
      setRuntime({ pose, moveIntent: 0 });
      if (!result.power) {
        // No photograph when he is switched off.
        set({ stagePhoto: null, breakActive: false });
      }
      get().pushNotification({
        kind: 'system',
        title: result.power ? 'Soso is on' : 'Soso is off',
        body: result.power
          ? 'He is awake, watching and thinking again.'
          : 'He has stopped working until you switch him back on.',
      });
    } catch (error) {
      get().pushNotification({
        kind: 'error',
        title: 'Could not switch him',
        body: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  },

  setIdeasEnabled: async (on) => {
    try {
      const result = await api.setIdeasEnabled(on);
      set({ ideasEnabled: result.ideasEnabled });
      get().pushNotification({
        kind: 'system',
        title: on ? 'New ideas are on' : 'New ideas are paused',
        body: on
          ? 'He will keep researching and filing.'
          : 'The ideas he already saved are all still in his memory.',
      });
    } catch (error) {
      get().pushNotification({
        kind: 'error',
        title: 'Could not change that',
        body: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  },

  /**
   * Commands the operator gave by voice or text take effect here.
   */
  applyCommands: async (commands) => {
    for (const command of commands ?? []) {
      switch (command.type) {
        case 'power_off':
          await get().setPower(false);
          break;
        case 'power_on':
          await get().setPower(true);
          break;
        case 'ideas_stop':
          await get().setIdeasEnabled(false);
          break;
        case 'ideas_resume':
          await get().setIdeasEnabled(true);
          break;
        case 'research':
          if (command.value) {
            get().setActivity(`researching ${command.value}`);
            await get().runAutonomy(command.value);
          }
          break;
        case 'sleep':
          // He only sleeps when he is switched off — so that is what this
          // does. He wakes up again when you switch him on.
          await get().setPower(false);
          break;
        default:
          break;
      }
    }
  },

  sendMessage: async (text, mode = 'text') => {
    const trimmed = text.trim();
    if (!trimmed) return;

    // If he is still busy, hold the message rather than throwing it away.
    // "power off" followed by "power on" must not lose the second one.
    if (get().busy) {
      const queue = [...get().queuedMessages, { text: trimmed, mode }];
      set({ queuedMessages: queue.slice(-5) });
      return;
    }

    greetWithPhoto(trimmed);

    const userMessage: ChatMessage = {
      id: uid(),
      role: 'user',
      content: trimmed,
      mode,
      ts: Date.now(),
    };
    const thinkingMessage: ChatMessage = {
      id: uid(),
      role: 'assistant',
      content: '',
      mode,
      ts: Date.now(),
      pending: true,
    };

    set((s) => ({
      messages: [...s.messages, userMessage, thinkingMessage],
      busy: true,
      thinking: true,
    }));
    setRuntime({ pose: 'think', holdUntil: Date.now() + 1200 });

    try {
      let streamed = '';
      const result = await streamChat(trimmed, mode, (_chunk, full) => {
        streamed = full;
        set((s) => ({
          messages: s.messages.map((m) => (m.id === thinkingMessage.id ? { ...m, content: full } : m)),
        }));
      });

      const reply = result.reply || streamed;
      set((s) => ({
        messages: s.messages.map((m) =>
          m.id === thinkingMessage.id
            ? { ...m, content: reply || '(Soso stayed quiet)', pending: false }
            : m,
        ),
        busy: false,
        thinking: false,
      }));
      setRuntime({ pose: 'speak' });

      if (result.commands?.length) {
        void get().applyCommands(result.commands);
      }

      // If a provider failed, say so — but only claim he used the offline brain
      // when he really did. Another provider may have answered perfectly well.
      if (result.failures?.length) {
        const offline =
          result.provider === 'local' || result.provider === 'none' || !result.provider;
        get().pushNotification({
          kind: 'error',
          title: offline ? 'Soso used his offline brain' : 'A provider was skipped',
          body: result.failures.map((f) => `${f.label}: ${f.error}`).join(' | '),
        });
      }

      if (get().speakReplies && reply) {
        cancelSpeech?.();
        cancelSpeech = speak(reply, {
          onEnd: () => {
            if (botRuntime.pose === 'speak') setRuntime({ pose: 'idle' });
          },
        });
      } else {
        setTimeout(() => {
          if (botRuntime.pose === 'speak') setRuntime({ pose: 'idle' });
        }, 900);
      }

      // Anything typed while he was busy goes now.
      const queued = get().queuedMessages;
      if (queued.length) {
        set({ queuedMessages: [] });
        const next = queued[0];
        const rest = queued.slice(1);
        if (rest.length) set({ queuedMessages: rest });
        window.setTimeout(() => void get().sendMessage(next.text, next.mode), 400);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Something went wrong';
      set((s) => ({
        messages: s.messages.map((m) =>
          m.id === thinkingMessage.id ? { ...m, content: `⚠ ${message}`, pending: false } : m,
        ),
        busy: false,
        thinking: false,
      }));
      setRuntime({ pose: 'idle' });

      // It is shown and it is kept, so it can be looked at later.
      get().reportError({
        source: 'chat',
        message,
        detail: error instanceof Error ? error.stack?.split('\n').slice(0, 5).join('\n') : undefined,
      });

      // Anything typed while he was busy still deserves an answer.
      const queued = get().queuedMessages;
      if (queued.length) {
        set({ queuedMessages: [] });
        const next = queued[0];
        window.setTimeout(() => void get().sendMessage(next.text, next.mode), 400);
      }
    }
  },

  sayLocally: (text) => {
    const message: ChatMessage = {
      id: uid(),
      role: 'assistant',
      content: text,
      mode: 'text',
      ts: Date.now(),
    };
    set((s) => ({ messages: [...s.messages, message] }));
    setRuntime({ pose: 'speak' });
    cancelSpeech?.();
    cancelSpeech = speak(text, {
      onEnd: () => {
        if (botRuntime.pose === 'speak') setRuntime({ pose: 'idle' });
      },
    });
  },

  /**
   * Toasts fade away on their own — the operator should never have to clear
   * a pile of them. Errors stay longer because they need reading.
   */
  pushNotification: (n) => {
    const id = uid();
    set((s) => ({
      notifications: [{ ...n, id, ts: Date.now() }, ...s.notifications].slice(0, 40),
    }));

    const lifetime = n.kind === 'error' ? 14000 : 7000;
    setTimeout(() => {
      set((s) => ({ notifications: s.notifications.filter((x) => x.id !== id) }));
    }, lifetime);
  },

  dismissNotification: (id) =>
    set((s) => ({ notifications: s.notifications.filter((n) => n.id !== id) })),

  clearNotifications: () => set({ notifications: [] }),

  refreshStatus: async () => {
    try {
      const status = await api.status();
      set({
        status,
        brain: status.brain,
        autonomy: status.autonomy,
        profile: status.profile ?? get().profile,
        power: status.power ?? get().power,
        ideasEnabled: status.ideasEnabled ?? get().ideasEnabled,
      });
    } catch {
      /* server asleep — keep the last known state */
    }
  },

  refreshMemory: async () => {
    try {
      const memory = await api.memory();
      set({
        facts: memory.facts,
        observations: memory.observations,
        ideas: memory.ideas,
        research: memory.research,
      });
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Something went wrong';
      get().pushNotification({
        kind: 'error',
        title: 'Memory connection failed',
        body: message,
      });
      console.error('[store] refreshMemory failed:', e);
    }
  },

  updateIdeaStatus: async (id, status) => {
    try {
      const updated = await api.updateIdea(id, status);
      set((s) => ({
        ideas: s.ideas.map((i) => (i.id === id ? { ...i, status: updated.status } : i)),
      }));
    } catch {
      /* non-fatal */
    }
  },

  runAutonomy: async (topic) => {
    try {
      await api.runAutonomy(topic);
      get().pushNotification({
        kind: 'autonomy',
        title: 'Soso is heading out',
        body: topic ? `He is researching "${topic}".` : 'He is picking something to dig into.',
      });
    } catch (error) {
      get().pushNotification({
        kind: 'error',
        title: 'Could not start the run',
        body: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  },

  clearMemory: async () => {
    try {
      // Nothing is destroyed — it is hidden from his working memory.
      await api.clearMemory();
      set({ facts: [], observations: [], ideas: [], research: [], messages: [] });
      get().pushNotification({
        kind: 'system',
        title: 'His memory is hidden',
        body: 'Nothing was deleted — everything is still there if you want it back.',
      });
    } catch {
      /* non-fatal */
    }
  },

  /* ---------------- theme & layout ---------------- */
  setTheme: (theme) => {
    set({ theme });
    try {
      localStorage.setItem('soso.theme', theme);
      document.documentElement.setAttribute('data-theme', theme);
    } catch {
      /* private mode */
    }
  },

  setLayout: (layout) => set({ layout }),

  setSplitRatio: (ratio) => {
    const clamped = Math.max(0.15, Math.min(0.85, ratio));
    set({ splitRatio: clamped });
  },

  // Selectors with shallow equality for performance - prevents unnecessary re-renders
  getMessages: () => get().messages,
  getNotifications: () => get().notifications,
  getIdeas: () => get().ideas,
  getFacts: () => get().facts,
  getObservations: () => get().observations,
  getResearch: () => get().research,
}));

export const stopAllSpeech = () => {
  cancelSpeech?.();
  cancelSpeech = null;
  stopSpeaking();
};
