import { useCallback, useEffect, useRef, useState } from 'react';

export interface IntroScreenProps {
  onComplete: () => void;
  theme?: 'cyan' | 'amber' | 'violet' | 'emerald' | 'white';
}

type Phase = 'idle' | 'lamp' | 'reveal' | 'exit';

const themes = {
  cyan: {
    bg: '#060a10',
    btnGrad: 'linear-gradient(135deg, #2fe8ff 0%, #0099cc 100%)',
    btnGlow: 'rgba(47,232,255,0.65)',
    btnGlow2: 'rgba(0,136,204,0.3)',
    btnGlowIdle: 'rgba(47,232,255,0.35)',
    btnGlowIdle2: 'rgba(0,136,204,0.15)',
    flash: 'radial-gradient(circle at 50% 35%, rgba(255,230,180,0.95) 0%, rgba(0,0,0,1) 70%)',
    pulseColor: '#22e6ff',
    lampBase: '#1a1a2e',
    lampStem: '#2d2d44',
    lampShade: '#1e1e3a',
    lampShadeInner: '#2a2a4a',
    lampAccent: '#2fe8ff',
    bulbOn: '#fff8e0',
    bulbOff: '#1a1a2e',
    lightCone: 'rgba(47,232,255,0.08)',
    dustColor: 'radial-gradient(circle, rgba(47,232,255,0.6) 0%, transparent 70%)',
    bloom1: 'radial-gradient(circle, rgba(47,232,255,0.15) 0%, rgba(0,153,204,0.05) 30%, transparent 70%)',
    bloom2: 'radial-gradient(circle, rgba(94,240,255,0.2) 0%, transparent 60%)',
    bgIdle: '#060a10',
    bgLamp: 'radial-gradient(ellipse 60% 70% at 50% 30%, rgba(15,25,40,0.6) 0%, rgba(6,10,16,0.9) 70%)',
    sosoGlow: 'rgba(0,212,255,0.5)',
    sosoRing: 'radial-gradient(ellipse, rgba(0,212,255,0.5) 0%, transparent 70%)',
    nameGlow: 'rgba(0,212,255,0.5)',
  },
  amber: {
    bg: '#1a0f02',
    btnGrad: 'linear-gradient(135deg, #ffbf00 0%, #cc7700 100%)',
    btnGlow: 'rgba(255,191,0,0.65)',
    btnGlow2: 'rgba(204,119,0,0.3)',
    btnGlowIdle: 'rgba(255,191,0,0.35)',
    btnGlowIdle2: 'rgba(204,119,0,0.15)',
    flash: 'radial-gradient(circle at 50% 35%, rgba(255,240,180,0.95) 0%, rgba(0,0,0,1) 70%)',
    pulseColor: '#ffbf00',
    lampBase: '#2d1a0a',
    lampStem: '#3d2a0d',
    lampShade: '#2a1a08',
    lampShadeInner: '#3a2a0c',
    lampAccent: '#ffbf00',
    bulbOn: '#fff8d0',
    bulbOff: '#2a1a08',
    lightCone: 'rgba(255,191,0,0.08)',
    dustColor: 'radial-gradient(circle, rgba(255,191,0,0.6) 0%, transparent 70%)',
    bloom1: 'radial-gradient(circle, rgba(255,191,0,0.15) 0%, rgba(204,119,0,0.05) 30%, transparent 70%)',
    bloom2: 'radial-gradient(circle, rgba(255,210,100,0.2) 0%, transparent 60%)',
    bgIdle: '#1a0f02',
    bgLamp: 'radial-gradient(ellipse 60% 70% at 50% 30%, rgba(40,20,5,0.6) 0%, rgba(26,15,2,0.9) 70%)',
    sosoGlow: 'rgba(255,191,0,0.5)',
    sosoRing: 'radial-gradient(ellipse, rgba(255,191,0,0.5) 0%, transparent 70%)',
    nameGlow: 'rgba(255,191,0,0.5)',
  },
  violet: {
    bg: '#0d021a',
    btnGrad: 'linear-gradient(135deg, #d480ff 0%, #8b00ff 100%)',
    btnGlow: 'rgba(212,128,255,0.65)',
    btnGlow2: 'rgba(139,0,255,0.3)',
    btnGlowIdle: 'rgba(212,128,255,0.35)',
    btnGlowIdle2: 'rgba(139,0,255,0.15)',
    flash: 'radial-gradient(circle at 50% 35%, rgba(230,180,255,0.95) 0%, rgba(0,0,0,1) 70%)',
    pulseColor: '#d480ff',
    lampBase: '#1a0a2a',
    lampStem: '#2a103a',
    lampShade: '#1a0a2a',
    lampShadeInner: '#2a103a',
    lampAccent: '#d480ff',
    bulbOn: '#f0e8ff',
    bulbOff: '#1a082a',
    lightCone: 'rgba(212,128,255,0.08)',
    dustColor: 'radial-gradient(circle, rgba(212,128,255,0.6) 0%, transparent 70%)',
    bloom1: 'radial-gradient(circle, rgba(212,128,255,0.15) 0%, rgba(139,0,255,0.05) 30%, transparent 70%)',
    bloom2: 'radial-gradient(circle, rgba(220,160,255,0.2) 0%, transparent 60%)',
    bgIdle: '#0d021a',
    bgLamp: 'radial-gradient(ellipse 60% 70% at 50% 30%, rgba(25,5,40,0.6) 0%, rgba(13,2,26,0.9) 70%)',
    sosoGlow: 'rgba(212,128,255,0.5)',
    sosoRing: 'radial-gradient(ellipse, rgba(212,128,255,0.5) 0%, transparent 70%)',
    nameGlow: 'rgba(212,128,255,0.5)',
  },
  emerald: {
    bg: '#021a0a',
    btnGrad: 'linear-gradient(135deg, #40ff9d 0%, #00cc55 100%)',
    btnGlow: 'rgba(64,255,157,0.65)',
    btnGlow2: 'rgba(0,204,85,0.3)',
    btnGlowIdle: 'rgba(64,255,157,0.35)',
    btnGlowIdle2: 'rgba(0,204,85,0.15)',
    flash: 'radial-gradient(circle at 50% 35%, rgba(180,255,210,0.95) 0%, rgba(0,0,0,1) 70%)',
    pulseColor: '#40ff9d',
    lampBase: '#0a2a1a',
    lampStem: '#0d3a2a',
    lampShade: '#0a2a1a',
    lampShadeInner: '#0d3a2a',
    lampAccent: '#40ff9d',
    bulbOn: '#e8fff0',
    bulbOff: '#082a1a',
    lightCone: 'rgba(64,255,157,0.08)',
    dustColor: 'radial-gradient(circle, rgba(64,255,157,0.6) 0%, transparent 70%)',
    bloom1: 'radial-gradient(circle, rgba(64,255,157,0.15) 0%, rgba(0,204,85,0.05) 30%, transparent 70%)',
    bloom2: 'radial-gradient(circle, rgba(120,255,190,0.2) 0%, transparent 60%)',
    bgIdle: '#021a0a',
    bgLamp: 'radial-gradient(ellipse 60% 70% at 50% 30%, rgba(5,40,20,0.6) 0%, rgba(2,26,10,0.9) 70%)',
    sosoGlow: 'rgba(64,255,157,0.5)',
    sosoRing: 'radial-gradient(ellipse, rgba(64,255,157,0.5) 0%, transparent 70%)',
    nameGlow: 'rgba(64,255,157,0.5)',
  },
  sunset: {
    bg: '#1a0a0f',
    btnGrad: 'linear-gradient(135deg, #ff6b6b 0%, #ffd93d 100%)',
    btnGlow: 'rgba(255,107,107,0.65)',
    btnGlow2: 'rgba(255,217,61,0.4)',
    btnGlowIdle: 'rgba(255,107,107,0.35)',
    btnGlowIdle2: 'rgba(255,217,61,0.2)',
    flash: 'radial-gradient(circle at 50% 35%, rgba(255,230,200,0.98) 0%, rgba(0,0,0,1) 70%)',
    pulseColor: '#ff6b6b',
    lampBase: '#2d1518',
    lampStem: '#3d1f22',
    lampShade: '#1a0a0d',
    lampShadeInner: '#2a1215',
    lampAccent: '#ff6b6b',
    bulbOn: '#fff8e8',
    bulbOff: '#1a0a0f',
    lightCone: 'rgba(255,150,100,0.12)',
    dustColor: 'radial-gradient(circle, rgba(255,180,120,0.7) 0%, transparent 70%)',
    bloom1: 'radial-gradient(circle, rgba(255,130,100,0.25) 0%, rgba(255,200,80,0.1) 30%, transparent 70%)',
    bloom2: 'radial-gradient(circle, rgba(255,180,120,0.35) 0%, transparent 60%)',
    bgIdle: '#1a0a0f',
    bgLamp: 'radial-gradient(ellipse 60% 70% at 50% 30%, rgba(60,25,30,0.7) 0%, rgba(26,10,15,0.95) 70%)',
    sosoGlow: 'rgba(255,130,100,0.6)',
    sosoRing: 'radial-gradient(ellipse, rgba(255,150,100,0.5) 0%, transparent 70%)',
    nameGlow: 'rgba(255,130,100,0.6)',
  },
  white: {
    bg: '#ffffff',
    btnGrad: 'linear-gradient(135deg, #ff69b4 0%, #00ff88 50%, #ffffff 100%)',
    btnGlow: 'rgba(255,105,180,0.65)',
    btnGlow2: 'rgba(0,255,136,0.3)',
    btnGlowIdle: 'rgba(255,105,180,0.35)',
    btnGlowIdle2: 'rgba(0,255,136,0.15)',
    flash: 'radial-gradient(circle at 50% 35%, rgba(255,240,245,0.98) 0%, rgba(0,0,0,1) 70%)',
    pulseColor: '#ff69b4',
    lampBase: '#f5f5f5',
    lampStem: '#e0e0e0',
    lampShade: '#ffffff',
    lampShadeInner: '#f0f0f0',
    lampAccent: '#ff69b4',
    bulbOn: '#ffffff',
    bulbOff: '#f0f0f0',
    lightCone: 'rgba(255,105,180,0.08)',
    dustColor: 'radial-gradient(circle, rgba(255,105,180,0.4) 0%, transparent 70%)',
    bloom1: 'radial-gradient(circle, rgba(255,105,180,0.15) 0%, rgba(0,255,136,0.05) 30%, transparent 70%)',
    bloom2: 'radial-gradient(circle, rgba(150,255,200,0.2) 0%, transparent 60%)',
    bgIdle: '#ffffff',
    bgLamp: 'radial-gradient(ellipse 60% 70% at 50% 30%, rgba(255,240,250,0.6) 0%, rgba(250,250,250,0.9) 70%)',
    sosoGlow: 'rgba(255,105,180,0.5)',
    sosoRing: 'radial-gradient(ellipse, rgba(255,105,180,0.5) 0%, transparent 70%)',
    nameGlow: 'rgba(255,105,180,0.5)',
  },
} as const;

type ThemeKey = keyof typeof themes;

// ─── Elegant Bedroom Lamp SVG ────────────────────────────────────
function ElegantLampSVG({
  glowing,
  base,
  stem,
  shade,
  shadeInner,
  accent,
  bulbOn,
  bulbOff,
}: {
  glowing: boolean;
  base: string;
  stem: string;
  shade: string;
  shadeInner: string;
  accent: string;
  bulbOn: string;
  bulbOff: string;
}) {
  return (
    <svg
      viewBox="0 0 280 460"
      className="w-[160px] sm:w-[200px] md:w-[220px]"
      style={{ filter: glowing ? `drop-shadow(0 0 60px ${accent}90)` : 'none', transition: 'filter 1.2s ease' }}
    >
      <defs>
        {/* Ceramic base gradient */}
        <linearGradient id="baseGrad" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor={base} />
          <stop offset="50%" stopColor={stem} />
          <stop offset="100%" stopColor={base} />
        </linearGradient>
        {/* Shade gradient - fabric texture */}
        <linearGradient id="shadeGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={shade} />
          <stop offset="30%" stopColor={shadeInner} />
          <stop offset="70%" stopColor={shadeInner} />
          <stop offset="100%" stopColor={shade} />
        </linearGradient>
        {/* Stem gradient */}
        <linearGradient id="stemGrad" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor={stem} />
          <stop offset="50%" stopColor={`${accent}30`} />
          <stop offset="100%" stopColor={stem} />
        </linearGradient>
        {/* Bulb glow filter */}
        <filter id="bulbGlow" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="6" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        {/* Warm light glow */}
        <radialGradient id="warmGlow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor={accent} stopOpacity="0.4" />
          <stop offset="100%" stopColor={accent} stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* === BASE: Ceramic curved vase === */}
      <g transform="translate(140, 430)">
        {/* Base bottom */}
        <ellipse cx="0" cy="0" rx="58" ry="10" fill="url(#baseGrad)" />
        <ellipse cx="0" cy="-4" rx="52" ry="6" fill={shadeInner} opacity="0.2" />
        
        {/* Vase body - elegant curves */}
        <path
          d="M -50 0 
             Q -50 -40 -35 -80
             Q -20 -120 -8 -150
             Q 0 -155 8 -150
             Q 20 -120 35 -80
             Q 50 -40 50 0 Z"
          fill="url(#baseGrad)"
          stroke={accent}
          strokeWidth="0.5"
          opacity={glowing ? 0.95 : 0.9}
          style={{ transition: 'opacity 0.8s ease, stroke-opacity 0.8s ease' }}
          strokeOpacity={glowing ? 0.4 : 0.1}
        />
        {/* Base highlight */}
        <path
          d="M -15 -20 Q -5 -60 0 -100 Q 5 -60 15 -20"
          fill="none"
          stroke="rgba(255,255,255,0.15)"
          strokeWidth="1.5"
          opacity={glowing ? 0.5 : 0.2}
          style={{ transition: 'opacity 0.8s ease' }}
        />
        {/* Decorative band */}
        <ellipse cx="0" cy="-65" rx="28" ry="4" fill={accent} opacity={glowing ? 0.6 : 0.2} style={{ transition: 'opacity 0.8s ease' }} />
      </g>

      {/* === STEM: Brass/metal stem with harp === */}
      <g transform="translate(140, 280)">
        {/* Main stem */}
        <rect x="-4" y="-140" width="8" height="140" rx="4" fill="url(#stemGrad)" />
        <line x1="0" y1="-140" x2="0" y2="-5" stroke={accent} strokeWidth="1" opacity={glowing ? 0.5 : 0.1} style={{ transition: 'opacity 0.8s ease' }} />
        
        {/* Harp arms - the wire frame that holds the shade */}
        <path
          d="M -4 -140 Q -35 -160 -60 -165 Q -50 -130 -4 -100"
          fill="none"
          stroke={stem}
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        <path
          d="M 4 -140 Q 35 -160 60 -165 Q 50 -130 4 -100"
          fill="none"
          stroke={stem}
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        {/* Harp top connector */}
        <line x1="-60" y1="-165" x2="60" y2="-165" stroke={stem} strokeWidth="2" strokeLinecap="round" />
        {/* Finial at top */}
        <circle cx="0" cy="-170" r="5" fill={accent} opacity={glowing ? 0.8 : 0.3} style={{ transition: 'opacity 0.8s ease' }} />
        <circle cx="0" cy="-170" r="2" fill="white" opacity={glowing ? 0.6 : 0} />
      </g>

      {/* === SHADE: Elegant fabric drum shade === */}
      <g transform="translate(140, 100)">
        {/* Shade top ring */}
        <ellipse cx="0" cy="-95" rx="100" ry="7" fill={shadeInner} />
        <ellipse cx="0" cy="-95" rx="94" ry="4" fill="rgba(255,255,255,0.05)" />
        
        {/* Shade bottom ring */}
        <ellipse cx="0" cy="95" rx="100" ry="7" fill={shadeInner} />
        <ellipse cx="0" cy="95" rx="94" ry="4" fill="rgba(255,255,255,0.03)" />
        
        {/* Shade body - fabric */}
        <path
          d="M -100 -95 L -100 95 Q 0 105 100 95 L 100 -95 Q 0 -105 -100 -95 Z"
          fill="url(#shadeGrad)"
          stroke={accent}
          strokeWidth="0.5"
          opacity={glowing ? 0.98 : 0.9}
          style={{ transition: 'opacity 0.8s ease, stroke-opacity 0.8s ease' }}
          strokeOpacity={glowing ? 0.5 : 0.15}
        />
        
        {/* Inner warm glow - gets BRIGHT when Soso appears */}
        <ellipse
          cx="0"
          cy="0"
          rx="70"
          ry="60"
          fill="url(#warmGlow)"
          opacity={glowing ? 0.35 : 0}
          style={{ transition: 'opacity 0.8s ease', filter: 'blur(25px)' }}
        />
        
        {/* Bright inner core when glowing */}
        <ellipse
          cx="0"
          cy="0"
          rx="45"
          ry="35"
          fill={accent}
          opacity={glowing ? 0.25 : 0}
          style={{ transition: 'opacity 0.8s ease', filter: 'blur(30px)' }}
        />
        
        {/* Fabric texture - subtle vertical pleats */}
        <g opacity={0.12} stroke={shadeInner} strokeWidth="0.6">
          <line x1="-80" y1="-90" x2="-80" y2="90" />
          <line x1="-45" y1="-90" x2="-45" y2="90" />
          <line x1="-10" y1="-90" x2="-10" y2="90" />
          <line x1="25" y1="-90" x2="25" y2="90" />
          <line x1="60" y1="-90" x2="60" y2="90" />
        </g>
        
        {/* Piping at top and bottom */}
        <ellipse cx="0" cy="-95" rx="100" ry="5" fill="none" stroke={accent} strokeWidth="1" opacity={glowing ? 0.4 : 0.1} />
        <ellipse cx="0" cy="95" rx="100" ry="5" fill="none" stroke={accent} strokeWidth="1" opacity={glowing ? 0.4 : 0.1} />
      </g>

      {/* === BULB: Warm filament bulb === */}
      <g transform="translate(140, 100)">
        {/* Socket */}
        <rect x="-10" y="80" width="20" height="14" rx="3" fill={stem} />
        <rect x="-8" y="94" width="16" height="8" rx="2" fill={accent} opacity={glowing ? 0.6 : 0.2} />
        
        {/* Bulb glass - pear shaped */}
        <path
          d="M -22 80 Q -22 50 -12 20 Q 0 0 12 20 Q 22 50 22 80"
          fill={glowing ? bulbOn : bulbOff}
          opacity={glowing ? 1 : 0.25}
          style={{
            transition: 'fill 0.8s ease, opacity 0.8s ease',
            filter: glowing ? 'url(#bulbGlow)' : 'none',
          }}
        />
        
        {/* Filament - warm coils */}
        <g opacity={glowing ? 1 : 0} style={{ transition: 'opacity 0.5s ease 0.4s' }}>
          <path d="M -8 45 Q 0 40 8 45 Q 0 55 -8 45" fill="none" stroke={accent} strokeWidth="2.5" strokeLinecap="round" opacity="0.95" />
          <path d="M -6 52 Q 0 58 6 52 Q 0 68 -6 52" fill="none" stroke={accent} strokeWidth="2.5" strokeLinecap="round" opacity="0.95" />
          <path d="M -4 60 Q 0 66 4 60 Q 0 76 -4 60" fill="none" stroke={accent} strokeWidth="2.5" strokeLinecap="round" opacity="0.95" />
        </g>
        
        {/* Bulb highlight */}
        <path
          d="M -10 50 Q -5 40 0 45 Q 5 40 10 50"
          fill="none"
          stroke="rgba(255,255,255,0.4)"
          strokeWidth="1.5"
          opacity={glowing ? 0.5 : 0}
          style={{ transition: 'opacity 0.8s ease' }}
        />
      </g>

      {/* === Pull chain === */}
      <g transform="translate(140, 100)" opacity={0.35}>
        <line x1="110" y1="100" x2="120" y2="130" stroke={stem} strokeWidth="1.5" strokeLinecap="round" />
        <circle cx="120" cy="133" r="5" fill={accent} opacity={glowing ? 0.7 : 0.25} style={{ transition: 'opacity 0.8s ease' }} />
        <circle cx="120" cy="133" r="2.5" fill="white" opacity={glowing ? 0.5 : 0} />
      </g>
    </svg>
  );
}

// ─── Dust motes floating in the dark ────────────────────────
function DustParticles({ visible, color }: { visible: boolean; color: string }) {
  const count = 35;
  const particles = useRef(
    Array.from({ length: count }, () => ({
      x: Math.random() * 100,
      y: Math.random() * 100,
      size: 1.5 + Math.random() * 3,
      delay: Math.random() * 8,
      duration: 6 + Math.random() * 10,
      opacity: 0.15 + Math.random() * 0.35,
    })),
  ).current;

  return (
    <div
      className="absolute inset-0 overflow-hidden pointer-events-none"
      style={{ opacity: visible ? 1 : 0, transition: 'opacity 1.5s ease' }}
    >
      {particles.map((p, i) => (
        <span
          key={i}
          className="absolute rounded-full"
          style={{
            left: `${p.x}%`,
            top: `${p.y}%`,
            width: p.size,
            height: p.size,
            background: color,
            opacity: p.opacity,
            animation: `introFloat ${p.duration}s ease-in-out ${p.delay}s infinite alternate`,
          }}
        />
      ))}
    </div>
  );
}

// ─── Main component ──────────────────────────────────────────
export function IntroScreen({ onComplete, theme = 'cyan' }: IntroScreenProps) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [btnHover, setBtnHover] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => { if (timerRef.current) clearTimeout(timerRef.current); }, []);

  const t = themes[theme as ThemeKey] ?? themes.cyan;

  const start = useCallback(() => {
    // Phase 1 → lamp on
    setPhase('lamp');

    // Phase 2 → reveal Soso after lamp blooms (1.4s)
    timerRef.current = setTimeout(() => {
      setPhase('reveal');

      // Phase 3 → exit transition (after Soso sits for 2s)
      timerRef.current = setTimeout(() => {
        setPhase('exit');

        // Fire onComplete after the fade-out finishes
        timerRef.current = setTimeout(() => {
          onComplete();
        }, 900);
      }, 2200);
    }, 1400);
  }, [onComplete]);

  const isLampOn = phase === 'lamp' || phase === 'reveal' || phase === 'exit';
  const showSoso = phase === 'reveal' || phase === 'exit';

  return (
    <div
      className="fixed inset-0 z-50 overflow-hidden select-none"
      style={{
        background: isLampOn ? t.bgLamp : t.bg,
        fontFamily: "'Inter', 'Segoe UI', system-ui, sans-serif",
        transition: 'background 1.6s ease',
      }}
    >
      {/* ── Phase 1: Idle - Only centered button ───────────────── */}
      {phase === 'idle' && (
        <div className="absolute inset-0 flex items-center justify-center">
          <button
            onClick={start}
            onMouseEnter={() => setBtnHover(true)}
            onMouseLeave={() => setBtnHover(false)}
            className="relative px-14 py-5 rounded-full overflow-hidden cursor-pointer"
            style={{
              background: t.btnGrad,
              boxShadow: btnHover
                ? `0 0 80px ${t.btnGlow}, 0 0 160px ${t.btnGlow2}, inset 0 0 30px rgba(255,255,255,0.2)`
                : `0 0 50px ${t.btnGlowIdle}, 0 0 120px ${t.btnGlowIdle2}`,
              transform: btnHover ? 'scale(1.08)' : 'scale(1)',
              transition: 'transform 0.3s cubic-bezier(0.34, 1.56, 0.64, 1), box-shadow 0.4s ease',
            }}
          >
            {/* Shimmer sweep */}
            <div
              className="absolute inset-0 pointer-events-none"
              style={{
                background: 'linear-gradient(110deg, transparent 30%, rgba(255,255,255,0.3) 50%, transparent 70%)',
                animation: 'introShimmer 3s ease-in-out infinite',
              }}
            />
            {/* Subtle pulse ring */}
            <div
              className="absolute inset-0 rounded-full pointer-events-none"
              style={{
                border: `2px solid ${t.pulseColor}`,
                opacity: btnHover ? 0 : 0.4,
                animation: 'introPulseRing 2.5s ease-out infinite',
                transition: 'opacity 0.3s ease',
              }}
            />
            <div
              className="relative z-10 flex items-center gap-4 font-semibold text-black tracking-[0.15em] text-base uppercase"
              style={{ fontFamily: "'JetBrains Mono', monospace" }}
            >
              <span style={{ animation: 'introPulse 2s ease-in-out infinite' }}>✦</span>
              <span>Awaken Soso</span>
              <span style={{ animation: 'introPulse 2s ease-in-out infinite 0.5s' }}>✦</span>
            </div>
          </button>
        </div>
      )}

      {/* ── Phase 2-4: Lamp, Reveal, Exit ─────────────────────── */}
      {phase !== 'idle' && (
        <>
          {/* ── Warm light bloom (appears when lamp is on) ─────── */}
          <div
            className="absolute left-1/2 -translate-x-1/2 rounded-full pointer-events-none"
            style={{
              top: '10%',
              width: isLampOn ? '1000px' : '0px',
              height: isLampOn ? '1000px' : '0px',
              background: t.bloom1,
              transition: 'width 2.5s cubic-bezier(0.22, 1, 0.36, 1), height 2.5s cubic-bezier(0.22, 1, 0.36, 1)',
              filter: 'blur(70px)',
              opacity: showSoso ? 1 : 0.7,
            }}
          />

          {/* ── Secondary bloom ring - brighter when Soso appears ───── */}
          <div
            className="absolute left-1/2 -translate-x-1/2 rounded-full pointer-events-none"
            style={{
              top: '15%',
              width: isLampOn ? '700px' : '0px',
              height: isLampOn ? '700px' : '0px',
              background: t.bloom2,
              transition: 'width 2s cubic-bezier(0.22, 1, 0.36, 1) 0.3s, height 2s cubic-bezier(0.22, 1, 0.36, 1) 0.3s, opacity 1s ease 1s',
              filter: 'blur(50px)',
              opacity: showSoso ? 1 : 0.5,
            }}
          />

          {/* ── Third intense core bloom - appears with Soso ─────── */}
          <div
            className="absolute left-1/2 -translate-x-1/2 rounded-full pointer-events-none"
            style={{
              top: '20%',
              width: showSoso ? '400px' : '0px',
              height: showSoso ? '400px' : '0px',
              background: `radial-gradient(circle, ${t.lampAccent} 0%, ${t.lampAccent}90 30%, transparent 70%)`,
              transition: 'width 1.5s cubic-bezier(0.22, 1, 0.36, 1) 1s, height 1.5s cubic-bezier(0.22, 1, 0.36, 1) 1s, opacity 0.8s ease 1.2s',
              filter: 'blur(35px)',
              opacity: showSoso ? 0.7 : 0,
            }}
          />

          {/* ── Fourth ultra-bright core - ONLY when Soso appears ──── */}
          <div
            className="absolute left-1/2 -translate-x-1/2 rounded-full pointer-events-none"
            style={{
              top: '24%',
              width: showSoso ? '200px' : '0px',
              height: showSoso ? '200px' : '0px',
              background: `radial-gradient(circle, ${t.lampAccent} 0%, ${t.lampAccent}CC 40%, transparent 70%)`,
              transition: 'width 1s cubic-bezier(0.22, 1, 0.36, 1) 1.3s, height 1s cubic-bezier(0.22, 1, 0.36, 1) 1.3s, opacity 0.6s ease 1.5s',
              filter: 'blur(20px)',
              opacity: showSoso ? 0.5 : 0,
            }}
          />

          {/* ── Light rays / god rays emanating from lamp ──────── */}
          <div
            className="absolute left-1/2 -translate-x-1/2 pointer-events-none"
            style={{
              top: '8%',
              width: isLampOn ? '1100px' : '0px',
              height: isLampOn ? '1100px' : '0px',
              background: `conic-gradient(from 0deg, transparent 0deg, ${t.lampAccent}20 15deg, transparent 30deg, ${t.lampAccent}15 45deg, transparent 60deg, ${t.lampAccent}20 90deg, transparent 120deg, ${t.lampAccent}15 135deg, transparent 150deg, ${t.lampAccent}20 180deg)`,
              transition: 'width 2s cubic-bezier(0.22, 1, 0.36, 1), height 2s cubic-bezier(0.22, 1, 0.36, 1), opacity 1.5s ease',
              filter: 'blur(90px)',
              opacity: showSoso ? 0.5 : 0.2,
              animation: 'rotateRays 20s linear infinite',
            }}
          />

          {/* ── Realistic volumetric light cone from shade ─────── */}
          <div
            className="absolute left-1/2 -translate-x-1/2 pointer-events-none"
            style={{
              top: '18%',
              left: '50%',
              transform: 'translateX(-50%)',
              width: isLampOn ? '300px' : '0px',
              height: isLampOn ? '500px' : '0px',
              background: `linear-gradient(180deg, ${t.lampAccent}40 0%, ${t.lampAccent}25 20%, ${t.lampAccent}15 40%, ${t.lampAccent}08 60%, transparent 100%)`,
              transition: 'width 2s cubic-bezier(0.22, 1, 0.36, 1), height 2s cubic-bezier(0.22, 1, 0.36, 1), opacity 1.8s ease',
              filter: 'blur(40px)',
              clipPath: 'polygon(15% 0%, 85% 0%, 95% 100%, 5% 100%)',
              opacity: showSoso ? 0.7 : 0.3,
            }}
          />

          {/* ── Dust particles ────────────────────────────────── */}
          <DustParticles visible={isLampOn} color={t.dustColor} />

          {/* ── Lamp + Soso column (centred) ──────────────────── */}
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            {/* Modern Lamp */}
            <div
              className="relative z-10 flex flex-col items-center"
              style={{
                transform: phase === 'lamp' ? 'translateY(0)' : phase === 'reveal' ? 'translateY(-20px)' : 'translateY(-40px)',
                opacity: phase === 'exit' ? 0 : 1,
                transition: 'transform 1.2s cubic-bezier(0.22, 1, 0.36, 1), opacity 1s ease',
              }}
            >
              <ElegantLampSVG
                glowing={isLampOn}
                base={t.lampBase}
                stem={t.lampStem}
                shade={t.lampShade}
                shadeInner={t.lampShadeInner}
                accent={t.lampAccent}
                bulbOn={t.bulbOn}
                bulbOff={t.bulbOff}
              />

              {/* Cone of light beneath the shade - MUCH BRIGHTER when Soso appears */}
              <div
                className="absolute pointer-events-none"
                style={{
                  top: '42%',
                  left: '50%',
                  transform: 'translateX(-50%)',
                  width: 0,
                  height: 0,
                  borderLeft: isLampOn ? '180px solid transparent' : '0px solid transparent',
                  borderRight: isLampOn ? '180px solid transparent' : '0px solid transparent',
                  borderTop: isLampOn ? `350px solid ${showSoso 
                    ? t.lightCone.replace('0.08', '0.35').replace('0.12', '0.4').replace('0.12', '0.4')
                    : t.lightCone}` : '0px solid transparent',
                  transition: 'all 1.8s cubic-bezier(0.22, 1, 0.36, 1)',
                  filter: 'blur(25px)',
                  opacity: showSoso ? 1 : 0.7,
                }}
              />

              {/* Intense light pool on floor - appears with Soso */}
              <div
                className="absolute pointer-events-none rounded-full"
                style={{
                  top: '72%',
                  left: '50%',
                  transform: 'translateX(-50%)',
                  width: showSoso ? '300px' : '0px',
                  height: showSoso ? '60px' : '0px',
                  background: `radial-gradient(ellipse, ${t.lampAccent}60 0%, ${t.lampAccent}30 40%, transparent 70%)`,
                  transition: 'width 1s cubic-bezier(0.22, 1, 0.36, 1) 1.2s, height 1s cubic-bezier(0.22, 1, 0.36, 1) 1.2s, opacity 0.8s ease 1.4s',
                  filter: 'blur(15px)',
                  opacity: showSoso ? 0.8 : 0,
                }}
              />

              {/* Volumetric light shafts from lamp */}
              <div
                className="absolute pointer-events-none"
                style={{
                  top: '40%',
                  left: '50%',
                  transform: 'translateX(-50%)',
                  width: showSoso ? '400px' : '0px',
                  height: showSoso ? '350px' : '0px',
                  background: `linear-gradient(180deg, ${t.lampAccent}40 0%, ${t.lampAccent}20 30%, ${t.lampAccent}10 60%, transparent 100%)`,
                  transition: 'width 1.5s cubic-bezier(0.22, 1, 0.36, 1) 1s, height 1.5s cubic-bezier(0.22, 1, 0.36, 1) 1s, opacity 1s ease 1.2s',
                  filter: 'blur(40px)',
                  opacity: showSoso ? 0.5 : 0,
                  clipPath: 'polygon(20% 0%, 80% 0%, 95% 100%, 5% 100%)',
                }}
              />
            </div>

            {/* Soso image — revealed after lamp */}
            <div
              className="relative z-10 -mt-8"
              style={{
                opacity: showSoso ? 1 : 0,
                transform: showSoso ? 'translateY(0) scale(1)' : 'translateY(40px) scale(0.8)',
                transition: 'opacity 1.2s ease, transform 1.2s cubic-bezier(0.22, 1, 0.36, 1)',
                filter: `drop-shadow(0 0 60px ${t.sosoGlow}) drop-shadow(0 0 100px ${t.sosoGlow}80)`,
              }}
            >
              <img
                src="/soso.svg"
                alt="Soso"
                className="w-[180px] sm:w-[220px] md:w-[250px]"
                style={{ 
                  filter: `drop-shadow(0 0 80px ${t.sosoGlow}) drop-shadow(0 0 150px ${t.sosoGlow}60)`,
                }}
                draggable={false}
              />
              {/* Glow ring under Soso - brighter */}
              <div
                className="absolute -bottom-4 left-1/2 -translate-x-1/2 w-[100%] h-[10px] rounded-full"
                style={{
                  background: `radial-gradient(ellipse, ${t.sosoGlow} 0%, ${t.sosoGlow}60 40%, transparent 70%)`,
                  filter: 'blur(8px)',
                  opacity: 0.9,
                }}
              />

              {/* Intense core glow under Soso */}
              <div
                className="absolute -bottom-8 left-1/2 -translate-x-1/2 w-[60%] h-[15px] rounded-full"
                style={{
                  background: `radial-gradient(ellipse, ${t.lampAccent} 0%, ${t.lampAccent}80 30%, transparent 70%)`,
                  filter: 'blur(12px)',
                  opacity: 0.7,
                }}
              />
            </div>

            {/* Name text — appears with Soso */}
            <div
              className="mt-6 text-center z-10"
              style={{
                opacity: showSoso ? 1 : 0,
                transform: showSoso ? 'translateY(0)' : 'translateY(20px)',
                transition: 'opacity 1.2s ease 0.4s, transform 1.2s ease 0.4s',
              }}
            >
              <h1
                className="text-4xl sm:text-5xl md:text-6xl font-bold tracking-[0.3em] text-white"
                style={{
                  fontFamily: "'JetBrains Mono', 'Courier New', monospace",
                  textShadow: `0 0 40px ${t.nameGlow}, 0 0 80px ${t.nameGlow}80`,
                }}
              >
                SOSO
              </h1>
              <p className="mt-3 text-sm sm:text-base max-w-xs leading-relaxed tracking-wide" style={{ color: 'rgba(255,255,255,0.7)' }}>
                Your curious robot companion
              </p>
            </div>
          </div>
        </>
      )}

      {/* ── Exit flash overlay ───────────────────────────── */}
      <div
        className="fixed inset-0 pointer-events-none z-50"
        style={{
          background: phase === 'exit' ? t.flash : 'transparent',
          opacity: phase === 'exit' ? 1 : 0,
          transition: 'opacity 0.8s ease',
        }}
      />

      {/* ── Keyframes ────────────────────────────────────── */}
      <style>{`
        @keyframes introFloat {
          0%   { transform: translateY(0) translateX(0); }
          50%  { transform: translateY(-20px) translateX(8px); }
          100% { transform: translateY(-40px) translateX(-5px); }
        }
        @keyframes introPulse {
          0%, 100% { opacity: 0.4; transform: scale(0.9); }
          50%      { opacity: 1;   transform: scale(1.1); }
        }
        @keyframes introPulseRing {
          0%   { transform: scale(1); opacity: 0.4; }
          50%  { transform: scale(1.3); opacity: 0.1; }
          100% { transform: scale(1.6); opacity: 0; }
        }
        @keyframes introShimmer {
          0%   { transform: translateX(-100%); }
          100% { transform: translateX(100%); }
        }
        @keyframes rotateRays {
          0%   { transform: rotate(0deg); }
          100% { transform: rotate(360deg); }
        }
      `}</style>
    </div>
  );
}