import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Brain,
  Camera,
  Lightbulb,
  MessageCircle,
  Mic,
  ScrollText,
} from 'lucide-react';
import { BotStage } from '@/three/BotStage';
import { TopBar } from '@/components/TopBar';
import { ControlDock } from '@/components/ControlDock';
import { StagePhoto } from '@/components/StagePhoto';
import { NotificationTray } from '@/components/NotificationTray';
import { ChatPanel } from '@/components/ChatPanel';
import { VoicePanel } from '@/components/VoicePanel';
import { VisionPanel } from '@/components/VisionPanel';
import { MemoryPanel } from '@/components/MemoryPanel';
import { IdeasPanel } from '@/components/IdeasPanel';
import { ReflectPanel } from '@/components/ReflectPanel';
import { LogsPanel } from '@/components/LogsPanel';
import { IntroScreen } from '@/components/IntroScreen';
import { useSosoStore, type Tab } from '@/lib/store';
import { api } from '@/lib/api';
import { connectEvents } from '@/lib/sse';
import { BehaviourEngine } from '@/lib/behaviour';
import { registerEngine } from '@/lib/engineRegistry';
import { isSpeaking, onVoiceChange, refreshVoiceStatus, speak, type VoiceState } from '@/lib/speech';
import type { AutonomyStatus, Profile } from '@/types';

const TABS: { id: Tab; label: string; icon: typeof MessageCircle }[] = [
  { id: 'talk', label: 'Talk', icon: MessageCircle },
  { id: 'voice', label: 'Voice', icon: Mic },
  { id: 'vision', label: 'Vision', icon: Camera },
  { id: 'memory', label: 'Memory', icon: Brain },
  { id: 'ideas', label: 'Ideas', icon: Lightbulb },
  { id: 'reflect', label: 'Reflect', icon: BookOpen },
  { id: 'logs', label: 'Logs', icon: ScrollText },
];

export default function App() {
  const tab = useSosoStore((s) => s.tab);
  const setTab = useSosoStore((s) => s.setTab);
  const activity = useSosoStore((s) => s.activity);
  const pose = useSosoStore((s) => s.pose);
  const hideSoso = useSosoStore((s) => s.hideSoso);
  const profile = useSosoStore((s) => s.profile);
  const theme = useSosoStore((s) => s.theme);
  const splitRatio = useSosoStore((s) => s.splitRatio);
  const setSplitRatio = useSosoStore((s) => s.setSplitRatio);

  const [voice, setVoice] = useState<VoiceState | undefined>(undefined);
  const brainLabel = useSosoStore((s) => s.brain?.activeLabel ?? 'connecting');

  // Intro screen state
  const [showIntro, setShowIntro] = useState(true);
  const [introCompleted, setIntroCompleted] = useState(false);

  const handleIntroComplete = () => {
    setShowIntro(false);
    setIntroCompleted(true);
  };

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', theme);
  }, [theme]);

  // Initialize theme from localStorage on mount
  useEffect(() => {
    const savedTheme = localStorage.getItem('soso.theme') as 'cyan' | 'white' | null;
    if (savedTheme) {
      useSosoStore.getState().setTheme(savedTheme);
    }
  }, []);

  const engineRef = useRef<BehaviourEngine | null>(null);

  useEffect(() => {
    if (!introCompleted) return;
    const engine = new BehaviourEngine({
      onBehaviour: (_kind, label) => {
        useSosoStore.getState().setBehaviour(label);
      },
      onTalk: (text) => {
        useSosoStore.getState().pushAssistantMessage(text);
      },
      onBrain: async (prompt) => {
        const status = useSosoStore.getState().status;
        if (status?.quota && status.quota.remaining <= 0) return;
        try {
          const result = await api.chat(prompt);
          if (!result.reply) return;
          useSosoStore.getState().pushAssistantMessage(result.reply);
          for (let i = 0; i < 40 && isSpeaking(); i += 1) {
            await new Promise((resolve) => setTimeout(resolve, 250));
          }
          speak(result.reply);
        } catch {}
      },
      onBreak: async () => {
        const result = await api.breakTime();
        const topic = (result.idea as { title?: string } | null)?.title ?? '';
        return { message: result.message, topic };
      },
      onBreakReply: async (heard) => {
        const store = useSosoStore.getState();
        store.pushUserMessage(heard, 'voice');
        try {
          const result = await api.chat(heard, 'voice');
          if (result.commands?.length) {
            void store.applyCommands(result.commands);
          }
          return result.reply || null;
        } catch {
          return null;
        }
      },
      onBreakResearch: async (topic) => {
        try {
          const result = await api.research(topic);
          const facts = (result.keyFacts ?? []).slice(0, 3).join(' ');
          return [result.summary, facts].filter(Boolean).join(' ').slice(0, 400);
        } catch {
          return null;
        }
      },
      isVoiceMode: () => useSosoStore.getState().voiceMode,
      isAwake: () => useSosoStore.getState().power,
    });

    engineRef.current = engine;
    registerEngine(engine);
    engine.start();

    return () => {
      engine.stop();
      registerEngine(null);
      engineRef.current = null;
    };
  }, [introCompleted]);

  useEffect(() => {
    const source = connectEvents({
      notification: (data) => {
        const payload = data as { kind?: string; title?: string; body?: string };
        if (!payload?.title) return;
        useSosoStore.getState().pushNotification({
          kind: payload.kind ?? 'system',
          title: payload.title,
          body: payload.body ?? '',
        });
      },
      idea: () => { void useSosoStore.getState().refreshMemory(); },
      observation: () => { void useSosoStore.getState().refreshMemory(); },
      research: () => { void useSosoStore.getState().refreshMemory(); },
      error: (data) => {
        const payload = data as { source?: string; message?: string; hint?: string };
        if (!payload?.message) return;
        useSosoStore.getState().pushNotification({
          kind: 'error',
          title: `Something went wrong: ${payload.source ?? 'app'}`,
          body: payload.hint ? `${payload.message} — ${payload.hint}` : payload.message,
        });
      },
      status: (data) => {
        const payload = data as { autonomy?: AutonomyStatus; phase?: string };
        if (payload?.autonomy) useSosoStore.setState({ autonomy: payload.autonomy });
        if (payload?.phase === 'researching') useSosoStore.getState().setActivity('researching');
      },
      power: (data) => {
        const payload = data as { power?: boolean };
        if (typeof payload?.power !== 'boolean') return;
        useSosoStore.setState({ power: payload.power });
      },
      profile: (data) => {
        const payload = data as { profile?: Profile };
        if (payload?.profile) useSosoStore.setState({ profile: payload.profile });
      },
    });
    return () => source.close();
  }, []);

  useEffect(() => {
    const off = onVoiceChange((state) => setVoice(state));
    void refreshVoiceStatus();
    return off;
  }, []);

  useEffect(() => {
    void useSosoStore.getState().refreshStatus();
  }, []);

  const panel = useMemo(() => {
    switch (tab) {
      case 'voice': return <VoicePanel voice={voice} />;
      case 'vision': return <VisionPanel />;
      case 'memory': return <MemoryPanel />;
      case 'ideas': return <IdeasPanel />;
      case 'reflect': return <ReflectPanel />;
      case 'logs': return <LogsPanel />;
      case 'talk':
      default: return <ChatPanel />;
    }
  }, [tab, voice]);

  return (
    <div className="h-dvh w-full flex flex-col overflow-hidden" data-theme={theme}>
      {showIntro ? (
        <IntroScreen onComplete={handleIntroComplete} />
      ) : (
        <>
          <TopBar />

          <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
            {!hideSoso && (
              <div className="relative flex-1 min-w-0 min-h-[38vh] lg:min-h-0 lg:flex lg:flex-col lg:w-full">
                <div className="relative flex-1 min-w-0 min-h-[38vh] lg:min-h-0 lg:min-h-[calc(100vh-4rem)] lg:max-h-[calc(100vh-4rem)]">
                  <BotStage theme={theme} />
                  <StagePhoto />
                  <div className="absolute top-4 left-4 lg:top-5 lg:left-6 pointer-events-none">
                    <p className="text-[10px] font-mono uppercase tracking-wider" style={{ color: 'var(--accent)' }}>
                      {activity || pose}
                    </p>
                    {profile?.name && (
                      <p className="text-[9px] font-mono mt-0.5" style={{ color: 'var(--text-faint)' }}>
                        with {profile.name}
                      </p>
                    )}
                  </div>
                </div>

                <div className="hidden lg:flex lg:flex-col lg:items-center lg:justify-center lg:gap-2 lg:w-full lg:h-[80px] lg:border-t lg:border-l-0 hairline backdrop-blur-xl p-2" style={{ background: 'rgba(var(--bg-0-rgb), 0.5)', borderColor: 'var(--panel-border)' }}>
                  <ControlDock />
                </div>
              </div>
            )}

            <footer className="lg:hidden relative z-20 flex items-center justify-between gap-3 px-4 py-1.5 border-t hairline backdrop-blur-xl pb-[env(safe-area-inset-bottom)]" style={{ background: 'rgba(var(--bg-0-rgb), 0.55)', borderColor: 'var(--panel-border)' }}>
              <ControlDock />
              <span className="flex items-center gap-1.5 text-[9px] font-mono text-[color:var(--text-faint)] shrink-0">
                {brainLabel}
              </span>
            </footer>

            <aside className="w-full lg:w-[400px] xl:w-[440px] border-t lg:border-t-0 lg:border-l hairline backdrop-blur-xl flex flex-col min-h-0 flex-1 lg:flex-none" style={{ background: 'rgba(var(--bg-0-rgb), 0.5)', borderColor: 'var(--panel-border)' }}>
              <nav className="flex gap-0 p-1.5 sm:gap-0.5 sm:p-2 border-b hairline overflow-x-auto">
                {TABS.map(({ id, label, icon: Icon }) => (
                  <button
                    key={id}
                    onClick={() => setTab(id)}
                    className={`btn !px-2.5 !py-1.5 text-[11px] shrink-0 ${
                      tab === id ? 'btn-active' : ''
                    }`}
                    title={label}
                  >
                    <Icon size={12} />
                    <span className="max-lg:hidden">{label}</span>
                  </button>
                ))}
              </nav>

              <div className="flex-1 min-h-0 p-3">
                <div className="h-full min-h-0 neon-panel overflow-hidden">{panel}</div>
              </div>
            </aside>
          </div>

          <NotificationTray />
        </>
      )}
    </div>
  );
}
