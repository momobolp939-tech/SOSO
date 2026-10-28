/* ------------------------------------------------------------------ */
/*  Minimal Web Speech API typings (not in lib.dom)                    */
/* ------------------------------------------------------------------ */

import { api, speakAudio } from './api';

interface SpeechRecognitionAlternative {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionResult {
  readonly length: number;
  isFinal: boolean;
  [index: number]: SpeechRecognitionAlternative;
}

interface SpeechRecognitionResultList {
  readonly length: number;
  [index: number]: SpeechRecognitionResult;
}

interface SpeechRecognitionEvent extends Event {
  resultIndex: number;
  results: SpeechRecognitionResultList;
}

interface SpeechRecognitionErrorEvent extends Event {
  error: string;
  message?: string;
}

interface SpeechRecognitionLike extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((event: SpeechRecognitionEvent) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  onstart: (() => void) | null;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

interface SpeechSynthesisErrorEvent extends Event {
  error: string;
  message?: string;
}

function getCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export function speechInputSupported(): boolean {
  return getCtor() !== null;
}

export function speechOutputSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export interface ListenerOptions {
  lang?: string;
  onInterim?: (text: string) => void;
  onFinal: (text: string) => void;
  onError?: (message: string) => void;
  onEnd?: () => void;
}

export interface Listener {
  stop: () => void;
}

/**
 * Listen once to a spoken phrase.
 */
export function listenOnce({ lang = 'en-US', onInterim, onFinal, onError, onEnd }: ListenerOptions): Listener {
  const Ctor = getCtor();
  if (!Ctor) {
    onError?.('This browser cannot listen yet. Try Chrome or Edge.');
    return { stop: () => {} };
  }

  const recognition = new Ctor();
  recognition.lang = lang;
  recognition.continuous = false;
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;

  let finalText = '';
  let interimText = '';

  recognition.onresult = (event) => {
    let interim = '';
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      const result = event.results[i];
      if (result.isFinal) {
        finalText += result[0].transcript;
      } else {
        interim += result[0].transcript;
      }
    }
    interimText = interim;
    if (interim) onInterim?.(interim);
  };

  recognition.onerror = (event) => {
    onError?.(event.error === 'not-allowed' ? 'Microphone permission denied' : event.error);
  };

  recognition.onend = () => {
    // Chrome sometimes never marks the words as final — hand over what it
    // heard either way, rather than throwing the answer away.
    const text = `${finalText} ${interimText}`.replace(/\s+/g, ' ').trim();
    if (text) onFinal(text);
    onEnd?.();
  };

  try {
    recognition.start();
  } catch {
    onError?.('Could not start the microphone');
  }

  return { stop: () => recognition.abort() };
}

export interface ContinuousListenerOptions {
  lang?: string;
  /** How long the room has to be quiet before he decides you have finished. */
  silenceMs?: number;
  /** Called with everything said so far, while it is being said. */
  onInterim?: (text: string) => void;
  /** Called when you stop talking — this is the moment he should answer. */
  onSpeechEnd: (text: string) => void;
  onError?: (message: string) => void;
}

/**
 * Keep the microphone open and work out when you have stopped talking.
 *
 * This is what makes it feel like a call rather than a walkie-talkie: the mic
 * stays hot, and the moment you go quiet he answers out loud.
 *
 * Browsers stop the recogniser after a pause, so it is quietly restarted —
 * and the text is only handed over once the room has been quiet for a moment,
 * so half-finished words are not treated as a complete question.
 */
export function listenContinuous({
  lang = 'en-US',
  silenceMs = 7000,
  onInterim,
  onSpeechEnd,
  onError,
}: ContinuousListenerOptions): Listener {
  const Ctor = getCtor();
  if (!Ctor) {
    onError?.('This browser cannot listen yet. Try Chrome or Edge.');
    return { stop: () => {} };
  }

  let alive = true;
  let finalText = '';
  let interimText = '';
  let lastActivity = Date.now();
  let startedAt = Date.now();
  let handedOver = false;
  let recognition: SpeechRecognitionLike | null = null;
  let timer: number | null = null;

  const clearTimer = () => {
    if (timer !== null) {
      window.clearTimeout(timer);
      timer = null;
    }
  };

  /**
   * What has actually been said.
   *
   * Chrome often keeps the words in the interim bucket for a long time in
   * continuous mode, so the interim text counts too — otherwise the whole
   * sentence is thrown away and he never answers.
   */
  const heard = () => `${finalText} ${interimText}`.replace(/\s+/g, ' ').trim();

  const handOver = () => {
    if (handedOver) return;
    const text = heard();
    if (!text) return;
    handedOver = true;
    finalText = '';
    interimText = '';
    onSpeechEnd(text);
  };

  const start = () => {
    if (!alive || !Ctor) return;

    try {
      recognition = new Ctor();
    } catch {
      onError?.('Could not start the microphone');
      return;
    }

    recognition.lang = lang;
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    recognition.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        if (result.isFinal) {
          finalText += result[0].transcript;
        } else {
          interim += result[0].transcript;
        }
      }
      interimText = interim;
      if (interim || finalText) lastActivity = Date.now();
      onInterim?.(heard());
    };

    recognition.onerror = (event) => {
      if (event.error === 'no-speech' || event.error === 'aborted') return;
      onError?.(event.error === 'not-allowed' ? 'Microphone permission denied' : event.error);
    };

    // The browser stops listening after a pause — pick it straight back up.
    recognition.onend = () => {
      if (!alive) return;
      window.setTimeout(start, 250);
    };

    try {
      recognition.start();
    } catch {
      /* it is already running */
    }
  };

  // Watch for silence: that is the signal that you have finished. A very long
  // monologue is handed over too, so it does not run on forever.
  timer = window.setInterval(() => {
    if (!alive) return;
    const now = Date.now();
    if (now - startedAt > 120_000) {
      handOver();
      return;
    }
    if (heard() && now - lastActivity > silenceMs) {
      handOver();
    }
  }, 250);

  start();

  return {
    stop: () => {
      alive = false;
      handedOver = true;
      clearTimer();
      try {
        recognition?.abort();
      } catch {
        /* already stopped */
      }
    },
  };
}

let preferredVoice: SpeechSynthesisVoice | null = null;

/** How the browser is talking right now. */
export type VoiceSource = 'server' | 'browser' | 'none';

/** Which voice the operator has picked. */
export type VoiceChoice = 'auto' | 'server' | 'browser';

export interface VoiceState {
  source: VoiceSource;
  /** The server can give him a real text-to-speech voice. */
  server: boolean;
  /** The browser's own voice, if the machine has one installed. */
  browser: boolean;
  browserVoices: number;
  label: string;
  error: string | null;
  /** The provider requires telling people the voice is synthetic. */
  aiGenerated: boolean;
  /** How many of the day's server voices are left. */
  serverQuota?: { used: number; limit: number; remaining: number; resetAt: number } | null;
  /** What the operator chose. */
  choice: VoiceChoice;
}

function readVoiceChoice(): VoiceChoice {
  try {
    const raw = localStorage.getItem('soso.voiceSource');
    if (raw === 'server' || raw === 'browser' || raw === 'auto') return raw;
  } catch {
    /* private mode */
  }
  return 'auto';
}

let voiceChoice: VoiceChoice = readVoiceChoice();

const voiceState: VoiceState = {
  source: 'none',
  server: false,
  browser: false,
  browserVoices: 0,
  label: 'no voice yet',
  error: null,
  aiGenerated: false,
  serverQuota: null,
  choice: voiceChoice,
};

export function voiceStatus(): VoiceState {
  return { ...voiceState };
}

/**
 * Everyone who wants to know when his voice changes.
 *
 * The voice state lives outside React, so the panel needs a way to hear
 * about it — otherwise picking a different voice would change nothing on
 * screen.
 */
const voiceListeners = new Set<(state: VoiceState) => void>();

export function onVoiceChange(listener: (state: VoiceState) => void): () => void {
  voiceListeners.add(listener);
  listener(voiceStatus());
  return () => {
    voiceListeners.delete(listener);
  };
}

function announceVoiceChange() {
  const snapshot = voiceStatus();
  for (const listener of voiceListeners) {
    try {
      listener(snapshot);
    } catch {
      /* a broken listener must not break the others */
    }
  }
}

/**
 * Pick which voice to use.
 *
 * `auto` prefers the browser's own voice: it is free, instant, and unlimited.
 * The server's voice sounds better but Google's free tier allows only a
 * handful a day, so it is used when the browser has nothing to offer — or
 * whenever the operator asks for it.
 */
export function setVoiceChoice(choice: VoiceChoice) {
  voiceChoice = choice;
  voiceState.choice = choice;
  try {
    localStorage.setItem('soso.voiceSource', choice);
  } catch {
    /* private mode */
  }
  void refreshVoiceStatus();
}

function shouldUseServer(): boolean {
  if (voiceChoice === 'server') return voiceState.server;
  if (voiceChoice === 'browser') return false;
  return voiceState.server && !voiceState.browser;
}

/* ------------------------------------------------------------------ */
/*  Browser speech — the fallback voice                                 */
/* ------------------------------------------------------------------ */

function loadVoices(): SpeechSynthesisVoice[] {
  if (!speechOutputSupported()) return [];
  try {
    return window.speechSynthesis.getVoices();
  } catch {
    return [];
  }
}

function refreshBrowserVoices() {
  const voices = loadVoices();
  voiceState.browserVoices = voices.length;
  voiceState.browser = voices.length > 0;
  // The voice list arrives late in Chrome — pick it again once it lands.
  if (voices.length) preferredVoice = null;
  return voices;
}

export function pickVoice(): SpeechSynthesisVoice | null {
  if (preferredVoice) return preferredVoice;
  const voices = loadVoices();
  if (!voices.length) return null;
  preferredVoice =
    voices.find((v) => /en[-_]US/i.test(v.lang) && /female|samantha|zira|google us/i.test(v.name)) ||
    voices.find((v) => /en[-_]US/i.test(v.lang)) ||
    voices.find((v) => /^en/i.test(v.lang)) ||
    voices[0];
  return preferredVoice;
}

export interface SpeakOptions {
  rate?: number;
  pitch?: number;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (reason: string) => void;
}

/** Chrome can leave the engine paused; this nudges it awake. */
let watchdog: number | null = null;

function startWatchdog() {
  stopWatchdog();
  watchdog = window.setInterval(() => {
    const synth = window.speechSynthesis;
    if (!synth.speaking) {
      stopWatchdog();
      return;
    }
    if (synth.paused) synth.resume();
  }, 250);
}

function stopWatchdog() {
  if (watchdog !== null) {
    window.clearInterval(watchdog);
    watchdog = null;
  }
}

/**
 * Talk with the browser's own voice.
 *
 * Two Chrome quirks are handled here:
 *  - an utterance queued in the same tick as `cancel()` is silently dropped,
 *    so the new one is scheduled a beat later;
 *  - the engine sometimes stays paused after a cancel, so a watchdog resumes
 *    it while it is supposed to be talking.
 */
function speakBrowser(
  text: string,
  { rate = 1, pitch = 1.05, onStart, onEnd, onError }: SpeakOptions = {},
): () => void {
  const synth = window.speechSynthesis;
  if (!synth) {
    onError?.('synthesis-unavailable');
    onEnd?.();
    return () => {};
  }

  const utterance = new SpeechSynthesisUtterance(text);
  const voice = pickVoice();
  if (voice) utterance.voice = voice;
  utterance.rate = rate;
  utterance.pitch = pitch;

  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    stopWatchdog();
    onEnd?.();
  };

  utterance.onstart = () => onStart?.();
  utterance.onend = finish;
  utterance.onerror = (event) => {
    const reason = (event as SpeechSynthesisErrorEvent).error || 'unknown';
    // "interrupted" and "canceled" are just us talking over him.
    if (reason !== 'interrupted' && reason !== 'canceled') {
      onError?.(reason);
    }
    finish();
  };

  // Give Chrome a moment to clear the queue, otherwise it drops this one.
  const timer = window.setTimeout(() => {
    try {
      synth.speak(utterance);
      startWatchdog();
    } catch {
      onError?.('speak-failed');
      finish();
    }
  }, 80);

  return () => {
    window.clearTimeout(timer);
    stopWatchdog();
    try {
      synth.cancel();
    } catch {
      /* nothing to cancel */
    }
  };
}

/* ------------------------------------------------------------------ */
/*  Speaking — the server's real voice first, the browser as a backup   */
/* ------------------------------------------------------------------ */

let currentStop: (() => void) | null = null;
let currentAudio: HTMLAudioElement | null = null;
let speakToken = 0;
let speaking = false;

/** Is he talking out loud right now? */
export function isSpeaking(): boolean {
  return speaking;
}

/**
 * Ask the server for a real voice.
 *
 * If the server cannot do it — no key, no network, an error — the browser's
 * own voice takes over, so Soso is never mute.
 */
async function speakServer(
  text: string,
  token: number,
  { onStart, onEnd, onError }: SpeakOptions = {},
) {
  /** Give up on the server voice and use the one in the browser. */
  const fallBack = (reason: string) => {
    if (token !== speakToken) return;
    voiceState.server = false;
    voiceState.error = reason;
    voiceState.source = voiceState.browser ? 'browser' : 'none';
    voiceState.label = voiceState.browser ? "this computer's voice" : 'no voice available';
    scheduleVoiceRecheck();
    announceVoiceChange();
    speakBrowser(text, { onStart, onEnd, onError });
  };

  try {
    const blob = await speakAudio(text);
    if (token !== speakToken) return;

    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    currentAudio = audio;

    const played = await new Promise<boolean>((resolve) => {
      let done = false;
      const finish = (ok: boolean) => {
        if (done) return;
        done = true;
        currentAudio = null;
        URL.revokeObjectURL(url);
        resolve(ok);
      };

      audio.onplay = () => onStart?.();
      audio.onended = () => finish(true);
      audio.onerror = () => finish(false);

      audio.play().catch(() => finish(false));
    });

    if (!played) {
      // The audio could not be played — use the browser's voice instead of
      // going silent.
      fallBack('the generated voice could not be played');
      return;
    }

    onEnd?.();
  } catch (err) {
    if (token !== speakToken) return;
    fallBack(err instanceof Error ? err.message : 'speech failed');
  }
}

/**
 * If the server's voice failed, look again in a few minutes — it may have been
 * a quota blip rather than a broken key.
 */
let recheckTimer: number | null = null;

function scheduleVoiceRecheck() {
  if (recheckTimer !== null) return;
  recheckTimer = window.setTimeout(() => {
    recheckTimer = null;
    void refreshVoiceStatus();
  }, 5 * 60_000);
}

/**
 * Speak a reply out loud.
 *
 * Uses the voice the operator picked, and always has a way out: if the server
 * cannot talk, the browser's own voice takes over.
 * Returns a function that stops him mid-sentence.
 */
export function speak(text: string, options: SpeakOptions = {}): () => void {
  const { onStart, onEnd, onError } = options;

  if (!text || !text.trim()) {
    onEnd?.();
    return () => {};
  }

  // Stop whatever he was saying.
  currentStop?.();
  currentStop = null;

  const token = ++speakToken;
  speaking = true;

  const finish = () => {
    if (token === speakToken) speaking = false;
  };

  if (shouldUseServer()) {
    void speakServer(text, token, {
      onStart,
      onEnd: () => {
        finish();
        onEnd?.();
      },
      onError,
    });
    currentStop = () => {
      if (token === speakToken) speakToken += 1;
      speaking = false;
    };
    return currentStop;
  }

  currentStop = speakBrowser(text, {
    ...options,
    onStart,
    onEnd: () => {
      finish();
      onEnd?.();
    },
    onError,
  });
  return currentStop;
}

/**
 * Ask the server which voice it can offer and remember the answer.
 * Called once when the app starts.
 */
export async function refreshVoiceStatus(): Promise<VoiceState> {
  refreshBrowserVoices();

  try {
    const status = await api.voice();
    voiceState.serverQuota = status?.quota ?? null;
    // The server can talk, but it may have used up today's voices.
    voiceState.server = Boolean(status?.server) && !status?.quota?.exhausted;
    voiceState.aiGenerated = Boolean(status?.aiGenerated);
    voiceState.error = null;
  } catch {
    voiceState.server = false;
    voiceState.error = 'could not reach the server';
  }

  if (shouldUseServer()) {
    voiceState.source = 'server';
    voiceState.label = voiceState.serverQuota
      ? `Soso's own voice (${voiceState.serverQuota.remaining} left today)`
      : "Soso's own voice";
  } else if (voiceState.browser) {
    voiceState.source = 'browser';
    voiceState.label = "this computer's voice";
  } else {
    voiceState.source = 'none';
    voiceState.label = 'no voice available';
  }

  announceVoiceChange();
  return voiceStatus();
}

export function stopSpeaking() {
  speakToken += 1;
  speaking = false;
  currentStop?.();
  currentStop = null;
  stopWatchdog();
  if (currentAudio) {
    try {
      currentAudio.pause();
      currentAudio.currentTime = 0;
    } catch {
      /* nothing playing */
    }
    currentAudio = null;
  }
  if (speechOutputSupported()) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      /* nothing to cancel */
    }
  }
}

/* The voice list arrives after the page does — pick it up when it does. */
if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
  window.speechSynthesis.onvoiceschanged = () => {
    refreshBrowserVoices();
  };
  refreshBrowserVoices();
}

/* Expose the voice state so it can be inspected while tuning. */
if (typeof window !== 'undefined') {
  (window as unknown as { __sosoVoice?: VoiceState }).__sosoVoice = voiceState;
}
