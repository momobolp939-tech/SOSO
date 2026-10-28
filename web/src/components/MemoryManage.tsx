import { useCallback, useEffect, useMemo, useState } from 'react';
import { Archive, Brain, Eye, Globe, Loader2, MessageCircle, RotateCcw, Sparkles, Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import { useSosoStore } from '@/lib/store';

type Kind = 'facts' | 'observations' | 'ideas' | 'research' | 'chats';

const KINDS: { id: Kind; label: string; icon: typeof Brain; what: string }[] = [
  {
    id: 'facts',
    label: 'Facts',
    icon: Brain,
    what: 'Things he has learned about you and the world — what he believes to be true.',
  },
  {
    id: 'observations',
    label: 'Seen',
    icon: Eye,
    what: 'Everything he has looked at through the camera.',
  },
  {
    id: 'ideas',
    label: 'Ideas',
    icon: Sparkles,
    what: 'The income ideas he has filed for you.',
  },
  {
    id: 'research',
    label: 'Research',
    icon: Globe,
    what: 'What he has read and written down from the web.',
  },
  {
    id: 'chats',
    label: 'Talks',
    icon: MessageCircle,
    what: 'Your conversations with him, word for word.',
  },
];

interface Inventory {
  facts: { id: number; ts: number; subject: string; predicate: string; object: string }[];
  observations: { id: number; ts: number; kind: string; title: string; content: string }[];
  ideas: { id: number; ts: number; title: string; thesis: string; status: string }[];
  research: { id: number; ts: number; topic: string; summary: string }[];
  chats: { id: number; ts: number; role: string; content: string }[];
}

const EMPTY: Inventory = { facts: [], observations: [], ideas: [], research: [], chats: [] };

function describe(kind: Kind, item: Record<string, unknown>): string {
  if (kind === 'facts') return `${item.subject} ${item.predicate} ${item.object}`;
  if (kind === 'observations') return String(item.title ?? '');
  if (kind === 'ideas') return String(item.title ?? '');
  if (kind === 'research') return String(item.topic ?? '');
  return String(item.content ?? '').slice(0, 200);
}

export function MemoryManage() {
  const [kind, setKind] = useState<Kind>('facts');
  const [items, setItems] = useState<Inventory>(EMPTY);
  const [archivedItems, setArchivedItems] = useState<Inventory>(EMPTY);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const refreshMemory = useSosoStore((s) => s.refreshMemory);
  const pushNotification = useSosoStore((s) => s.pushNotification);

  const load = useCallback(async () => {
    setBusy(true);
    try {
      const data = await api.memoryInventory();
      setItems({ ...EMPTY, ...(data as unknown as Inventory) });
    } catch (e) {
      console.error('[MemoryManage] load failed:', e);
    } finally {
      setBusy(false);
    }
  }, []);

  const loadArchived = useCallback(async () => {
    setBusy(true);
    try {
      const data = await api.archived();
      setArchivedItems({ ...EMPTY, ...(data as unknown as Inventory) });
    } catch (e) {
      console.error('[MemoryManage] loadArchived failed:', e);
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (showArchived) void loadArchived();
  }, [showArchived, loadArchived]);

  const list = (showArchived ? archivedItems[kind] : items[kind] ?? []) as unknown as Record<string, unknown>[];
  const info = KINDS.find((k) => k.id === kind)!;

  const counts = useMemo(
    () =>
      KINDS.reduce(
        (acc, k) => {
          acc[k.id] = (items[k.id] ?? []).length;
          return acc;
        },
        {} as Record<Kind, number>,
      ),
    [items],
  );

  const archivedCounts = useMemo(
    () =>
      KINDS.reduce(
        (acc, k) => {
          acc[k.id] = (archivedItems[k.id] ?? []).length;
          return acc;
        },
        {} as Record<Kind, number>,
      ),
    [archivedItems],
  );

  const toggle = (id: number) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const removeSelected = async () => {
    if (!selected.size) return;
    setBusy(true);
    try {
      const ids = [...selected];
      const result = await api.deleteMemories(kind, ids);
      setSelected(new Set());
      await load();
      await refreshMemory();
      pushNotification({
        kind: 'system',
        title: 'Removed from his memory',
        body: `${result.removed} ${info.label.toLowerCase()} deleted. He will not know about them any more.`,
      });
    } catch (err) {
      pushNotification({
        kind: 'error',
        title: 'Could not remove those',
        body: err instanceof Error ? err.message : 'Unknown error',
      });
    } finally {
      setBusy(false);
    }
  };

  const restoreSelected = async () => {
    if (!selected.size) return;
    setBusy(true);
    try {
      const ids = [...selected];
      for (const id of ids) {
        await api.archive(kind, id, false);
      }
      setSelected(new Set());
      await load();
      await loadArchived();
      await refreshMemory();
      pushNotification({
        kind: 'system',
        title: 'Restored to his memory',
        body: `${ids.length} ${info.label.toLowerCase()} restored. He will know about them again.`,
      });
    } catch (err) {
      pushNotification({
        kind: 'error',
        title: 'Could not restore those',
        body: err instanceof Error ? err.message : 'Unknown error',
      });
    } finally {
      setBusy(false);
    }
  };

  const clearAll = async () => {
    setBusy(true);
    try {
      await api.clearMemories(null);
      setSelected(new Set());
      setConfirming(false);
      await load();
      await refreshMemory();
      pushNotification({
        kind: 'system',
        title: 'His memory is empty',
        body: 'He has forgotten everything. He will start again from nothing.',
      });
    } catch (err) {
      pushNotification({
        kind: 'error',
        title: 'Could not clear his memory',
        body: err instanceof Error ? err.message : 'Unknown error',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-[color:var(--panel-border)] bg-[rgba(6,33,46,0.45)] px-3 py-2.5">
        <p className="text-[11.5px] leading-relaxed text-[color:var(--text-dim)]">
          This is everything Soso is keeping. Tick what you want him to forget and press
          <span className="text-neon-400"> Remove selected</span> — that deletes it for good.
          <span className="text-[color:var(--text-faint)]">
            {' '}
            (Hiding something is the gentler option: it stays on disk, out of his working
            memory, and can be brought back.)
          </span>
        </p>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {KINDS.map((k) => (
          <button
            key={k.id}
            className={`btn !px-2.5 !py-1.5 text-[11px] ${kind === k.id ? 'btn-active' : ''}`}
            onClick={() => {
              setKind(k.id);
              setSelected(new Set());
            }}
          >
            <k.icon size={12} />
            {k.label}
            <span className="font-mono opacity-60">
              {showArchived ? archivedCounts[k.id] ?? 0 : counts[k.id] ?? 0}
            </span>
          </button>
        ))}
      </div>

      <p className="text-[10.5px] text-[color:var(--text-faint)] leading-snug">{info.what}</p>

      <div className="flex items-center gap-2 flex-wrap">
        <button
          className={`btn !py-1.5 text-[11px] ${showArchived ? 'btn-active' : ''}`}
          onClick={() => {
            setShowArchived(!showArchived);
            setSelected(new Set());
          }}
        >
          <Archive size={12} />
          {showArchived ? 'Show active' : 'Show archived'}
          {showArchived && archivedCounts[kind] > 0 && (
            <span className="ml-1 font-mono text-blush">({archivedCounts[kind]})</span>
          )}
        </button>

        {showArchived ? (
          <>
            <button
              className="btn btn-green !py-1.5 text-[11px]"
              onClick={() => void restoreSelected()}
              disabled={!selected.size || busy}
            >
              {busy ? <Loader2 size={12} className="animate-spin" /> : <RotateCcw size={12} />}
              Restore selected{selected.size ? ` (${selected.size})` : ''}
            </button>
          </>
        ) : (
          <>
            <button
              className="btn btn-pink !py-1.5 text-[11px]"
              onClick={() => void removeSelected()}
              disabled={!selected.size || busy}
            >
              {busy ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
              Remove selected{selected.size ? ` (${selected.size})` : ''}
            </button>

            <button
              className="btn !py-1.5 text-[11px]"
              onClick={() => {
                if (confirming) void clearAll();
                else setConfirming(true);
              }}
              disabled={busy}
              title="Delete everything he knows"
            >
              <Trash2 size={12} />
              {confirming ? 'Tap again to erase everything' : 'Clear everything'}
            </button>

            {confirming && (
              <button className="btn !py-1.5 text-[11px]" onClick={() => setConfirming(false)}>
                Cancel
              </button>
            )}
          </>
        )}
      </div>

      <div className="space-y-1 max-h-[42vh] overflow-y-auto pr-1">
        {list.length === 0 && (
          <p className="text-[11px] text-[color:var(--text-faint)] py-4 text-center">
            {busy
              ? 'Reading his memory…'
              : showArchived
              ? `No archived ${info.label.toLowerCase()}.`
              : `He has no ${info.label.toLowerCase()} to show.`}
          </p>
        )}

        {list.map((item) => {
          const id = Number(item.id);
          const text = describe(kind, item);
          return (
            <label
              key={id}
              className="flex items-start gap-2.5 rounded-lg border border-[color:var(--panel-border)] bg-[rgba(6,33,46,0.35)] px-2.5 py-2 cursor-pointer hover:border-neon-500/30 transition-colors"
            >
              <input
                type="checkbox"
                id={`memory-item-${id}`}
                name={`memory-item-${id}`}
                className="mt-0.5 accent-[color:var(--neon)]"
                checked={selected.has(id)}
                onChange={() => toggle(id)}
              />
              <span className="min-w-0 flex-1">
                <span className="block text-[11.5px] leading-snug text-[color:var(--text)] break-words">
                  {text}
                </span>
                <span className="block text-[9.5px] font-mono text-[color:var(--text-faint)] mt-0.5">
                  {new Date(Number(item.ts)).toLocaleString()}
                  {showArchived && ' <span className="text-blush">(archived)</span>'}
                </span>
              </span>
            </label>
          );
        })}
      </div>
    </div>
  );
}
