import { memo, useMemo, useRef, useEffect, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Sparkles } from '@react-three/drei';
import * as THREE from 'three';
import { SosoBot } from './SosoBot';
import { botRuntime } from '@/lib/botRuntime';

/**
 * Keep Soso the right size for the screen he is on.
 *
 * A phone is narrow and tall, so the camera has to stand further back or he
 * fills the whole screen — and there is no room beside him for a photograph.
 */
function ResponsiveCamera() {
  const { camera, size } = useThree();

  useFrame(() => {
    const aspect = size.width / Math.max(1, size.height);
    // On a wide screen 5 units back frames him nicely. On a narrow one, pull
    // back so he still fits with room either side.
    const distance = aspect < 1 ? 7.4 : aspect < 1.5 ? 6.2 : 5;
    const targetY = aspect < 1 ? 1.05 : 1;

    camera.position.x = 0;
    camera.position.y = targetY;
    camera.position.z = distance;
    camera.lookAt(0, targetY, 0);
  });

  return null;
}

/**
 * Theme-aware color helper - reads CSS variables from document
 */
function getThemeColors(): {
  bg0: string;
  bg1: string;
  bg2: string;
  accent: string;
  accentSoft: string;
  accentDeep: string;
  pink: string;
  panel: string;
  panelBorder: string;
  panelBorderStrong: string;
  text: string;
  textDim: string;
  textFaint: string;
} {
  if (typeof document === 'undefined') {
    // Server-side defaults (cyan theme)
    return {
      bg0: '#03141d',
      bg1: '#062636',
      bg2: '#0a3a4f',
      accent: '#22e6ff',
      accentSoft: '#5ef0ff',
      accentDeep: '#0b7a94',
      pink: '#ff5fb0',
      panel: 'rgba(4, 27, 39, 0.74)',
      panelBorder: 'rgba(34, 230, 255, 0.16)',
      panelBorderStrong: 'rgba(34, 230, 255, 0.38)',
      text: '#d9f4ff',
      textDim: '#8fc0d3',
      textFaint: '#5b8ba0',
    };
  }

  const style = getComputedStyle(document.documentElement);
  return {
    bg0: style.getPropertyValue('--bg-0').trim() || '#03141d',
    bg1: style.getPropertyValue('--bg-1').trim() || '#062636',
    bg2: style.getPropertyValue('--bg-2').trim() || '#0a3a4f',
    accent: style.getPropertyValue('--accent').trim() || '#22e6ff',
    accentSoft: style.getPropertyValue('--accent-soft').trim() || '#5ef0ff',
    accentDeep: style.getPropertyValue('--accent-deep').trim() || '#0b7a94',
    pink: style.getPropertyValue('--pink').trim() || '#ff5fb0',
    panel: style.getPropertyValue('--panel').trim() || 'rgba(4, 27, 39, 0.74)',
    panelBorder: style.getPropertyValue('--panel-border').trim() || 'rgba(34, 230, 255, 0.16)',
    panelBorderStrong: style.getPropertyValue('--panel-border-strong').trim() || 'rgba(34, 230, 255, 0.38)',
    text: style.getPropertyValue('--text').trim() || '#d9f4ff',
    textDim: style.getPropertyValue('--text-dim').trim() || '#8fc0d3',
    textFaint: style.getPropertyValue('--text-faint').trim() || '#5b8ba0',
  };
}

/* ------------------------------------------------------------------ */
/*  Textures                                                           */
/* ------------------------------------------------------------------ */

function useGridTexture(accentColor: string): THREE.CanvasTexture {
  return useMemo(() => {
    const size = 512;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, size, size);
      // Use accent color for grid
      const accentRgb = hexToRgb(accentColor);
      const gridColor = accentRgb ? `rgba(${accentRgb.r}, ${accentRgb.g}, ${accentRgb.b}, 0.34)` : 'rgba(34, 230, 255, 0.34)';
      ctx.strokeStyle = gridColor;
      ctx.lineWidth = 2;
      const cells = 8;
      const step = size / cells;
      for (let i = 0; i <= cells; i += 1) {
        const p = i * step;
        ctx.beginPath();
        ctx.moveTo(p, 0);
        ctx.lineTo(p, size);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, p);
        ctx.lineTo(size, p);
        ctx.stroke();
      }
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(26, 26);
    texture.anisotropy = 4;
    return texture;
  }, [accentColor]);
}

function useShadowTexture(): THREE.CanvasTexture {
  return useMemo(() => {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
      gradient.addColorStop(0, 'rgba(0, 12, 20, 0.85)');
      gradient.addColorStop(0.45, 'rgba(0, 12, 20, 0.42)');
      gradient.addColorStop(1, 'rgba(0, 12, 20, 0)');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, size, size);
    }
    return new THREE.CanvasTexture(canvas);
  }, []);
}

function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  return result ? {
    r: parseInt(result[1], 16),
    g: parseInt(result[2], 16),
    b: parseInt(result[3], 16)
  } : null;
}

/* ------------------------------------------------------------------ */
/*  Floating neon dollar signs                                          */
/* ------------------------------------------------------------------ */

interface DollarSignProps {
  position: [number, number, number];
  scale?: number;
  speed?: number;
  tilt?: number;
  color: string;
}

function DollarSign({ position, scale = 1, speed = 1, tilt = 0, color }: DollarSignProps) {
  const ref = useRef<THREE.Group>(null);

  useFrame((state) => {
    if (!ref.current) return;
    const t = state.clock.elapsedTime;
    ref.current.position.y = position[1] + Math.sin(t * speed * 0.8 + position[0]) * 0.16;
    ref.current.rotation.y = t * 0.45 * speed + tilt;
    ref.current.rotation.z = Math.sin(t * 0.6 * speed + position[1]) * 0.22;
  });

  return (
    <group position={position} scale={scale}>
      <group ref={ref}>
        <mesh position={[0, 0.13, 0]} rotation={[0, 0, Math.PI * 0.85]}>
          <torusGeometry args={[0.13, 0.058, 10, 22, Math.PI * 1.35]} />
          <meshBasicMaterial color={color} toneMapped={false} />
        </mesh>
        <mesh position={[0, -0.13, 0]} rotation={[0, 0, -Math.PI * 0.15]}>
          <torusGeometry args={[0.13, 0.058, 10, 22, Math.PI * 1.35]} />
          <meshBasicMaterial color={color} toneMapped={false} />
        </mesh>
        <mesh>
          <cylinderGeometry args={[0.028, 0.028, 0.72, 8]} />
          <meshBasicMaterial color={color} toneMapped={false} />
        </mesh>
      </group>
    </group>
  );
}

/* ------------------------------------------------------------------ */
/*  Backdrop + floor                                                   */
/* ------------------------------------------------------------------ */

interface BackdropDiscProps {
  bg1: string;
  accent: string;
}

function BackdropDisc({ bg1, accent }: BackdropDiscProps) {
  const arcRef = useRef<THREE.Mesh>(null);

  useFrame((state) => {
    if (!arcRef.current) return;
    const material = arcRef.current.material as THREE.MeshBasicMaterial;
    material.opacity = 0.3 + Math.sin(state.clock.elapsedTime * 0.7) * 0.12;
  });

  return (
    <group position={[-4.4, 2.1, -11]}>
      <mesh>
        <circleGeometry args={[5.4, 48]} />
        <meshBasicMaterial color={bg1} />
      </mesh>
      <mesh ref={arcRef} position={[0, 0, 0.02]} rotation={[0, 0, Math.PI * 0.72]}>
        <torusGeometry args={[5.36, 0.04, 6, 90, Math.PI * 0.8]} />
        <meshBasicMaterial
          color={accent}
          transparent
          opacity={0.4}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </mesh>
    </group>
  );
}

interface FloorProps {
  grid: THREE.CanvasTexture;
  shadow: THREE.CanvasTexture;
  accent: string;
}

function Floor({ grid, shadow, accent }: FloorProps) {
  const shadowRef = useRef<THREE.Mesh>(null);

  useFrame(() => {
    if (shadowRef.current) shadowRef.current.position.x = botRuntime.x;
  });

  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]}>
        <planeGeometry args={[40, 40]} />
        <meshBasicMaterial map={grid} transparent opacity={0.16} depthWrite={false} />
      </mesh>

      {/* light pool under him */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.012, 0]}>
        <circleGeometry args={[1.15, 32]} />
        <meshBasicMaterial
          color={accent}
          transparent
          opacity={0.07}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </mesh>

      {/* soft contact shadow that follows him */}
      <mesh ref={shadowRef} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
        <planeGeometry args={[0.9, 0.9]} />
        <meshBasicMaterial map={shadow} transparent opacity={0.55} depthWrite={false} />
      </mesh>
    </group>
  );
}

/* ------------------------------------------------------------------ */
/*  Scene                                                              */
/* ------------------------------------------------------------------ */

interface SceneProps {
  colors: ReturnType<typeof getThemeColors>;
  grid: THREE.CanvasTexture;
  shadow: THREE.CanvasTexture;
}

function Scene({ colors, grid, shadow }: SceneProps) {
  return (
    <>
      <ambientLight intensity={0.42} color={colors.accentSoft} />
      <hemisphereLight args={[colors.accentSoft, colors.bg0, 0.5]} />
      <directionalLight position={[3.4, 5, 4.6]} intensity={1.35} color="#ffffff" />
      <directionalLight position={[-3.6, 2.2, -2.6]} intensity={0.95} color={colors.accent} />
      <pointLight position={[0, 0.3, 0.2]} intensity={3} distance={2.8} color={colors.accent} />

      <BackdropDisc bg1={colors.bg1} accent={colors.accent} />

      <DollarSign position={[-1.75, 2.15, -2.4]} scale={1.05} speed={0.8} tilt={0.4} color={colors.accent} />
      <DollarSign position={[2.5, 2.4, -2.8]} scale={0.85} speed={1.1} tilt={-0.6} color={colors.accent} />
      <DollarSign position={[3.05, 1.35, -1.6]} scale={0.62} speed={0.65} tilt={1.2} color={colors.accent} />
      <DollarSign position={[-2.65, 1.15, -3.2]} scale={0.5} speed={1.35} tilt={-0.3} color={colors.accent} />

      <SosoBot />

      <Sparkles count={28} scale={[9, 4.5, 7]} size={2.2} speed={0.26} color={colors.accentSoft} opacity={0.45} />

      <Floor grid={grid} shadow={shadow} accent={colors.accent} />
    </>
  );
}

interface BotStageProps {
  theme: 'cyan' | 'white';
}

export const BotStage = memo(function BotStage({ theme }: BotStageProps) {
  const dragRef = useRef<{ x: number; y: number; yaw: number } | null>(null);
  const [colors, setColors] = useState(() => getThemeColors());
  const [, forceUpdate] = useState(0);

  // Force re-render when theme changes by reading CSS variables
  useEffect(() => {
    const updateColors = () => {
      setColors(getThemeColors());
      forceUpdate(n => n + 1);
    };

    updateColors();

    // Listen for theme changes
    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (mutation.type === 'attributes' && mutation.attributeName === 'data-theme') {
          updateColors();
          break;
        }
      }
    });

    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

    return () => observer.disconnect();
  }, [theme]);

  const grid = useGridTexture(colors.accent);
  const shadow = useShadowTexture();

  // Expose the runtime so the drag can be inspected while tuning.
  if (typeof window !== 'undefined') {
    (window as unknown as { __soso?: typeof botRuntime }).__soso = botRuntime;
  }

  /**
   * Drag him round to look at him from any angle — front, back, both sides.
   * His own walking is separate and automatic.
   */
  const onPointerDown = (event: React.PointerEvent) => {
    const target = event.target as HTMLElement;
    try {
      target.setPointerCapture?.(event.pointerId);
    } catch {
      /* not capturable */
    }
    dragRef.current = { x: event.clientX, y: event.clientY, yaw: botRuntime.yawOffset };
  };

  const onPointerMove = (event: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    botRuntime.yawOffset = drag.yaw + dx * 0.009;
    botRuntime.lookPitch = Math.max(-0.6, Math.min(0.6, -dy * 0.006));
  };

  const endDrag = (event: React.PointerEvent) => {
    dragRef.current = null;
    const target = event.target as HTMLElement;
    try {
      target.releasePointerCapture?.(event.pointerId);
    } catch {
      /* already released */
    }
  };

  return (
    <div
      className="absolute inset-0 cursor-grab active:cursor-grabbing select-none"
      style={{ touchAction: 'none' }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onPointerLeave={endDrag}
    >
      <Canvas
        dpr={[1, 1.5]}
        camera={{ position: [0, 1, 5], fov: 30 }}
        gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
        frameloop="always"
        onCreated={({ camera }) => {
          // R3F aims at the origin by default — aim at Soso's chest instead so
          // his whole body (and head) stay in frame.
          camera.lookAt(0, 1, 0);
        }}
      >
        <fog attach="fog" args={[colors.bg0, 9, 30]} />
        <ResponsiveCamera />
        <Scene colors={colors} grid={grid} shadow={shadow} />
      </Canvas>
    </div>
  );
});