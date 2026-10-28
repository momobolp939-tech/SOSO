import { useEffect, useState } from 'react';
import { BookOpen, Lightbulb, Loader2, MessageCircleQuestion, Search, TriangleAlert } from 'lucide-react';
import { api } from '@/lib/api';
import { useSosoStore } from '@/lib/store';
import type { Reflection } from '@/types';

/**
 * Reflection.
 *
 * A place where Soso stops and thinks about everything he holds — what he has
 * seen, what he has been told, what he has filed — and reports back on what
 * he actually understands, and where he is still guessing.
 */
export function ReflectPanel() {
  const [reflections, setReflections] = useState<Reflection[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pushNotification = useSosoStore((s) => s.pushNotification);

  useEffect(() => {
    let alive = true;
    void api
      .reflections()
      .then((data) => {
        if (alive) setReflections(data.reflections ?? []);
      })
      .catch(() => {
        /* the server may be asleep */
      });
    return () => {
      alive = false;
    };
  }, []);

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await api.reflect();
      setReflections((prev) => [result, ...prev]);
      pushNotification({
        kind: 'reflection',
        title: 'Soso has written a reflection',
        body: result.headline,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Something went wrong';
      setError(message);
      pushNotification({
        kind: 'error',
        title: 'He could not reflect',
        body: message,
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="h-full flex flex-col min-h-0">
      <header className="px-4 py-3 border-b hairline flex items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-[color:var(--text)] flex items-center gap-2">
            <BookOpen size={14} className="text-neon-400" />
            What I have learned
          </h3>
          <p className="text-[10px] text-[color:var(--text-faint)] mt-0.5">
            He thinks it over, then tells you what he understands — and what he does not.
          </p>
        </div>
        <button className="btn btn-primary" onClick={() => void run()} disabled={busy}>
          {busy ? <Loader2 size={13} className="animate-spin" /> : <BookOpen size={13} />}
          {busy ? 'Thinking' : 'Reflect'}
        </button>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-4">
        {error && (
          <p className="text-[11px] text-blush/90 bg-blush/10 border border-blush/25 rounded-lg px-2.5 py-1.5">
            {error}
          </p>
        )}

        {!reflections.length && !busy && (
          <p className="text-[11px] text-[color:var(--text-faint)] leading-relaxed">
            He has not written one yet. Press <span className="text-neon-400">Reflect</span> and he
            will go through everything he holds — the things he has seen, the things you have told
            him, the ideas he has filed — and try to work out what it all means.
          </p>
        )}

        {reflections.map((entry) => (
          <article
            key={entry.id}
            className="rounded-xl border border-[color:var(--panel-border)] bg-[rgba(6,33,46,0.45)] p-3.5 space-y-3"
          >
            <div>
              <h4 className="text-[13px] font-bold text-neon-400 leading-snug">{entry.headline}</h4>
              <p className="text-[9px] font-mono text-[color:var(--text-faint)] mt-1">
                {new Date(entry.ts).toLocaleString()}
                {entry.provider ? ` · ${entry.provider}` : ''}
              </p>
            </div>

            {entry.report && (
              <div className="text-[12px] leading-relaxed text-[color:var(--text-dim)] whitespace-pre-wrap">
                {entry.report}
              </div>
            )}

            {entry.learned.length > 0 && (
              <Section icon={<Lightbulb size={11} />} title="What I have learned" items={entry.learned} />
            )}

            {entry.patterns.length > 0 && (
              <Section icon={<Search size={11} />} title="The shape of it" items={entry.patterns} />
            )}

            {entry.gaps.length > 0 && (
              <Section
                icon={<TriangleAlert size={11} />}
                title="What I still do not understand"
                items={entry.gaps}
                tone="warn"
              />
            )}

            {entry.questions.length > 0 && (
              <Section
                icon={<MessageCircleQuestion size={11} />}
                title="What only you can answer"
                items={entry.questions}
              />
            )}
          </article>
        ))}
      </div>
    </div>
  );
}

function Section({
  icon,
  title,
  items,
  tone = 'normal',
}: {
  icon: React.ReactNode;
  title: string;
  items: string[];
  tone?: 'normal' | 'warn';
}) {
  return (
    <div>
      <p
        className={`text-[10px] font-mono uppercase tracking-wider mb-1 flex items-center gap-1.5 ${
          tone === 'warn' ? 'text-amber-400/90' : 'text-neon-400/90'
        }`}
      >
        {icon}
        {title}
      </p>
      <ul className="space-y-1">
        {items.map((item, i) => (
          <li
            key={i}
            className="text-[11.5px] leading-snug text-[color:var(--text-dim)] pl-3 relative before:content-['•'] before:absolute before:left-0 before:text-neon-500/60"
          >
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}
