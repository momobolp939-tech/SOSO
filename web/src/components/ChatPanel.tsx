import { useEffect, useRef, useState } from 'react';
import { Send, Volume2, VolumeX } from 'lucide-react';
import { useSosoStore } from '@/lib/store';
import { speak, speechInputSupported, stopSpeaking } from '@/lib/speech';

/**
 * The Talk tab: text only.
 *
 * Talking out loud lives in the Voice tab, which is completely hands-free.
 * Here you write, he answers — in text, and out loud if you leave the sound
 * on.
 */
export function ChatPanel() {
  const messages = useSosoStore((s) => s.messages);
  const busy = useSosoStore((s) => s.busy);
  const thinking = useSosoStore((s) => s.thinking);
  const speakReplies = useSosoStore((s) => s.speakReplies);
  const setSpeakReplies = useSosoStore((s) => s.setSpeakReplies);
  const sendMessage = useSosoStore((s) => s.sendMessage);

  const [draft, setDraft] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  useEffect(
    () => () => {
      stopSpeaking();
    },
    [],
  );

  const submit = (text: string, mode: 'text' | 'voice' = 'text') => {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    setDraft('');
    sendMessage(trimmed, mode);
  };

  return (
    <div className="flex flex-col h-full w-full">
      <div ref={scrollRef} className="scroll-area flex-1 min-h-0 overflow-y-auto px-4 py-4 space-y-3">
        {messages.length === 0 && (
          <div className="text-center pt-10 px-4">
            <p className="text-sm text-[color:var(--text-dim)] leading-relaxed">
              Show Soso something with the camera, or just talk to him.
            </p>
            <p className="text-[11px] text-[color:var(--text-faint)] mt-2 font-mono">
              he keeps every record in his own memory bank
            </p>
          </div>
        )}

        {messages.map((message) => (
          <div
            key={message.id}
            className={`rise flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}
          >
            <div
              className={`max-w-[85%] px-3.5 py-2.5 rounded-2xl text-[13px] leading-relaxed ${
                message.role === 'user'
                  ? 'bg-neon-500/15 border border-neon-500/30 text-neon-400 rounded-br-md'
                  : 'bg-[rgba(6,33,46,0.85)] border hairline text-[color:var(--text)] rounded-bl-md'
              }`}
            >
              {message.pending ? (
                message.content ? (
                  <span>
                    {message.content}
                    <span className="animate-blink text-neon-400">▍</span>
                  </span>
                ) : (
                  <span className="flex items-center gap-2 text-[color:var(--text-faint)]">
                    <span className="pulse-dot animate-pulse" />
                    thinking
                  </span>
                )
              ) : (
                message.content
              )}
            </div>
          </div>
        ))}
      </div>

      <div className="px-3 pb-3 pt-1 border-t hairline">
        <div className="flex items-end gap-2">
          <textarea
            id="chat-input"
            name="chat-input"
            className="input resize-none max-h-28 min-h-[42px] py-2.5"
            rows={1}
            placeholder={thinking ? 'Soso is thinking…' : 'Tell Soso something…'}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                submit(draft);
              }
            }}
          />

          <button
            className="btn"
            onClick={() => setSpeakReplies(!speakReplies)}
            title={speakReplies ? 'Mute Soso' : 'Let Soso speak'}
          >
            {speakReplies ? <Volume2 size={15} /> : <VolumeX size={15} />}
          </button>

          <button className="btn btn-primary !px-3.5" onClick={() => submit(draft)} disabled={busy || !draft.trim()}>
            <Send size={15} />
          </button>
        </div>
        <div className="flex items-center justify-between mt-2 px-1">
          <span className="text-[10px] font-mono text-[color:var(--text-faint)]">
            typing only — to talk out loud, open the Voice tab
          </span>
          <button
            className="text-[10px] font-mono text-[color:var(--text-faint)] hover:text-neon-400 transition-colors"
            onClick={() => {
              const last = [...messages].reverse().find((m) => m.role === 'assistant');
              if (last) speak(last.content);
            }}
          >
            replay last reply
          </button>
        </div>
      </div>
    </div>
  );
}
