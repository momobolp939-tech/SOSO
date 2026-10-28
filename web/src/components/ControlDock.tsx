import {
  ArrowLeft,
  ArrowRight,
  Bed,
  BookOpen,
  Coffee,
  MessageCircle,
  Mic,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Sun,
} from 'lucide-react';
import { useSosoStore, type Tab } from '@/lib/store';
import { isAutonomyPaused, toggleAutonomy } from '@/lib/engineRegistry';
import { botRuntime } from '@/lib/botRuntime';

const POSE_LABEL: Record<string, string> = {
  idle: 'idle',
  walk: 'walking',
  look: 'looking',
  lie: 'lying down',
  sleep: 'sleeping',
  think: 'thinking',
  listen: 'listening',
  speak: 'speaking',
  scan: 'scanning',
};

export function ControlDock() {
  const pose = useSosoStore((s) => s.pose);
  const behaviour = useSosoStore((s) => s.activity);
  const setMoveIntent = useSosoStore((s) => s.setMoveIntent);
  const glance = useSosoStore((s) => s.glance);
  const toggleLie = useSosoStore((s) => s.toggleLie);
  const setTab = useSosoStore((s) => s.setTab);
  const takeBreak = useSosoStore((s) => s.takeBreak);
  const endBreak = useSosoStore((s) => s.endBreak);
  const breakActive = useSosoStore((s) => s.breakActive);

  const lying = pose === 'lie' || pose === 'sleep';

  const go = (tab: Tab) => {
    setTab(tab);
    if (tab === 'vision') useSosoStore.getState().setPose('scan', 1800);
  };

  const pauseLabel = isAutonomyPaused() ? 'Resume him' : 'Let him run';

  return (
    // On a phone this becomes one compact strip of buttons along the bottom of
    // the stage; on a desktop it stays the full vertical panel.
    <div className="flex flex-col gap-2 max-lg:flex-row max-lg:flex-wrap max-lg:items-center max-lg:justify-center max-lg:gap-1.5">
      <div className="flex items-center justify-between px-1 gap-2 max-lg:hidden">
        <span className="label shrink-0">soso</span>
        <span className="chip chip-muted truncate" title={behaviour}>
          <span className="pulse-dot" />
          {behaviour || POSE_LABEL[pose] || pose}
        </span>
      </div>

      <button
        className={`btn max-lg:!px-2 max-lg:!py-1.5 max-lg:!text-[10px] ${isAutonomyPaused() ? 'btn-active' : ''}`}
        onClick={() => toggleAutonomy()}
        title="He runs his own loop. Pause it if you want to take over."
      >
        {isAutonomyPaused() ? <Play size={14} /> : <Pause size={14} />}
        <span className="max-lg:hidden">{pauseLabel}</span>
      </button>

      <div className="grid grid-cols-3 gap-1.5 max-lg:contents">
        <button
          className="btn max-lg:!px-2 max-lg:!py-1.5"
          onMouseDown={() => setMoveIntent(-1)}
          onMouseUp={() => setMoveIntent(0)}
          onMouseLeave={() => setMoveIntent(0)}
          onTouchStart={() => setMoveIntent(-1)}
          onTouchEnd={() => setMoveIntent(0)}
          title="Nudge him left"
        >
          <ArrowLeft size={15} />
        </button>
        <button
          className="btn max-lg:!px-2 max-lg:!py-1.5"
          onClick={() => glance(-1)}
          title="He looks to one side"
        >
          <ArrowLeft size={15} className="rotate-[-20deg]" />
        </button>
        <button
          className="btn max-lg:!px-2 max-lg:!py-1.5"
          onClick={() => glance(1)}
          title="He looks to the other side"
        >
          <ArrowRight size={15} className="rotate-[20deg]" />
        </button>
      </div>

      <div className="grid grid-cols-3 gap-1.5 max-lg:contents">
        <button
          className="btn max-lg:!px-2 max-lg:!py-1.5"
          onMouseDown={() => setMoveIntent(1)}
          onMouseUp={() => setMoveIntent(0)}
          onMouseLeave={() => setMoveIntent(0)}
          onTouchStart={() => setMoveIntent(1)}
          onTouchEnd={() => setMoveIntent(0)}
          title="Nudge him right"
        >
          <ArrowRight size={15} />
        </button>
        <button className="btn max-lg:!px-2 max-lg:!py-1.5" onClick={() => toggleLie()} title="Lie down (L)">
          {lying ? <Sun size={15} /> : <Bed size={15} />}
        </button>
        <button className="btn max-lg:!px-2 max-lg:!py-1.5" onClick={() => go('reflect')} title="What he has learned">
          <BookOpen size={15} />
        </button>
      </div>

      <div className="grid grid-cols-3 gap-1.5 max-lg:contents">
        <button className="btn max-lg:!px-2 max-lg:!py-1.5" onClick={() => go('talk')} title="Talk to Soso">
          <MessageCircle size={15} />
        </button>
        <button
          className="btn max-lg:!px-2 max-lg:!py-1.5"
          onClick={() => go('voice')}
          title="Voice mode — talk like a phone call"
        >
          <Mic size={15} />
        </button>
        <button className="btn max-lg:!px-2 max-lg:!py-1.5" onClick={() => go('ideas')} title="Income ideas">
          <Sparkles size={15} />
        </button>
      </div>

      {/* his break, under your control */}
      {breakActive ? (
        <button
          className="btn btn-pink max-lg:!px-2 max-lg:!py-1.5"
          onClick={() => endBreak()}
          title="End his break now"
        >
          <Sun size={14} />
          <span className="max-lg:hidden">End his break</span>
        </button>
      ) : (
        <button
          className="btn max-lg:!px-2 max-lg:!py-1.5"
          onClick={() => takeBreak()}
          title="Send him on his break now"
        >
          <Coffee size={14} />
          <span className="max-lg:hidden">Take a break</span>
        </button>
      )}

      <button
        className="btn max-lg:!px-2 max-lg:!py-1.5"
        onClick={() => {
          botRuntime.yawOffset = 0;
          botRuntime.lookPitch = 0;
        }}
        title="Turn him back to face you after you spin him"
      >
        <RotateCcw size={14} />
        <span className="max-lg:hidden">Turn to front</span>
      </button>
    </div>
  );
}
