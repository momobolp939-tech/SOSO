import { api } from './api';
import { listenOnce, speak, stopSpeaking } from './speech';
import { useSosoStore } from './store';

/**
 * Voice mode — Soso as a phone call.
 *
 * He speaks, then listens, then answers, then listens again. It is the same
 * loop whether you start it by hand or he starts it on his break.
 */

export type CallState = 'idle' | 'connecting' | 'listening' | 'thinking' | 'speaking';

let callActive = false;
let listener: { stop: () => void } | null = null;
let silenceTimer: ReturnType<typeof setTimeout> | null = null;

const HANG_UP = /\b(hang\s*up|stop\s+listening|that's\s+all|end\s+the\s+call|goodbye|bye\s+bye)\b/i;

/**
 * How long the room has to be quiet before he decides you have finished.
 *
 * This is what makes it feel like a conversation rather than a walkie-talkie:
 * you stop talking, he waits a moment so you can add a thought, and then he
 * answers.
 */
const SILENCE_MS = 4000;

/**
 * How long to wait for him to finish speaking before opening the microphone.
 *
 * If the browser never tells us the speech ended, the microphone still opens
 * — otherwise a silent voice would leave him deaf.
 */
const SPEECH_GUARD_MS = 45_000;

function setState(state: CallState) {
  useSosoStore.getState().setCallState(state);
}

function clearSilence() {
  if (silenceTimer) {
    clearTimeout(silenceTimer);
    silenceTimer = null;
  }
}

export function isCallActive() {
  return callActive;
}

/**
 * Listen once and return what was said, or null if nothing was.
 *
 * `timeoutMs` is how long the microphone stays open waiting for you to start
 * talking. Once you have started, the room only has to be quiet for a
 * moment before he answers — so he does not sit waiting out a long timeout
 * after you have already stopped.
 */
export function listenOnceForReply(timeoutMs = 12000): Promise<string | null> {
  return new Promise((resolve) => {
    let settled = false;
    let finalText = '';
    let interimText = '';
    let cap: ReturnType<typeof setTimeout> | null = null;

    const finish = (value: string | null) => {
      if (settled) return;
      settled = true;
      clearSilence();
      if (cap) clearTimeout(cap);
      listener = null;
      resolve(value);
    };

    /** What was actually said — the interim words count too. */
    const heard = () => `${finalText} ${interimText}`.replace(/\s+/g, ' ').trim();

    // The overall cap: how long he waits for you to say anything at all.
    cap = setTimeout(() => {
      listener?.stop();
      finish(heard() || null);
    }, timeoutMs);
    silenceTimer = cap;

    listener = listenOnce({
      onInterim: (text) => {
        interimText = text;
        if (!heard()) return;

        // You have started talking — from now on it is the quiet that counts.
        clearSilence();
        silenceTimer = setTimeout(() => {
          listener?.stop();
          finish(heard() || null);
        }, SILENCE_MS);
      },
      onFinal: (text) => {
        finalText = text;
        interimText = '';
        finish(text);
      },
      onError: () => finish(null),
      onEnd: () => {
        if (!heard()) finish(null);
      },
    });
  });
}

/**
 * Say something, then listen for the answer.
 * Used by his break so he can talk it through out loud.
 */
export async function speakThenListen(text: string): Promise<string | null> {
  if (!useSosoStore.getState().voiceMode) return null;

  setState('speaking');

  await new Promise<void>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(safety);
      resolve();
    };

    speak(text, { onEnd: finish });
    // Safety net if the browser never fires onend.
    const safety = setTimeout(finish, Math.min(SPEECH_GUARD_MS, 8000 + text.length * 90));
  });

  setState('listening');
  return listenOnceForReply();
}

/**
 * Say something, and make sure the microphone opens afterwards.
 *
 * Waiting for the browser to tell us the speech ended is not safe: some
 * browsers never fire the event, and then he would never listen again. So
 * there is always a guard.
 */
function speakAndThenListen(text: string, onDone: () => void): void {
  let opened = false;
  const openMic = () => {
    if (opened) return;
    opened = true;
    onDone();
  };

  speak(text, {
    onEnd: openMic,
    onStart: () => setState('speaking'),
  });

  // If the voice never reports back, open the microphone anyway.
  setTimeout(openMic, Math.min(SPEECH_GUARD_MS, 8000 + text.length * 90));
}

/**
 * Start the call. He opens, then listens, then answers — forever, until you
 * hang up or go quiet.
 */
export function startCall(opening?: string) {
  if (callActive) return;
  if (!useSosoStore.getState().voiceMode) {
    useSosoStore.getState().setVoiceMode(true);
  }
  // A call and hands-free both want the microphone — the call wins.
  if (useSosoStore.getState().handsFree) {
    useSosoStore.getState().setHandsFree(false);
  }
  if (!useSosoStore.getState().power) {
    useSosoStore.getState().pushAssistantMessage('I am powered off, master. Switch me on first.');
    return;
  }

  callActive = true;
  setState('connecting');

  const line =
    opening ??
    useSosoStore
      .getState()
      .profile?.greeting ??
      "I'm with you, master. Go ahead.";

  setState('speaking');
  speakAndThenListen(line, () => void listenStep());
}

async function listenStep() {
  if (!callActive) return;
  setState('listening');

  // A long pause is not a reason to hang up — you might just be thinking, or
  // reading. He keeps listening until you say something or say goodbye.
  const heard = await listenOnceForReply(30000);

  if (!callActive) return;

  if (!heard) {
    // Nothing this time — open the microphone again and wait.
    setState('listening');
    void listenStep();
    return;
  }

  if (HANG_UP.test(heard)) {
    await respond(heard, true);
    endCall();
    return;
  }

  await respond(heard, false);
}

/** Filler phrases the brain sometimes emits when it has nothing real to say. */
const FILLER = [
  /nothing new/i,
  /still calculating/i,
  /still thinking/i,
  /working it out/i,
  /hold on/i,
  /one moment/i,
  /let me see/i,
  /give me a second/i,
];

function isFillerReply(text: string): boolean {
  const lower = text.toLowerCase().trim();
  return FILLER.some((re) => re.test(lower)) || lower.length < 3;
}

/** A useful fallback when the brain has nothing real to say. */
const FALLBACK_REPLIES = [
  "I'm listening, master. What's on your mind?",
  "Go ahead — I'm here.",
  "Nothing new on my end. What are we looking at?",
  "I'm with you. Say what you need.",
];

/** Send what was heard to the brain, speak the answer, then listen again. */
export async function respond(heard: string, isEnding = false) {
  const store = useSosoStore.getState();
  store.pushUserMessage(heard, 'voice');

  setState('thinking');

  try {
    const result = await api.chat(heard, 'voice');

    // The brain sometimes has nothing real to say — swap filler for something useful.
    let reply = result.reply || '';
    if (isFillerReply(reply)) {
      reply = FALLBACK_REPLIES[Math.floor(Math.random() * FALLBACK_REPLIES.length)];
    }

    store.pushAssistantMessage(reply, 'voice');

    // Commands spoken out loud still take effect — "switch him off" has to
    // work when it is said rather than typed.
    if (result.commands?.length) {
      void store.applyCommands(result.commands);
    }

    if (isEnding) return;

    // If the call was hung up while he was thinking, say nothing.
    if (!callActive) return;

    setState('speaking');
    speakAndThenListen(reply, () => void listenStep());
  } catch {
    store.pushAssistantMessage('I lost the thread there, master. Say that again?', 'voice');
    // The call is still open — he goes back to listening.
    if (!callActive) return;
    setState('listening');
    void listenStep();
  }
}

export function endCall() {
  callActive = false;
  clearSilence();
  listener?.stop();
  listener = null;
  stopSpeaking();
  setState('idle');
}
