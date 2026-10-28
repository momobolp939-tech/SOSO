import { useState } from 'react';
import { Lightbulb, Loader2, Sparkles, Star, Trash2, TrendingUp } from 'lucide-react';
import { useSosoStore } from '@/lib/store';
import { api } from '@/lib/api';

const STATUSES: { id: string; label: string }[] = [
  { id: 'new', label: 'New' },
  { id: 'building', label: 'Building' },
  { id: 'kept', label: 'Kept' },
  { id: 'dropped', label: 'Dropped' },
];

function Potential({ value }: { value: number }) {
  return (
    <span className="flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map((index) => (
        <Star
          key={index}
          size={10}
          strokeWidth={1.8}
          className={index <= value ? 'text-neon-400 fill-neon-400/40' : 'text-[color:var(--text-faint)]'}
        />
      ))}
    </span>
  );
}

export function IdeasPanel() {
  const ideas = useSosoStore((s) => s.ideas);
  const updateIdeaStatus = useSosoStore((s) => s.updateIdeaStatus);
  const refreshMemory = useSosoStore((s) => s.refreshMemory);

  const [topic, setTopic] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const generate = async () => {
    const subject = topic.trim();
    if (!subject || busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.generateIdeas(subject);
      await refreshMemory();
      setTopic('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not generate ideas');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="px-4 pt-3 pb-2 space-y-2 border-b hairline">
        <div className="flex gap-2">
          <input
            id="ideas-topic"
            name="ideas-topic"
            className="input !py-2"
            placeholder="Topic to monetise…"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') generate();
            }}
          />
          <button className="btn btn-primary" onClick={generate} disabled={busy || !topic.trim()}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
          </button>
        </div>
        {error && <p className="text-[11px] text-blush/90">{error}</p>}
      </div>

      <div className="scroll-area flex-1 min-h-0 px-4 py-3 space-y-3">
        {ideas.length === 0 ? (
          <div className="text-center py-12 px-4">
            <Lightbulb size={26} className="mx-auto text-[color:var(--text-faint)] mb-2" strokeWidth={1.5} />
            <p className="text-[12px] text-[color:var(--text-dim)]">
              No ideas yet. Soso files them as soon as he has looked at something worth studying.
            </p>
          </div>
        ) : (
          ideas.map((idea) => (
            <article
              key={idea.id}
              className="rounded-2xl border hairline bg-[rgba(6,33,46,0.66)] p-3.5 space-y-2.5"
            >
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-[13px] font-bold text-[color:var(--text)] leading-snug">
                  {idea.title}
                </h3>
                <Potential value={idea.potential} />
              </div>

              <p className="text-[12px] leading-relaxed text-[color:var(--text-dim)]">{idea.thesis}</p>

              {idea.monetise.length > 0 && (
                <div>
                  <p className="label mb-1 flex items-center gap-1">
                    <TrendingUp size={10} /> money
                  </p>
                  <ul className="space-y-0.5">
                    {idea.monetise.map((line) => (
                      <li key={line} className="text-[11px] text-neon-400/90 flex gap-1.5">
                        <span>›</span>
                        {line}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {idea.steps.length > 0 && (
                <div>
                  <p className="label mb-1">first steps</p>
                  <ol className="space-y-0.5 list-decimal list-inside">
                    {idea.steps.map((step) => (
                      <li key={step} className="text-[11px] text-[color:var(--text-dim)]">
                        {step}
                      </li>
                    ))}
                  </ol>
                </div>
              )}

              <div className="flex items-center justify-between gap-2 pt-1">
                <div className="flex gap-1">
                  {idea.tags.slice(0, 3).map((tag) => (
                    <span key={tag} className="chip chip-muted">
                      {tag}
                    </span>
                  ))}
                  <span className="chip chip-muted">{idea.effort} effort</span>
                </div>
                <div className="flex gap-1">
                  {STATUSES.map((status) => (
                    <button
                      key={status.id}
                      className={`chip ${idea.status === status.id ? 'chip-pink' : 'chip-muted'} hover:text-neon-400`}
                      onClick={() => updateIdeaStatus(idea.id, status.id)}
                    >
                      {status.label}
                    </button>
                  ))}
                </div>
              </div>
            </article>
          ))
        )}
      </div>
    </div>
  );
}
