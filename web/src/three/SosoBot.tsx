import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { RoundedBox } from '@react-three/drei';
import * as THREE from 'three';
import { botRuntime } from '@/lib/botRuntime';

/**
 * Soso's body.
 *
 * Modelled after the Neon2 artwork: a wide white helmet with a dark visor and
 * glowing cyan ring eyes, a chunky white torso with a cyan chest glyph, dark
 * joint hardware, and big white boots with cyan toe strips.
 *
 * Nothing in here reads React props — the animation reads `botRuntime`
 * directly, so the scene never re-renders while he moves.
 */

const HEAD_Y = 1.62;
const TORSO_Y = 1.09;
const HIP_Y = 0.8;
const SHOULDER_Y = 1.2;
const SHOULDER_X = 0.36;

/** How far he may wander from the middle of the stage, in world units. */
const STAGE_BAND = 1.05;
/** He may turn up to 40 degrees each way — an 80 degree arc in total. */
const MAX_TURN = 0.7;

function useSosoMaterials() {
  return useMemo(() => {
    const shell = new THREE.MeshStandardMaterial({
      color: '#eef5f9',
      roughness: 0.34,
      metalness: 0.05,
    });
    const shellShade = new THREE.MeshStandardMaterial({
      color: '#c6d6e0',
      roughness: 0.44,
      metalness: 0.05,
    });
    const shellPanel = new THREE.MeshStandardMaterial({
      color: '#dfe9ef',
      roughness: 0.4,
      metalness: 0.05,
    });
    const joint = new THREE.MeshStandardMaterial({
      color: '#141c24',
      roughness: 0.3,
      metalness: 0.65,
    });
    const visor = new THREE.MeshStandardMaterial({
      color: '#070c11',
      roughness: 0.14,
      metalness: 0.55,
    });
    // Self-lit so the neon always reads as saturated cyan/pink instead of
    // washing out to white under the key light.
    const neon = new THREE.MeshBasicMaterial({ color: '#2fe8ff', toneMapped: false });
    const neonPink = new THREE.MeshBasicMaterial({ color: '#ff5fb0', toneMapped: false });
    return { shell, shellShade, shellPanel, joint, visor, neon, neonPink };
  }, []);
}

type Materials = ReturnType<typeof useSosoMaterials>;

/** Additive halo used to fake bloom around the glowing parts. */
function Halo({
  color = '#22e6ff',
  size = 0.16,
  opacity = 0.3,
  z = 0,
}: {
  color?: string;
  size?: number;
  opacity?: number;
  z?: number;
}) {
  return (
    <mesh position={[0, 0, z]} renderOrder={2}>
      <circleGeometry args={[size, 20]} />
      <meshBasicMaterial
        color={color}
        transparent
        opacity={opacity}
        blending={THREE.AdditiveBlending}
        depthWrite={false}
      />
    </mesh>
  );
}

/* ------------------------------------------------------------------ */
/*  Head                                                               */
/* ------------------------------------------------------------------ */

function Eye({ x, materials }: { x: number; materials: Materials }) {
  const ref = useRef<THREE.Group>(null);

  useFrame((state) => {
    if (!ref.current) return;
    const pulse = 1 + Math.sin(state.clock.elapsedTime * 2.1 + x * 9) * 0.05;
    const pose = botRuntime.pose;
    const asleep = pose === 'sleep';
    const wide = pose === 'listen' || pose === 'scan' ? 1.15 : 1;
    const squint = pose === 'think' ? 0.72 : pose === 'speak' ? 0.9 : 1;
    ref.current.scale.set(pulse, (asleep ? 0.1 : wide * squint) * pulse, 1);
  });

  return (
    <group position={[x, -0.015, 0.435]}>
      <group ref={ref}>
        {/* glowing cyan ring, exactly like the artwork */}
        <mesh material={materials.neon}>
          <torusGeometry args={[0.074, 0.024, 10, 28]} />
        </mesh>
        <Halo size={0.16} opacity={0.1} z={-0.02} />
      </group>
    </group>
  );
}

function Head({ materials }: { materials: Materials }) {
  const headRef = useRef<THREE.Group>(null);
  const mouthRef = useRef<THREE.Mesh>(null);

  useFrame((state, delta) => {
    const head = headRef.current;
    if (!head) return;
    const t = state.clock.elapsedTime;
    const dt = Math.min(delta, 0.05);
    const pose = botRuntime.pose;

    let targetPitch = 0;
    let targetYaw = 0;
    let targetRoll = 0;

    if (pose === 'sleep') {
      targetPitch = 0.5;
      targetRoll = 0.1;
    } else if (pose === 'look') {
      targetPitch = -botRuntime.lookPitch;
      targetYaw = botRuntime.lookYaw;
    } else if (pose === 'think') {
      targetPitch = -0.14;
      targetYaw = 0.26;
      targetRoll = 0.22;
    } else if (pose === 'listen') {
      targetPitch = 0.1;
    } else if (pose === 'scan') {
      targetYaw = Math.sin(t * 1.15) * 0.55;
      targetPitch = Math.sin(t * 0.7) * 0.12;
    } else if (pose === 'speak') {
      targetPitch = Math.sin(t * 6) * 0.05;
    }

    // A glance is only his head — it works on top of whatever else he is
    // doing, so it never interrupts his work.
    if (pose !== 'sleep' && pose !== 'look') {
      targetYaw += botRuntime.lookYaw;
    }

    head.rotation.x = THREE.MathUtils.damp(head.rotation.x, targetPitch, 6, dt);
    head.rotation.y = THREE.MathUtils.damp(head.rotation.y, targetYaw, 6, dt);
    head.rotation.z = THREE.MathUtils.damp(head.rotation.z, targetRoll, 6, dt);
    head.position.y = HEAD_Y + (pose === 'idle' ? Math.sin(t * 1.7) * 0.012 : 0);

    if (mouthRef.current) {
      const pose = botRuntime.pose;
      let target = 0.9;

      if (pose === 'speak') {
        // His mouth moves with the words.
        target = 1 + Math.abs(Math.sin(t * 15)) * 2.4;
      } else if (pose === 'think') {
        target = 0.65;
      } else if (pose === 'listen') {
        target = 1.05;
      } else if (pose === 'scan') {
        // A small alert opening — he is looking for something.
        target = 1.7 + Math.sin(t * 4) * 0.35;
      } else if (pose === 'sleep') {
        target = 0.55;
      } else {
        target = 1 + Math.sin(t * 1.2) * 0.12;
      }

      mouthRef.current.scale.y = THREE.MathUtils.damp(mouthRef.current.scale.y, target, 20, dt);
    }
  });

  return (
    <group ref={headRef} position={[0, HEAD_Y, 0]}>
      {/* soft rounded helmet */}
      <RoundedBox args={[0.86, 0.76, 0.72]} radius={0.28} smoothness={8} material={materials.shell} />

      {/* dark face visor — sits proud of the helmet like the artwork */}
      <RoundedBox
        args={[0.66, 0.38, 0.18]}
        radius={0.16}
        smoothness={8}
        material={materials.visor}
        position={[0, -0.07, 0.33]}
      />

      {/* eyes */}
      <Eye x={-0.16} materials={materials} />
      <Eye x={0.16} materials={materials} />

      {/* pink cheeks at the visor edges */}
      <mesh position={[-0.288, -0.05, 0.4]} material={materials.neonPink}>
        <sphereGeometry args={[0.028, 10, 10]} />
      </mesh>
      <mesh position={[0.288, -0.05, 0.4]} material={materials.neonPink}>
        <sphereGeometry args={[0.028, 10, 10]} />
      </mesh>

      {/* mouth slot */}
      <mesh ref={mouthRef} position={[0, -0.185, 0.435]} scale={[1, 0.9, 1]}>
        <boxGeometry args={[0.095, 0.024, 0.03]} />
        <meshBasicMaterial color="#0b1720" />
      </mesh>

      {/* ear pods */}
      <mesh position={[-0.435, 0.0, -0.06]} rotation={[0, 0, Math.PI / 2]} material={materials.shellShade}>
        <cylinderGeometry args={[0.085, 0.085, 0.07, 16]} />
      </mesh>
      <mesh position={[0.435, 0.0, -0.06]} rotation={[0, 0, Math.PI / 2]} material={materials.shellShade}>
        <cylinderGeometry args={[0.085, 0.085, 0.07, 16]} />
      </mesh>
      <mesh position={[-0.465, 0.0, -0.06]} rotation={[0, 0, Math.PI / 2]} material={materials.joint}>
        <cylinderGeometry args={[0.042, 0.042, 0.03, 12]} />
      </mesh>
      <mesh position={[0.465, 0.0, -0.06]} rotation={[0, 0, Math.PI / 2]} material={materials.joint}>
        <cylinderGeometry args={[0.042, 0.042, 0.03, 12]} />
      </mesh>

      {/* neck ribs */}
      <mesh position={[0, -0.4, 0]} material={materials.joint}>
        <cylinderGeometry args={[0.1, 0.12, 0.14, 14]} />
      </mesh>
      <mesh position={[0, -0.35, 0]} rotation={[Math.PI / 2, 0, 0]} material={materials.joint}>
        <torusGeometry args={[0.115, 0.022, 6, 16]} />
      </mesh>
    </group>
  );
}

/* ------------------------------------------------------------------ */
/*  Torso                                                              */
/* ------------------------------------------------------------------ */

function Torso({ materials }: { materials: Materials }) {
  const emblemRef = useRef<THREE.Group>(null);

  useFrame((state) => {
    if (!emblemRef.current) return;
    const t = state.clock.elapsedTime;
    const breathe = 1 + Math.sin(t * (botRuntime.pose === 'sleep' ? 0.8 : 1.9)) * 0.025;
    emblemRef.current.scale.set(breathe, breathe, 1);
  });

  return (
    <group position={[0, TORSO_Y, 0]}>
      {/* chest */}
      <RoundedBox args={[0.58, 0.42, 0.42]} radius={0.16} smoothness={7} material={materials.shell} />
      {/* subtle panel edge so the chest reads as a plate */}
      <RoundedBox
        args={[0.4, 0.3, 0.04]}
        radius={0.04}
        smoothness={4}
        material={materials.shellPanel}
        position={[0, 0.02, 0.2]}
      />

      {/* cyan chest glyph — an open bracket with a stem, like the artwork */}
      <group ref={emblemRef} position={[0, 0.04, 0.225]}>

        <mesh material={materials.neon}>
          <boxGeometry args={[0.22, 0.028, 0.012]} />
        </mesh>
        <mesh material={materials.neon} position={[-0.096, -0.075, 0]}>
          <boxGeometry args={[0.028, 0.15, 0.012]} />
        </mesh>
        <mesh material={materials.neon} position={[0.096, -0.075, 0]}>
          <boxGeometry args={[0.028, 0.15, 0.012]} />
        </mesh>
        <mesh material={materials.neon} position={[0, -0.185, 0]}>
          <boxGeometry args={[0.03, 0.12, 0.012]} />
        </mesh>
        <Halo size={0.26} opacity={0.1} z={-0.01} />
      </group>
      {/* abdomen */}
      <RoundedBox
        args={[0.34, 0.16, 0.32]}
        radius={0.07}
        smoothness={5}
        material={materials.joint}
        position={[0, -0.26, 0]}
      />
      {/* hips */}
      <RoundedBox
        args={[0.44, 0.2, 0.34]}
        radius={0.09}
        smoothness={6}
        material={materials.shell}
        position={[0, -0.38, 0]}
      />
      {/* shoulders */}
      <mesh position={[-0.32, 0.13, 0]} material={materials.shell}>
        <sphereGeometry args={[0.115, 16, 14]} />
      </mesh>
      <mesh position={[0.32, 0.13, 0]} material={materials.shell}>
        <sphereGeometry args={[0.115, 16, 14]} />
      </mesh>
    </group>
  );
}

/* ------------------------------------------------------------------ */
/*  Arms                                                               */
/* ------------------------------------------------------------------ */

function Arm({ side, materials }: { side: 1 | -1; materials: Materials }) {
  const shoulderRef = useRef<THREE.Group>(null);
  const elbowRef = useRef<THREE.Group>(null);

  useFrame((_, delta) => {
    const shoulder = shoulderRef.current;
    const elbow = elbowRef.current;
    if (!shoulder || !elbow) return;
    const dt = Math.min(delta, 0.05);
    const pose = botRuntime.pose;
    const walking = pose === 'walk' && botRuntime.moveIntent !== 0;

    const swing = walking ? Math.sin(botRuntime.steps) * 0.5 * side : 0;
    const lying = pose === 'lie' || pose === 'sleep';

    let target = swing;
    if (!walking) {
      if (lying) target = -0.9;
      else if (pose === 'scan') target = -0.45;
      else if (pose === 'think') target = side * 0.55;
      else if (pose === 'speak') target = -0.25 + Math.sin(performance.now() / 220) * 0.12;
      else target = 0.08 * side;
    }

    shoulder.rotation.x = THREE.MathUtils.damp(shoulder.rotation.x, target, 9, dt);
    shoulder.rotation.z = THREE.MathUtils.damp(
      shoulder.rotation.z,
      lying ? side * 0.85 : side * 0.13,
      7,
      dt,
    );
    elbow.rotation.x = THREE.MathUtils.damp(elbow.rotation.x, Math.abs(target) * 0.45 + 0.12, 9, dt);
  });

  return (
    <group position={[side * SHOULDER_X, SHOULDER_Y, 0]}>
      <group ref={shoulderRef}>
        {/* upper arm */}
        <mesh position={[0, -0.16, 0]} material={materials.shell}>
          <capsuleGeometry args={[0.068, 0.2, 6, 12]} />
        </mesh>
        <group ref={elbowRef} position={[0, -0.31, 0]}>
          {/* elbow joint */}
          <mesh material={materials.joint}>
            <sphereGeometry args={[0.062, 12, 12]} />
          </mesh>
          {/* forearm */}
          <mesh position={[0, -0.14, 0]} material={materials.shell}>
            <capsuleGeometry args={[0.062, 0.19, 6, 12]} />
          </mesh>
          {/* wrist */}
          <mesh position={[0, -0.28, 0]} material={materials.joint}>
            <sphereGeometry args={[0.056, 12, 12]} />
          </mesh>
          {/* hand */}
          <mesh position={[0, -0.34, 0.01]} material={materials.joint}>
            <sphereGeometry args={[0.07, 12, 12]} />
          </mesh>
          {[-0.04, 0, 0.04].map((offset) => (
            <mesh
              key={offset}
              position={[offset, -0.4, 0.015]}
              rotation={[0.25, 0, 0]}
              material={materials.shell}
            >
              <capsuleGeometry args={[0.019, 0.07, 4, 8]} />
            </mesh>
          ))}
          <mesh
            position={[side * 0.06, -0.35, 0.02]}
            rotation={[0, 0, side * 0.8]}
            material={materials.shell}
          >
            <capsuleGeometry args={[0.019, 0.06, 4, 8]} />
          </mesh>
        </group>
      </group>
    </group>
  );
}

/* ------------------------------------------------------------------ */
/*  Legs                                                               */
/* ------------------------------------------------------------------ */

function Leg({ side, materials }: { side: 1 | -1; materials: Materials }) {
  const hipRef = useRef<THREE.Group>(null);
  const kneeRef = useRef<THREE.Group>(null);

  useFrame((_, delta) => {
    const hip = hipRef.current;
    const knee = kneeRef.current;
    if (!hip || !knee) return;
    const dt = Math.min(delta, 0.05);
    const pose = botRuntime.pose;
    const walking = pose === 'walk' && botRuntime.moveIntent !== 0;

    const swing = walking
      ? Math.sin(botRuntime.steps + (side === 1 ? 0 : Math.PI)) * 0.62
      : 0;
    const folded = pose === 'lie' || pose === 'sleep' ? 0.85 : 0;

    hip.rotation.x = THREE.MathUtils.damp(hip.rotation.x, swing + folded * 0.35, 11, dt);
    knee.rotation.x = THREE.MathUtils.damp(knee.rotation.x, Math.max(0, -swing * 0.9) + folded, 11, dt);
  });

  return (
    <group position={[side * 0.165, HIP_Y, 0]}>
      <group ref={hipRef}>
        {/* thigh */}
        <mesh position={[0, -0.14, 0]} material={materials.shell}>
          <capsuleGeometry args={[0.095, 0.2, 6, 12]} />
        </mesh>
        <group ref={kneeRef} position={[0, -0.3, 0]}>
          {/* knee joint */}
          <mesh material={materials.joint}>
            <sphereGeometry args={[0.082, 12, 12]} />
          </mesh>
          {/* shin */}
          <mesh position={[0, -0.13, 0]} material={materials.shell}>
            <capsuleGeometry args={[0.086, 0.18, 6, 12]} />
          </mesh>
          {/* boot */}
          <group position={[0, -0.32, 0.02]}>
            <RoundedBox
              args={[0.29, 0.17, 0.45]}
              radius={0.07}
              smoothness={5}
              material={materials.shell}
              position={[0, -0.08, 0.04]}
            />
            {/* sole */}
            <RoundedBox
              args={[0.27, 0.05, 0.42]}
              radius={0.02}
              smoothness={3}
              material={materials.joint}
              position={[0, -0.16, 0.04]}
            />
            {/* cyan toe strips */}
            {[-0.075, 0, 0.075].map((offset) => (
              <mesh key={offset} position={[offset, -0.11, 0.24]} material={materials.neon}>
                <boxGeometry args={[0.05, 0.05, 0.04]} />
              </mesh>
            ))}
            <Halo size={0.13} opacity={0.16} />
          </group>
        </group>
      </group>
    </group>
  );
}

/* ------------------------------------------------------------------ */
/*  The robot                                                          */
/* ------------------------------------------------------------------ */

export function SosoBot() {
  const materials = useSosoMaterials();
  const rootRef = useRef<THREE.Group>(null);
  const bodyRef = useRef<THREE.Group>(null);
  const xRef = useRef(0);
  const phaseRef = useRef(0);
  const target = useMemo(() => new THREE.Vector3(0, 1, 0), []);

  useFrame((state, delta) => {
    const root = rootRef.current;
    const body = bodyRef.current;
    if (!root || !body) return;

    const dt = Math.min(delta, 0.05);
    const t = state.clock.elapsedTime;
    const pose = botRuntime.pose;
    const intent = botRuntime.moveIntent;

    /* ---------------- walking ---------------- */
    if (intent !== 0) {
      xRef.current += intent * 1.15 * dt;
      phaseRef.current += dt * 6.4;
      botRuntime.steps = phaseRef.current;
    } else {
      phaseRef.current = THREE.MathUtils.damp(phaseRef.current, Math.round(phaseRef.current / Math.PI) * Math.PI, 6, dt);
      botRuntime.steps = phaseRef.current;
    }

    /* ---------------- keep him on the stage ---------------- */
    const camera = state.camera as THREE.PerspectiveCamera;
    camera.getWorldPosition(target);
    const distance = Math.hypot(target.x - 0, target.z);
    const halfHeight = Math.tan((camera.fov * Math.PI) / 360) * distance;
    const halfWidth = halfHeight * camera.aspect;
    // He stays in a band near the middle — never the whole screen.
    const limit = Math.max(0.5, Math.min(STAGE_BAND, halfWidth - 0.7));
    botRuntime.stageLimit = limit;
    if (xRef.current > limit) {
      xRef.current = limit;
      botRuntime.moveIntent = Math.min(0, botRuntime.moveIntent);
    } else if (xRef.current < -limit) {
      xRef.current = -limit;
      botRuntime.moveIntent = Math.max(0, botRuntime.moveIntent);
    }
    botRuntime.x = xRef.current;

    /* ---------------- facing ----------------
       He stays turned toward the camera like the artwork — a full 180° spin
       would hide his face the moment he walks the other way. Dragging him
       adds to that so you can look at any angle. */
    const walkingNow = pose === 'walk' && intent !== 0;
    const facingTarget = walkingNow
      ? (botRuntime.facing < 0 ? MAX_TURN : -MAX_TURN)
      : 0;
    root.rotation.y = THREE.MathUtils.damp(
      root.rotation.y,
      facingTarget + botRuntime.yawOffset,
      6,
      dt,
    );

    /* ---------------- standing vs lying ---------------- */
    const lying = pose === 'lie' || pose === 'sleep';
    root.rotation.x = THREE.MathUtils.damp(root.rotation.x, lying ? -Math.PI / 2 : 0, 4, dt);
    root.position.y = THREE.MathUtils.damp(root.position.y, lying ? 0.26 : 0, 4, dt);
    root.position.z = THREE.MathUtils.damp(root.position.z, lying ? -0.62 : 0, 4, dt);

    /* ---------------- body bob ---------------- */
    const walking = pose === 'walk' && intent !== 0;
    const bob = walking
      ? Math.abs(Math.sin(phaseRef.current)) * 0.045
      : Math.sin(t * 1.7) * 0.012;
    body.position.y = bob;
    body.rotation.z = THREE.MathUtils.damp(
      body.rotation.z,
      walking ? Math.sin(phaseRef.current) * 0.03 : 0,
      8,
      dt,
    );
    body.rotation.x = THREE.MathUtils.damp(body.rotation.x, walking ? 0.07 : 0, 8, dt);
  });

  return (
    <group ref={rootRef}>
      <group ref={bodyRef}>
        <Torso materials={materials} />
        <Head materials={materials} />
        <Arm side={1} materials={materials} />
        <Arm side={-1} materials={materials} />
        <Leg side={1} materials={materials} />
        <Leg side={-1} materials={materials} />
      </group>
    </group>
  );
}
