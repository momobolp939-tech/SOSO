import { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  Brain,
  Edit3,
  Eye,
  Globe,
  Layers,
  RotateCcw,
  Save,
  Search,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { useSosoStore } from '@/lib/store';
import { api } from '@/lib/api';
import { MemoryManage } from '@/components/MemoryManage';
import { SocialExplorer } from '@/components/SocialExplorer';
import type { Fact, MemoryOverview, Profile } from '@/types';

type Tab = 'overview' | 'facts' | 'seen' | 'research' | 'you' | 'manage';

export function MemoryPanel() {
  const facts = useSosoStore((s) => s.facts);
  const observations = useSosoStore((s) => s.observations);
  const research = useSosoStore((s) => s.research);
  const profile = useSosoStore((s) => s.profile);
  const refreshMemory = useSosoStore((s) => s.refreshMemory);
  const clearMemory = useSosoStore((s) => s.clearMemory);

  const [tab, setTab] = useState<Tab>('overview');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Awaited<ReturnType<typeof api.searchMemory>> | null>(null);
  const [searching, setSearching] = useState(false);
  const [overview, setOverview] = useState<MemoryOverview | null>(null);
  const [editing, setEditing] = useState<Fact | null>(null);
  const [draft, setDraft] = useState({ subject: '', predicate: '', object: '' });
  const [draftProfile, setDraftProfile] = useState<Profile | null>(null);

  const loadOverview = useCallback(async () => {
    try {
      setOverview(await api.overview());
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Something went wrong';
      useSosoStore.getState().pushNotification({
        kind: 'error',
        title: 'Overview failed to load',
        body: message,
      });
      console.error('[MemoryPanel] loadOverview failed:', e);
    }
  }, []);

  useEffect(() => {
    refreshMemory();
    loadOverview();
  }, [refreshMemory, loadOverview]);

  useEffect(() => {
    if (profile && !draftProfile) setDraftProfile(profile);
  }, [profile, draftProfile]);

  const runSearch = async () => {
    if (!query.trim()) {
      setResults(null);
      return;
    }
    setSearching(true);
    try {
      setResults(await api.searchMemory(query.trim()));
    } catch (e) {
      console.error('[MemoryPanel] runSearch failed:', e);
    } finally {
      setSearching(false);
    }
  };

  const saveFact = async () => {
    if (!editing) return;
    try {
      await api.updateFact(editing.id, draft);
      await refreshMemory();
      await loadOverview();
      setEditing(null);
    } catch (e) {
      console.error('[MemoryPanel] saveFact failed:', e);
    }
  };

  const archiveItem = async (table: string, id: number) => {
    try {
      await api.archive(table, id, true);
      await refreshMemory();
      await loadOverview();
    } catch (e) {
      console.error('[MemoryPanel] archiveItem failed:', e);
    }
  };

  const saveProfile = async () => {
    if (!draftProfile) return;
    try {
      await api.saveProfile(draftProfile);
      await loadOverview();
    } catch (e) {
      console.error('[MemoryPanel] saveProfile failed:', e);
    }
  };

  const factsList = results?.facts ?? facts;
  const observationsList = results?.observations ?? observations;
  const researchList = results?.research ?? research;

  const tabs: { id: Tab; label: string; icon: typeof Brain; count?: number }[] = [
    { id: 'overview', label: 'Overview', icon: Layers },
    { id: 'you', label: 'You', icon: User },
    { id: 'facts', label: 'Facts', icon: Brain, count: facts.length },
    { id: 'seen', label: 'Seen', icon: Eye, count: observations.length },
    { id: 'research', label: 'Research', icon: Globe, count: research.length },
    { id: 'manage', label: 'Manage', icon: Trash2 },
  ];

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="px-4 pt-3 pb-2 space-y-2">
        <div className="flex flex-wrap gap-1.5">
          {tabs.map(({ id, label, icon: Icon, count }) => (
            <button
              key={id}
              className={`btn !px-2.5 !py-1.5 text-[11px] ${tab === id ? 'btn-active' : ''}`}
              onClick={() => setTab(id)}
            >
              <Icon size={12} />
              {label}
              {count !== undefined && <span className="font-mono opacity-60">{count}</span>}
            </button>
          ))}
        </div>

        {tab !== 'overview' && tab !== 'you' && (
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search
                size={13}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-[color:var(--text-faint)]"
              />
              <input
                id="memory-search"
                name="memory-search"
                className="input !pl-8 !py-2"
                placeholder="Search his memory…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') runSearch();
                }}
              />
            </div>
            {query && (
              <button
                className="btn !px-2.5"
                onClick={() => {
                  setQuery('');
                  setResults(null);
                }}
              >
                <X size={13} />
              </button>
            )}
          </div>
        )}
      </div>

      <div className="scroll-area flex-1 min-h-0 px-4 pb-4 space-y-2">
        {/* ------------------------------ overview ------------------------------ */}
        {tab === 'overview' && (
          <div className="space-y-3">
            {!overview ? (
              <p className="text-center text-[11px] text-[color:var(--text-faint)] py-10">
                Reading his mind…
              </p>
            ) : (
              <>
                <div className="grid grid-cols-5 gap-1.5">
                  {[
                    ['facts', overview.totals.facts],
                    ['seen', overview.totals.observations],
                    ['ideas', overview.totals.ideas],
                    ['research', overview.totals.research],
                    ['talks', overview.totals.conversations],
                  ].map(([label, value]) => (
                    <div
                      key={String(label)}
                      className="rounded-xl border hairline bg-[rgba(6,33,46,0.6)] py-2 text-center"
                    >
                      <p className="text-base font-bold text-neon-400">{String(value)}</p>
                      <p className="text-[9px] uppercase tracking-wider text-[color:var(--text-faint)]">
                        {label}
                      </p>
                    </div>
                  ))}
                </div>

                <section className="rounded-xl border hairline bg-[rgba(6,33,46,0.6)] p-3 space-y-2">
                  <p className="label">what he knows you by</p>
                  {overview.operator && (
                    <p className="text-[12px] text-[color:var(--text)]">
                      <span className="text-neon-400">{overview.operator.name}</span> —{' '}
                      {overview.operator.appearance}
                    </p>
                  )}
                  {overview.people.length ? (
                    overview.people.map((person) => (
                      <p key={`${person.id}-${person.predicate}`} className="text-[12px] text-[color:var(--text)]">
                        <span className="text-neon-400">{person.subject}</span>{' '}
                        <span className="text-[color:var(--text-faint)]">{person.predicate}</span>{' '}
                        {person.object}
                      </p>
                    ))
                  ) : (
                    <p className="text-[11px] text-[color:var(--text-faint)]">
                      He has not seen your face yet — point the camera at you and he will.
                    </p>
                  )}
                </section>

                <section className="rounded-xl border hairline bg-[rgba(6,33,46,0.6)] p-3 space-y-2">
                  <p className="label">subjects he has filed</p>
                  {overview.subjects.slice(0, 10).map((subject) => (
                    <div key={subject.subject}>
                      <p className="text-[12px] font-semibold text-neon-400">{subject.subject}</p>
                      {subject.items.slice(0, 6).map((item) => (
                        <p
                          key={item.id}
                          className="text-[11px] text-[color:var(--text-dim)] pl-2 border-l border-[rgba(34,230,255,0.2)]"
                        >
                          {item.predicate} {item.object}
                        </p>
                      ))}
                    </div>
                  ))}
                </section>

                {overview.topics.length > 0 && (
                  <section className="rounded-xl border hairline bg-[rgba(6,33,46,0.6)] p-3">
                    <p className="label mb-1.5">what he has seen most</p>
                    <div className="flex flex-wrap gap-1.5">
                      {overview.topics.slice(0, 12).map((topic) => (
                        <span key={topic.topic} className="chip">
                          {topic.topic} <span className="opacity-60">{topic.count}</span>
                        </span>
                      ))}
                    </div>
                  </section>
                )}

                {overview.ideas.length > 0 && (
                  <section className="rounded-xl border hairline bg-[rgba(6,33,46,0.6)] p-3 space-y-1.5">
                    <p className="label">ideas on the pile</p>
                    {overview.ideas.slice(0, 12).map((idea) => (
                      <div key={idea.id} className="flex items-center justify-between gap-2">
                        <p className="text-[12px] text-[color:var(--text)] truncate">{idea.title}</p>
                        <span className="chip chip-muted shrink-0">{idea.status}</span>
                      </div>
                    ))}
                  </section>
                )}

                {overview.recentConversations.length > 0 && (
                  <section className="rounded-xl border hairline bg-[rgba(6,33,46,0.6)] p-3 space-y-1.5">
                    <p className="label">recent conversations</p>
                    {overview.recentConversations.slice(0, 8).map((chat, index) => (
                      <p
                        key={index}
                        className={`text-[11px] ${
                          chat.role === 'assistant'
                            ? 'text-neon-400/80'
                            : 'text-[color:var(--text-dim)]'
                        }`}
                      >
                        {chat.role === 'assistant' ? 'Soso: ' : 'You: '}
                        {chat.content}
                      </p>
                    ))}
                  </section>
                )}
              </>
            )}
          </div>
        )}

        {/* ------------------------------ you ------------------------------ */}
        {tab === 'you' && draftProfile && (
          <div className="space-y-3">
            <section className="rounded-xl border hairline bg-[rgba(6,33,46,0.6)] p-3 space-y-2.5">
              <p className="label">who you are to him</p>

              <label className="block">
                <span className="text-[10px] text-[color:var(--text-faint)]">Your name</span>
                <input
                  id="profile-name"
                  name="profile-name"
                  className="input !py-1.5 mt-1"
                  value={draftProfile.name}
                  onChange={(e) =>
                    setDraftProfile({ ...draftProfile, name: e.target.value })
                  }
                />
              </label>

              <label className="block">
                <span className="text-[10px] text-[color:var(--text-faint)]">
                  What he calls you
                </span>
                <input
                  id="profile-title"
                  name="profile-title"
                  className="input !py-1.5 mt-1"
                  value={draftProfile.title}
                  onChange={(e) =>
                    setDraftProfile({ ...draftProfile, title: e.target.value })
                  }
                />
              </label>

              <label className="block">
                <span className="text-[10px] text-[color:var(--text-faint)]">
                  How he speaks to you
                </span>
                <input
                  id="profile-voice"
                  name="profile-voice"
                  className="input !py-1.5 mt-1"
                  value={draftProfile.voice}
                  onChange={(e) =>
                    setDraftProfile({ ...draftProfile, voice: e.target.value })
                  }
                />
              </label>

              <label className="block">
                <span className="text-[10px] text-[color:var(--text-faint)]">
                  Your creator name
                </span>
                <input
                  id="profile-creator"
                  name="profile-creator"
                  className="input !py-1.5 mt-1"
                  value={draftProfile.creator}
                  onChange={(e) =>
                    setDraftProfile({ ...draftProfile, creator: e.target.value })
                  }
                />
              </label>

              <label className="block">
                <span className="text-[10px] text-[color:var(--text-faint)]">
                  What you look like — so he recognises your face
                </span>
                <textarea
                  id="profile-appearance"
                  name="profile-appearance"
                  className="input mt-1 resize-none"
                  rows={3}
                  value={draftProfile.appearance}
                  onChange={(e) =>
                    setDraftProfile({ ...draftProfile, appearance: e.target.value })
                  }
                />
              </label>

              <label className="block">
                <span className="text-[10px] text-[color:var(--text-faint)]">
                  His greeting to you
                </span>
                <textarea
                  id="profile-greeting"
                  name="profile-greeting"
                  className="input mt-1 resize-none"
                  rows={2}
                  value={draftProfile.greeting}
                  onChange={(e) =>
                    setDraftProfile({ ...draftProfile, greeting: e.target.value })
                  }
                />
              </label>

              <button className="btn btn-primary" onClick={saveProfile}>
                <Save size={13} />
                Save
              </button>
            </section>

            <section className="rounded-xl border hairline bg-[rgba(6,33,46,0.6)] p-3 space-y-2">
              <p className="label">anything else he should know</p>
              <textarea
                id="profile-notes"
                name="profile-notes"
                className="input resize-none"
                rows={4}
                placeholder="Your situation, your goals, what you are good at, what you are bad at…"
                value={draftProfile.notes}
                onChange={(e) => setDraftProfile({ ...draftProfile, notes: e.target.value })}
              />
              <button className="btn" onClick={saveProfile}>
                <Save size={13} />
                Save notes
              </button>
            </section>
          </div>
        )}

        {/* ------------------------------ facts ------------------------------ */}
        {tab === 'facts' &&
          (factsList.length ? (
            factsList.map((fact) =>
              editing?.id === fact.id ? (
                <div key={fact.id} className="rounded-xl border border-neon-500/40 bg-[rgba(6,33,46,0.9)] p-3 space-y-2">
                  <input
                    id={`fact-subject-${fact.id}`}
                    name={`fact-subject-${fact.id}`}
                    className="input !py-1.5"
                    value={draft.subject}
                    onChange={(e) => setDraft({ ...draft, subject: e.target.value })}
                    placeholder="subject"
                  />
                  <input
                    id={`fact-predicate-${fact.id}`}
                    name={`fact-predicate-${fact.id}`}
                    className="input !py-1.5"
                    value={draft.predicate}
                    onChange={(e) => setDraft({ ...draft, predicate: e.target.value })}
                    placeholder="predicate"
                  />
                  <textarea
                    id={`fact-object-${fact.id}`}
                    name={`fact-object-${fact.id}`}
                    className="input resize-none"
                    rows={2}
                    value={draft.object}
                    onChange={(e) => setDraft({ ...draft, object: e.target.value })}
                    placeholder="what he knows"
                  />
                  <div className="flex gap-2">
                    <button className="btn btn-primary" onClick={saveFact}>
                      <Save size={12} />
                      Save
                    </button>
                    <button className="btn" onClick={() => setEditing(null)}>
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <div
                  key={fact.id}
                  className="rounded-xl border hairline bg-[rgba(6,33,46,0.6)] px-3 py-2.5 text-[12px] flex items-start gap-2"
                >
                  <div className="flex-1 min-w-0">
                    <span className="font-semibold text-neon-400">{fact.subject}</span>{' '}
                    <span className="text-[color:var(--text-faint)]">{fact.predicate}</span>{' '}
                    <span className="text-[color:var(--text)]">{fact.object}</span>
                  </div>
                  <button
                    className="p-1 rounded-md text-[color:var(--text-faint)] hover:text-neon-400"
                    title="Correct this"
                    onClick={() => {
                      setEditing(fact);
                      setDraft({
                        subject: fact.subject,
                        predicate: fact.predicate,
                        object: fact.object,
                      });
                    }}
                  >
                    <Edit3 size={12} />
                  </button>
                  <button
                    className="p-1 rounded-md text-[color:var(--text-faint)] hover:text-blush"
                    title="Hide from his memory (kept, not deleted)"
                    onClick={() => archiveItem('facts', fact.id)}
                  >
                    <Archive size={12} />
                  </button>
                </div>
              ),
            )
          ) : (
            <Empty label={searching ? 'Looking…' : 'No facts filed yet'} />
          ))}

        {/* ------------------------------ seen ------------------------------ */}
        {tab === 'seen' &&
          (observationsList.length ? (
            observationsList.map((observation) => (
              <div
                key={observation.id}
                className="rounded-xl border hairline bg-[rgba(6,33,46,0.6)] px-3 py-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[12px] font-semibold text-[color:var(--text)] truncate">
                    {observation.title}
                  </p>
                  <div className="flex items-center gap-1 shrink-0">
                    <span className="chip chip-muted">
                      {new Date(observation.ts).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                    <button
                      className="p-1 rounded-md text-[color:var(--text-faint)] hover:text-blush"
                      title="Hide (kept, not deleted)"
                      onClick={() => archiveItem('observations', observation.id)}
                    >
                      <Archive size={12} />
                    </button>
                  </div>
                </div>
                <p className="text-[11px] text-[color:var(--text-dim)] mt-1 line-clamp-3">
                  {observation.content}
                </p>
                {observation.objects?.length > 0 && (
                  <div className="flex flex-wrap gap-1 mt-2">
                    {observation.objects.slice(0, 5).map((object) => (
                      <span key={object} className="chip">
                        {object}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))
          ) : (
            <Empty label="Nothing seen yet" />
          ))}

        {/* ------------------------------ research ------------------------------ */}
        {tab === 'research' && (
          <>
            <SocialExplorer />

            {researchList.length ? (
            researchList.map((entry) => (
              <div
                key={entry.id}
                className="rounded-xl border hairline bg-[rgba(6,33,46,0.6)] px-3 py-2.5"
              >
                <p className="text-[12px] font-semibold text-neon-400">{entry.topic}</p>
                <p className="text-[11px] text-[color:var(--text-dim)] mt-1 leading-relaxed">
                  {entry.summary}
                </p>
                {entry.urls?.length > 0 && (
                  <div className="flex flex-wrap gap-1 mt-2">
                    {entry.urls.slice(0, 4).map((url) => (
                      <a
                        key={url}
                        href={url}
                        target="_blank"
                        rel="noreferrer"
                        className="chip chip-muted hover:text-neon-400 truncate max-w-[150px]"
                      >
                        {url.replace(/^https?:\/\//, '').slice(0, 26)}
                      </a>
                    ))}
                  </div>
                )}
              </div>
            ))
          ) : (
            <Empty label="No research yet" />
            )}
          </>
        )}

        {/* ------------------------------ manage ------------------------------ */}
        {tab === 'manage' && <MemoryManage />}
      </div>

      <div className="px-4 py-3 border-t hairline flex items-center justify-between">
        <span className="text-[10px] font-mono text-[color:var(--text-faint)]">
          {facts.length} facts · {observations.length} seen · {research.length} notes
        </span>
        <div className="flex gap-1.5">
          <button className="btn !py-1 !px-2.5 text-[11px]" onClick={loadOverview} title="Refresh">
            <RotateCcw size={12} />
          </button>
          <button
            className="btn !py-1 !px-2.5 text-[11px]"
            onClick={clearMemory}
            title="Hide everything from his memory (nothing is destroyed)"
          >
            <Archive size={12} />
            Hide all
          </button>
        </div>
      </div>
    </div>
  );
}

function Empty({ label }: { label: string }) {
  return (
    <p className="text-center text-[11px] text-[color:var(--text-faint)] py-10">{label}</p>
  );
}
