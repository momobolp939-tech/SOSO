import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Mic,
  MicOff,
  PhoneOff,
  Radio,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useSosoStore } from '@/lib/store';
import { endCall, startCall, isCallActive } from '@/lib/voiceCall';
import {
  setVoiceChoice,
  speechInputSupported,
  speechOutputSupported,
  type VoiceChoice,
  type VoiceState,
} from '@/lib/speech';

const STATE_COPY: Record<string, { label: string; hint: string }> = {
  idle: { label: 'idle', hint: 'Switch voice mode on and he will start listening.' },
  connecting: { label: 'connecting', hint: 'Getting his voice ready…' },
  listening: { label: 'listening', hint: 'He is listening. Go ahead.' },
  thinking: { label: 'thinking', hint: 'He is working it out…' },
  speaking: { label: 'speaking', hint: 'He is talking — wait for him to finish.' },
};

/** What his voice is, in plain words. */
function voiceCopy(voice: VoiceState | undefined) {
  if (!voice) return { label: 'checking his voice…', hint: '', broken: false };
  if (voice.source === 'server') {
    return {
      label: voice.label,
      hint: "Soso's own generated voice — the same on every machine.",
      broken: false,
    };
  }
  if (voice.browser) {
    return {
      label: "this computer's voice",
      hint: 'The voice installed in this browser. Free and unlimited.',
      broken: false,
    };
  }
  return {
    label: 'no voice available',
    hint: voice.error
      ? `He cannot talk: ${voice.error}`
      : 'No speech key in server/.env and no voice installed in your browser.',
    broken: true,
  };
}

const CHOICES: { id: VoiceChoice; label: string; title: string }[] = [
  {
    id: 'auto',
    label: 'auto',
    title: 'Use the computer voice, and the server voice only if there is none',
  },
  {
    id: 'server',
    label: 'own voice',
    title: "Always use Soso's own generated voice",
  },
  {
    id: 'browser',
    label: 'computer',
    title: 'Always use the voice installed in this browser',
  },
];

/**
 * The Voice tab: a conversation, hands-free.
 *
 * There is nothing to press. Switch voice mode on and he opens his mouth and
 * starts listening; when you stop talking he waits a moment and then answers
 * out loud, and goes back to listening.
 */
export function VoicePanel({ voice }: { voice?: VoiceState }) {
  const voiceMode = useSosoStore((s) => s.voiceMode);
  const setVoiceMode = useSosoStore((s) => s.setVoiceMode);
  const callState = useSosoStore((s) => s.callState);
  const messages = useSosoStore((s) => s.messages);
  const lastHeard = useSosoStore((s) => s.lastHeard);
  const profile = useSosoStore((s) => s.profile);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [showVoicePicker, setShowVoicePicker] = useState(false);

  const inputReady = speechInputSupported();
  const outputReady = speechOutputSupported();
  const voiceInfo = voiceCopy(voice ?? {
    source: 'none',
    server: false,
    browser: false,
    browserVoices: 0,
    label: 'no voice available',
    error: null,
    aiGenerated: false,
    serverQuota: null,
    choice: 'auto',
  });
  const voiceChoice: VoiceChoice = voice?.choice ?? 'auto';

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  /* He starts the conversation by himself — there is nothing to press. */
  useEffect(() => {
    if (!voiceMode) {
      endCall();
      return;
    }
    if (!inputReady || !outputReady) return;
    if (!isCallActive()) startCall();
  }, [voiceMode, inputReady, outputReady]);

  /* Leaving the tab closes the microphone. */
  useEffect(() => () => endCall(), []);

  const copy = STATE_COPY[callState] ?? STATE_COPY.idle;
  const active = isCallActive();

  /**
   * Phones do not let a page open the microphone without a tap, so if he
   * could not start by himself, ask for one. The tap also unlocks his voice.
   */
  const needsATap = voiceMode && inputReady && outputReady && !active;

  return (
    <div className="flex flex-col h-full w-full">
      <div className="px-4 py-3 border-b hairline space-y-3">
        {/* master voice switch */}
        <button
          className={`w-full flex items-center justify-between gap-3 px-3.5 py-3 rounded-xl border transition-all ${
            voiceMode
              ? 'bg-[color:var(--accent)]/10 border-[color:var(--accent)]/35'
              : 'bg-[rgba(var(--bg-0-rgb),0.6)] border-[color:var(--panel-border)]'
          }`}
          onClick={() => {
            const next = !voiceMode;
            setVoiceMode(next);
            if (!next) endCall();
          }}
        >
          <span className="flex items-center gap-2.5">
            {voiceMode ? (
              <Volume2 size={16} className="text-[color:var(--accent)]" />
            ) : (
              <VolumeX size={16} className="text-[color:var(--text-faint)]" />
            )}
            <span className="text-left">
              <span className="block text-[12px] font-bold text-[color:var(--text)]">
                Voice mode
              </span>
              <span className="block text-[10px] text-[color:var(--text-faint)]">
                {voiceMode
                  ? 'On — he is listening right now'
                  : 'Off — he is not listening'}
              </span>
            </span>
          </span>
          <span
            className={`w-9 h-5 rounded-full p-0.5 flex transition-all ${
              voiceMode ? 'bg-[color:var(--accent)]/50 justify-end' : 'bg-[rgba(var(--text-dim-rgb),0.25)] justify-start'
            }`}
          >
            <span className="w-4 h-4 rounded-full bg-white shadow" />
          </span>
        </button>

        {/* live state */}
        <div className="flex items-center gap-2">
          <span
            className={`w-2 h-2 rounded-full ${
              callState === 'listening'
                ? 'bg-blush animate-pulse'
                : callState === 'speaking'
                  ? 'bg-[color:var(--accent)] animate-pulse'
                  : callState === 'thinking'
                    ? 'bg-amber-400 animate-pulse'
                    : 'bg-[color:var(--text-faint)]'
            }`}
          />
          <span className="text-[11px] font-mono uppercase tracking-wider" style={{ color: 'var(--accent)' }}>
            {copy.label}
          </span>
          <span className="text-[10px] text-[color:var(--text-faint)] truncate">{copy.hint}</span>
        </div>

        {!inputReady && (
          <p className="text-[11px] text-blush/90 bg-blush/10 border border-blush/25 rounded-lg px-2.5 py-1.5">
            This browser cannot listen. Voice mode needs Chrome or Edge.
          </p>
        )}
        {inputReady && !outputReady && (
          <p className="text-[11px] text-blush/90 bg-blush/10 border border-blush/25 rounded-lg px-2.5 py-1.5">
            This browser cannot speak aloud, so he can only listen.
          </p>
        )}

        {/* which voice he is talking with — collapsed so it takes no room */}
        <div
          className={`rounded-lg border ${
            voiceInfo.broken
              ? 'text-blush/90 bg-blush/10 border-blush/25'
              : 'text-[color:var(--text-dim)] bg-[rgba(var(--bg-0-rgb),0.6)] border-[color:var(--panel-border)]'
          }`}
        >
          <button
            className="w-full flex items-center gap-2 px-2.5 py-1.5 text-left"
            onClick={() => setShowVoicePicker((v) => !v)}
            title="Choose which voice he talks with"
          >
            {showVoicePicker ? (
              <ChevronDown size={12} className="shrink-0" />
            ) : (
              <ChevronRight size={12} className="shrink-0" />
            )}
            <Volume2 size={12} className="shrink-0" style={{ color: 'var(--accent)' }} />
            <span className="min-w-0 flex-1">
              <span className="block text-[11px] font-bold text-[color:var(--text)] truncate">
                voice: {voiceInfo.label}
              </span>
            </span>
            <span className="text-[10px] text-[color:var(--text-faint)] shrink-0">
              {CHOICES.find((c) => c.id === voiceChoice)?.label}
            </span>
          </button>

          {showVoicePicker && (
            <div className="px-2.5 pb-2 space-y-1.5">
              <p className="text-[10px] leading-snug text-[color:var(--text-faint)]">
                {voiceInfo.hint}
                {voice?.aiGenerated ? ' This is an AI-generated voice.' : ''}
              </p>
              <div className="flex items-center gap-1.5">
                {CHOICES.map((choice) => (
                  <button
                    key={choice.id}
                    onClick={() => setVoiceChoice(choice.id)}
                    className={`text-[10px] px-2 py-1 rounded border transition-colors ${
                      voiceChoice === choice.id
                        ? 'border-[color:var(--accent)]/50 bg-[color:var(--accent)]/15 text-[color:var(--accent)]'
                        : 'border-[color:var(--panel-border)] text-[color:var(--text-faint)] hover:text-[color:var(--accent)]'
                    }`}
                    title={choice.title}
                  >
                    {choice.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      <div ref={scrollRef} className="scroll-area flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-2">
        {needsATap && (
          <button
            onClick={() => startCall()}
            className="w-full rounded-xl border border-[color:var(--accent)]/35 bg-[color:var(--accent)]/10 py-8 px-4 flex flex-col items-center gap-2 active:scale-[0.98] transition-transform"
          >
            <span className="w-14 h-14 rounded-full bg-[color:var(--accent)]/20 border border-[color:var(--accent)]/40 flex items-center justify-center">
              <Mic size={22} className="text-[color:var(--accent)]" />
            </span>
            <span className="text-[13px] font-bold" style={{ color: 'var(--accent)' }}>Tap to talk to Soso</span>
            <span className="text-[10.5px] text-[color:var(--text-faint)] text-center leading-snug">
              Your phone needs one tap before it will open the microphone.
            </span>
          </button>
        )}

        {!needsATap && messages.length === 0 ? (
          <div className="text-center py-10 px-4">
            <Radio size={26} className="mx-auto text-[color:var(--text-faint)] mb-2" strokeWidth={1.5} />
            <p className="text-[12px] text-[color:var(--text-dim)]">
              Nothing said yet. Switch voice mode on and he will open the conversation
              {profile ? `, ${profile.title}` : ''}.
            </p>
          </div>
        ) : (
          !needsATap &&
          messages.slice(-30).map((message) => (
            <div
              key={message.id}
              className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[88%] px-3 py-2 rounded-2xl text-[12px] leading-relaxed ${
                  message.role === 'user'
                    ? 'bg-[color:var(--accent)]/15 border border-[color:var(--accent)]/30 text-[color:var(--accent)] rounded-br-md'
                    : 'bg-[rgba(var(--bg-0-rgb),0.85)] border hairline text-[color:var(--text)] rounded-bl-md'
                }`}
              >
                {message.content}
              </div>
            </div>
          ))
        )}
      </div>

      {lastHeard && (
        <div className="px-4 py-2 border-t hairline flex items-center gap-2">
          <Mic size={12} className="text-blush" />
          <span className="text-[10px] font-mono text-[color:var(--text-faint)] truncate">
            last heard: {lastHeard}
          </span>
        </div>
      )}

      <div className="px-4 py-3 border-t hairline flex items-center justify-between">
        <span className="text-[10px] font-mono text-[color:var(--text-faint)]">
          mic {inputReady ? 'ready' : 'unavailable'} · {active ? 'listening' : 'off'}
        </span>
        {active && (
          <button className="btn btn-pink !py-1 !px-2.5 text-[11px]" onClick={() => endCall()}>
            <PhoneOff size={12} />
            Stop
          </button>
        )}
        {!active && voiceMode && inputReady && outputReady && (
          <button className="btn !py-1 !px-2.5 text-[11px]" onClick={() => startCall()}>
            <Mic size={12} style={{ color: 'var(--accent)' }} />
            Start listening
          </button>
        )}
        {!active && (!voiceMode || !inputReady || !outputReady) && (
          <span className="text-[10px] font-mono text-[color:var(--text-faint)] flex items-center gap-1">
            <MicOff size={11} />
            off
          </span>
        )}
      </div>
    </div>
  );
}
