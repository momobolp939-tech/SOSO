import { useEffect, useState } from 'react';
import { Globe, Loader2, Search, Users } from 'lucide-react';
import { api } from '@/lib/api';
import type { SocialItem } from '@/lib/api';

interface Source {
  id: string;
  name: string;
  color: string;
  note: string;
  open: boolean;
  needs: string | null;
}

interface SourceResult {
  id: string;
  name: string;
  ok: boolean;
  closed: boolean;
  note: string;
  items: SocialItem[];
}

/**
 * The social places.
 *
 * Soso looks through the ones that are open to everyone, and says plainly
 * which ones are closed and what it would take to open them.
 */
export function SocialExplorer() {
  const [sources, setSources] = useState<Source[]>([]);
  const [topic, setTopic] = useState('');
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<SourceResult[] | null>(null);
  const [items, setItems] = useState<SocialItem[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void api
      .socialSources()
      .then((data) => setSources(data.sources ?? []))
      .catch(() => setError('Could not reach the server.'));
  }, []);

  const search = async () => {
    if (!topic.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api.socialSearch(topic.trim());
      setResults(result.sources ?? []);
      setItems(result.items ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
      setResults(null);
      setItems([]);
    } finally {
      setBusy(false);
    }
  };

  const open = sources.filter((s) => s.open).length;

  return (
    <div className="rounded-xl border border-[color:var(--panel-border)] bg-[rgba(6,33,46,0.45)] p-3 space-y-2.5">
      <div className="flex items-center gap-2">
        <Users size={13} className="text-neon-400 shrink-0" />
        <span className="text-[11.5px] font-bold text-[color:var(--text)]">
          Look through social media
        </span>
        <span className="text-[10px] font-mono text-[color:var(--text-faint)] ml-auto">
          {open}/{sources.length} open
        </span>
      </div>

      <p className="text-[10.5px] leading-snug text-[color:var(--text-faint)]">
        He can look through {sources.map((s) => s.name).join(', ') || 'the places below'}. What
        people are saying can be fed into his research, and into the ideas he files for you.
      </p>

      <div className="flex flex-wrap gap-1">
        {sources.map((source) => (
          <span
            key={source.id}
            title={source.note}
            className={`text-[9.5px] px-1.5 py-0.5 rounded border font-mono ${
              source.open
                ? 'border-neon-500/30 text-neon-400/90'
                : 'border-[color:var(--panel-border)] text-[color:var(--text-faint)] opacity-60'
            }`}
          >
            {source.name}
            {!source.open && ' · locked'}
          </span>
        ))}
      </div>

      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search
            size={13}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-[color:var(--text-faint)]"
          />
          <input
            id="social-search"
            name="social-search"
            className="input !pl-8 !py-2"
            placeholder="What should he look for?"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void search();
            }}
          />
        </div>
        <button className="btn btn-primary !px-3" onClick={() => void search()} disabled={busy}>
          {busy ? <Loader2 size={13} className="animate-spin" /> : <Globe size={13} />}
        </button>
      </div>

      {error && (
        <p className="text-[10.5px] text-blush/90 bg-blush/10 border border-blush/25 rounded-lg px-2 py-1.5">
          {error}
        </p>
      )}

      {results && (
        <div className="space-y-1.5 pt-1 border-t hairline">
          {results.map((source) => (
            <div key={source.id} className="flex items-center gap-2">
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  source.ok ? 'bg-neon-400' : source.closed ? 'bg-[color:var(--text-faint)]' : 'bg-blush'
                }`}
              />
              <span className="text-[10.5px] text-[color:var(--text-dim)]">{source.name}</span>
              <span className="text-[10px] text-[color:var(--text-faint)] truncate">{source.note}</span>
            </div>
          ))}
        </div>
      )}

      {items.length > 0 && (
        <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
          {items.map((item, i) => (
            <a
              key={`${item.url}-${i}`}
              href={item.url}
              target="_blank"
              rel="noreferrer"
              className="block rounded-lg border border-[color:var(--panel-border)] bg-[rgba(3,20,29,0.5)] px-2.5 py-2 hover:border-neon-500/30 transition-colors"
            >
              <p className="text-[11.5px] leading-snug text-[color:var(--text)] break-words">
                {item.title}
              </p>
              <p className="text-[10px] font-mono text-[color:var(--text-faint)] mt-0.5">
                {item.source} · {item.author}
                {item.score ? ` · ${item.score}` : ''}
              </p>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
