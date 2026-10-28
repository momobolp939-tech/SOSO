import { useEffect, useState } from 'react';
import { AlertTriangle, CircleSlash, Loader2, RefreshCw, ScrollText, Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import type { ErrorEntry } from '@/types';

/**
 * The error log.
 *
 * Everything that went wrong is written down here and kept — so a problem
 * that flashed up and disappeared can still be found, read, and understood.
 */
export function LogsPanel() {
  const [errors, setErrors] = useState<ErrorEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<number | null>(null);

  const load = async () => {
    setBusy(true);
    try {
      const data = await api.errors();
      setErrors(data.errors ?? []);
    } catch {
      /* the server may be asleep */
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    void load();
    // Keep it fresh — a new error shows up without a refresh.
    const timer = window.setInterval(() => void load(), 10_000);
    return () => window.clearInterval(timer);
  }, []);

  const clear = async () => {
    try {
      await api.clearErrors();
      setErrors([]);
    } catch {
      /* leave it — the list will refresh anyway */
    }
  };

  return (
    <div className="h-full flex flex-col min-h-0">
      <header className="px-4 py-3 border-b hairline flex items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-[color:var(--text)] flex items-center gap-2">
            <ScrollText size={14} className="text-blush" />
            What went wrong
          </h3>
          <p className="text-[10px] text-[color:var(--text-faint)] mt-0.5">
            Every error is kept here, with what caused it and what to do about it.
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <button className="btn !py-1 !px-2.5 text-[11px]" onClick={() => void load()} title="Refresh">
            {busy ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}
          </button>
          <button
            className="btn !py-1 !px-2.5 text-[11px]"
            onClick={() => void clear()}
            title="Clear the whole log"
            disabled={!errors.length}
          >
            <Trash2 size={12} />
            Clear
          </button>
        </div>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-2">
        {!errors.length && !busy && (
          <p className="text-[11px] text-[color:var(--text-faint)] leading-relaxed">
            Nothing has gone wrong. If something does, it will be written here — with the
            details and a note on how to fix it — and stay until you clear it.
          </p>
        )}

        {errors.map((entry) => (
          <article
            key={entry.id}
            className="rounded-xl border border-blush/20 bg-blush/[0.04] overflow-hidden"
          >
            <button
              className="w-full text-left px-3 py-2.5 flex items-start gap-2.5 hover:bg-blush/[0.06] transition-colors"
              onClick={() => setOpen(open === entry.id ? null : entry.id)}
            >
              <AlertTriangle size={13} className="text-blush mt-0.5 shrink-0" />
              <span className="min-w-0 flex-1">
                <span className="block text-[12px] font-bold text-[color:var(--text)] break-words">
                  {entry.message}
                </span>
                <span className="block text-[10px] font-mono text-[color:var(--text-faint)] mt-0.5">
                  {entry.source} · {new Date(entry.ts).toLocaleString()}
                </span>
              </span>
            </button>

            {open === entry.id && (
              <div className="px-3 pb-3 space-y-2 border-t border-blush/15 pt-2">
                {entry.hint && (
                  <p className="text-[11.5px] leading-relaxed text-neon-400">
                    <span className="text-[color:var(--text-faint)] font-mono text-[10px] uppercase tracking-wider block mb-1">
                      what to do
                    </span>
                    {entry.hint}
                  </p>
                )}

                {entry.detail && (
                  <div>
                    <p className="text-[10px] font-mono uppercase tracking-wider text-[color:var(--text-faint)] mb-1">
                      details
                    </p>
                    <pre className="text-[10.5px] leading-relaxed text-[color:var(--text-dim)] bg-[rgba(3,20,29,0.7)] border border-[color:var(--panel-border)] rounded-lg p-2 overflow-x-auto whitespace-pre-wrap break-words">
                      {entry.detail}
                    </pre>
                  </div>
                )}
              </div>
            )}
          </article>
        ))}

        {busy && !errors.length && (
          <p className="text-[11px] text-[color:var(--text-faint)] flex items-center gap-2">
            <CircleSlash size={12} />
            Reading the log…
          </p>
        )}
      </div>
    </div>
  );
}
