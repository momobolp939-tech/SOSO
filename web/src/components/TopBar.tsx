import { useEffect, useState } from 'react';
import { Activity, Bell, Bot, Brain, Cpu, Gauge, Lightbulb, Power, Zap, EyeOff, Eye } from 'lucide-react';
import { useSosoStore } from '@/lib/store';
import { ThemeToggle } from './ThemeToggle';

function timeLeft(target: number | null): string {
  if (!target) return '—';
  const diff = Math.max(0, target - Date.now());
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'now';
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  return `${hours}h ${mins % 60}m`;
}

export function TopBar() {
  const brain = useSosoStore((s) => s.brain);
  const autonomy = useSosoStore((s) => s.autonomy);
  const quota = useSosoStore((s) => s.status?.quota);
  const memory = useSosoStore((s) => s.status?.memory);
  const notifications = useSosoStore((s) => s.notifications);
  const refreshStatus = useSosoStore((s) => s.refreshStatus);
  const runAutonomy = useSosoStore((s) => s.runAutonomy);
  const setTab = useSosoStore((s) => s.setTab);
  const power = useSosoStore((s) => s.power);
  const setPower = useSosoStore((s) => s.setPower);
  const ideasEnabled = useSosoStore((s) => s.ideasEnabled);
  const setIdeasEnabled = useSosoStore((s) => s.setIdeasEnabled);
  const hideSoso = useSosoStore((s) => s.hideSoso);
  const toggleHideSoso = useSosoStore((s) => s.toggleHideSoso);

  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>(
    typeof Notification === 'undefined' ? 'unsupported' : Notification.permission,
  );
  const [, tick] = useState(0);

  useEffect(() => {
    refreshStatus();
    const timer = setInterval(() => {
      refreshStatus();
      tick((n) => n + 1);
    }, 15000);
    return () => clearInterval(timer);
  }, [refreshStatus]);

  const askForNotifications = async () => {
    if (typeof Notification === 'undefined') return;
    const result = await Notification.requestPermission();
    setPermission(result);
  };

  const unread = notifications.filter((n) => !n.read).length;

  return (
    <header className="relative z-20 flex items-center justify-between gap-2 px-3 py-2 border-b hairline backdrop-blur-xl pt-[env(safe-area-inset-top)]" style={{ background: 'rgba(var(--bg-0-rgb), 0.55)', borderColor: 'var(--panel-border)' }}>
      <div className="flex items-center gap-3 min-w-0">
        <div className="relative">
          <div className="w-8 h-8 rounded-xl flex items-center justify-center border" style={{
            background: 'linear-gradient(135deg, var(--accent)30, var(--accent-deep)10)',
            borderColor: 'var(--panel-border-strong)',
            boxShadow: 'var(--accent-glow)',
          }}>
            <Bot size={16} className="text-[color:var(--accent)]" strokeWidth={1.8} />
          </div>
          <span className="absolute -right-0.5 -bottom-0.5 w-2.5 h-2.5 rounded-full animate-pulse" style={{ background: 'var(--accent)', boxShadow: '0 0 8px var(--accent)' }} />
        </div>
        <div className="min-w-0">
          <h1 className="text-base font-extrabold tracking-tight leading-none" style={{ textShadow: '0 0 14px var(--accent-glow)', color: 'var(--text)' }}>
            SOSO
          </h1>
          <p className="text-[9px] font-mono truncate" style={{ color: 'var(--text-faint)' }}>
            curious robot · watching, learning, hunting income
          </p>
        </div>
      </div>

      <div className="hidden md:flex items-center gap-2">
        <span className={`chip ${brain?.cooling ? 'chip-pink' : ''}`} title={brain?.cooling?.reason}>
          <Brain size={11} />
          {brain?.cooling ? 'brain resting' : (brain?.activeLabel ?? 'connecting')}
        </span>
        <span className="chip chip-muted">
          <Cpu size={11} />
          {memory
            ? `${memory.observations} seen · ${memory.facts} facts · ${memory.ideas} ideas`
            : '—'}
        </span>
        <span className="chip chip-muted">
          <Activity size={11} />
          {autonomy?.running
            ? `researching ${autonomy.currentTopic ?? ''}`
            : `next run ${timeLeft(autonomy?.nextRunAt ?? null)}`}
        </span>
        {quota && (
          <span
            className={`chip ${quota.exhausted ? 'chip-pink' : 'chip-muted'}`}
            title={`${quota.used} of ${quota.limit} brain calls used today. Resets ${new Date(quota.resetAt).toLocaleString()}`}
          >
            <Gauge size={11} />
            {quota.remaining}/{quota.limit} calls
          </span>
        )}
      </div>

      <div className="flex items-center gap-1">
        {/* Main action buttons - scrollable on narrow screens */}
        <div className="flex items-center gap-1 overflow-x-auto scroll-area pb-1 -mb-1">
          <button
            className="btn px-2 py-1.5 text-[9px] min-w-[auto] shrink-0"
            onClick={() => setPower(!power)}
            title={power ? 'Switch Soso off' : 'Switch Soso on'}
          >
            <Power size={11} />
            <span className="hidden sm:inline">{power ? 'On' : 'Off'}</span>
          </button>

          <button
            className={`btn px-2 py-1.5 text-[9px] shrink-0 ${ideasEnabled ? '' : 'btn-pink'}`}
            onClick={() => setIdeasEnabled(!ideasEnabled)}
            title={ideasEnabled ? 'Stop filing new ideas' : 'Start filing new ideas again'}
          >
            <Lightbulb size={11} />
            <span className="hidden sm:inline">Ideas</span>
          </button>

          <button
            className="btn px-2 py-1.5 text-[9px] shrink-0"
            onClick={() => runAutonomy()}
            title="Make Soso go and research something on his own"
          >
            <Zap size={11} />
            <span className="hidden sm:inline">Go research</span>
          </button>

          {permission !== 'granted' && permission !== 'unsupported' && (
            <button className="btn btn-pink px-2 py-1.5 text-[9px] shrink-0" onClick={askForNotifications}>
              <Bell size={11} />
              <span className="hidden sm:inline">Enable alerts</span>
            </button>
          )}
        </div>

        {/* Hide Soso + Notification bell + Theme toggle - always visible side by side */}
        <div className="flex items-center gap-1 ml-1 border-l border-[color:var(--panel-border)] pl-1">
          <ThemeToggle />
          <button
            className={`btn px-2 py-1.5 text-[9px] shrink-0 ${hideSoso ? 'btn-active' : ''}`}
            onClick={toggleHideSoso}
            title={hideSoso ? 'Show Soso' : 'Hide Soso'}
          >
            {hideSoso ? <EyeOff size={11} className="text-neon-400" /> : <EyeOff size={11} />}
            <span className="hidden sm:inline">{hideSoso ? 'Show' : 'Hide'}</span>
          </button>

          <button
            className="btn relative px-2 py-1.5 text-[9px] shrink-0"
            onClick={() => setTab('ideas')}
            title="Open notifications"
          >
            <Bell size={11} />
            {unread > 0 && (
              <span className="absolute -top-1 -right-1 min-w-3 h-3 px-1 rounded-full bg-blush text-[8px] font-bold text-white flex items-center justify-center">
                {unread > 9 ? '9+' : unread}
              </span>
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
