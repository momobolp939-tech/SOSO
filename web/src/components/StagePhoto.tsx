import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { useSosoStore } from '@/lib/store';
import type { PhotoKind, PhotoSide } from '@/lib/photos';

/**
 * A photograph beside Soso.
 *
 * It fades in when it appears and fades out when it goes, and it never takes
 * the mouse — Soso is still fully draggable underneath it.
 */
export function StagePhoto() {
  const photo = useSosoStore((s) => s.stagePhoto);
  const clearStagePhoto = useSosoStore((s) => s.clearStagePhoto);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!photo) {
      setVisible(false);
      return;
    }
    // One frame later so the fade has something to fade from.
    const id = window.setTimeout(() => setVisible(true), 30);
    return () => window.clearTimeout(id);
  }, [photo]);

  if (!photo) return null;

  const side: PhotoSide = photo.side;
  const kind: PhotoKind = photo.kind;

  return (
    // The outer box places it: level with Soso's chest, on one side or the
    // other. The inner box does the fading.
    <div
      className={`absolute top-1/2 -translate-y-1/2 z-20 w-[124px] sm:w-[170px] lg:w-[190px] xl:w-[224px] ${
        side === 'left' ? 'left-2 sm:left-5 lg:left-8' : 'right-2 sm:right-5 lg:right-8'
      }`}
    >
      <div
        className={`transition-all duration-700 ${
          visible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-3'
        }`}
      >
        <div
          className={`relative rounded-2xl overflow-hidden border ${
            kind === 'break'
              ? 'border-neon-500/40 shadow-[0_0_28px_rgba(0,229,255,0.22)]'
              : 'border-neon-400/30 shadow-[0_0_22px_rgba(0,229,255,0.14)]'
          }`}
        >
          <button
            className="absolute top-2 right-2 z-30 w-7 h-7 rounded-full bg-[rgba(3,20,29,0.7)] border border-white/20 flex items-center justify-center hover:bg-[rgba(3,20,29,0.9)] text-[color:var(--text)] transition-colors"
            onClick={(e) => {
              e.stopPropagation();
              clearStagePhoto();
            }}
            title="Minimise photo"
          >
            <X size={11} strokeWidth={1.8} />
          </button>
          <img
            src={photo.src}
            alt={kind === 'break' ? 'Naheem' : 'Naheem greeting Soso'}
            className="w-full h-[148px] sm:h-[210px] lg:h-[236px] xl:h-[280px] object-cover object-top"
            draggable={false}
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[rgba(3,20,29,0.92)] via-transparent to-transparent" />
          <div className="absolute bottom-0 left-0 right-0 px-2 py-1">
            <p className="text-[9px] font-mono text-neon-400 uppercase tracking-wider">
              {kind === 'break' ? 'on his break' : 'you called him'}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
