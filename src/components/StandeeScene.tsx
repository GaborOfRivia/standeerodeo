import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Grid, OrbitControls, Billboard, Text, Line } from "@react-three/drei";
import * as THREE from "three";
import type { OrbitControls as OrbitImpl } from "three-stdlib";
import { ErrorDetails } from "@/components/AppErrorBoundary";
import { loadSceneData, MOCK_GRID, MOCK_TOKENS, type GridInfo, type Token } from "@/lib/scene-data";

const STANDEE_H = 1.4;
const ORIGIN = new THREE.Vector3();

function useCardTexture(token: Token) {
  return useMemo(() => {
    const c = document.createElement("canvas");
    c.width = 256; c.height = 360;
    const g = c.getContext("2d")!;
    g.fillStyle = "#f4ead5"; g.fillRect(0, 0, 256, 360);
    g.fillStyle = token.color; g.beginPath(); g.arc(128, 140, 90, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#f4ead5"; g.font = "bold 110px serif"; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(token.name.charAt(0), 128, 145);
    g.fillStyle = "#2b2118"; g.font = "bold 34px serif"; g.fillText(token.name.slice(0, 12), 128, 300);
    g.strokeStyle = "#2b2118"; g.lineWidth = 8; g.strokeRect(4, 4, 248, 352);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    if (token.image) new THREE.TextureLoader().load(token.image, (img) => { (t as THREE.Texture).image = img.image; t.needsUpdate = true; });
    return t;
  }, [token]);
}

function Standee({ token }: { token: Token }) {
  const tex = useCardTexture(token);
  const w = STANDEE_H * (256 / 360);
  return (
    <group position={[token.x, 0, token.z]}>
      <mesh rotation-x={-Math.PI / 2} position-y={0.01}>
        <circleGeometry args={[0.35, 24]} />
        <meshBasicMaterial color="#000" transparent opacity={0.35} />
      </mesh>
      {token.height > 0 && <Line points={[[0, 0.01, 0], [0, token.height, 0]]} color="#2b2118" lineWidth={1.5} dashed dashSize={0.15} gapSize={0.08} />}
      <Billboard position-y={token.height + STANDEE_H / 2} lockX lockZ>
        <mesh>
          <planeGeometry args={[w, STANDEE_H]} />
          <meshStandardMaterial map={tex} side={THREE.DoubleSide} roughness={0.9} />
        </mesh>
        {token.height > 0 && (
          <Text position={[0, STANDEE_H / 2 + 0.2, 0]} fontSize={0.22} color="#2b2118" outlineWidth={0.02} outlineColor="#f4ead5">
            {`${token.height} ft`}
          </Text>
        )}
      </Billboard>
    </group>
  );
}

function CameraRig({ topDown, controls }: { topDown: boolean; controls: React.RefObject<OrbitImpl | null> }) {
  const { camera } = useThree();
  const target = useRef(new THREE.Vector3());
  const animating = useRef(false);
  // A user gesture cancels the camera animation so touch orbiting is never pulled back.
  useEffect(() => {
    const c = controls.current;
    if (!c) return;
    const stop = () => { animating.current = false; };
    c.addEventListener("start", stop);
    return () => c.removeEventListener("start", stop);
  }, [controls]);
  useEffect(() => {
    animating.current = true;
    const d = 14;
    target.current.set(...(topDown ? [0, d * 1.3, 0.001] : [0, d * Math.SQRT1_2, d * Math.SQRT1_2]) as [number, number, number]);
  }, [topDown]);
  useFrame((_, delta) => {
    const k = 1 - Math.exp(-6 * Math.min(delta, 0.05));
    if (!animating.current) return;
    controls.current?.target.lerp(ORIGIN, k);
    camera.position.lerp(target.current, k);
    controls.current?.update();
    if (camera.position.distanceTo(target.current) < 0.01) animating.current = false;
  });
  return null;
}

export default function StandeeScene() {
  const [tokens, setTokens] = useState<Token[]>(MOCK_TOKENS);
  const [grid, setGrid] = useState<GridInfo>(MOCK_GRID);
  const [source, setSource] = useState<"owlbear" | "mock">("mock");
  const [topDown, setTopDown] = useState(false);
  const [ready, setReady] = useState(false);
  const [initializationError, setInitializationError] = useState<unknown>(null);
  const controls = useRef<OrbitImpl | null>(null);

  useEffect(() => {
    let active = true;
    const initialize = async () => {
      try {
        const d = await loadSceneData();
        if (!active) return;
        setTokens(d.tokens); setGrid(d.grid); setSource(d.source);
      } catch (error) {
        if (active) setInitializationError(error);
      }
    };
    void initialize();
    return () => { active = false; };
  }, []);

  return (
    <div className="relative h-dvh w-full overflow-hidden bg-background" data-scene-ready={ready ? "" : undefined}>
      <Canvas className="touch-none select-none" camera={{ position: [0, 10, 10], fov: 45 }} onCreated={() => requestAnimationFrame(() => setReady(true))}>
        <color attach="background" args={["#e9e1cf"]} />
        <hemisphereLight args={["#fff8e7", "#8a7a5c", 1.2]} />
        <directionalLight position={[5, 10, 4]} intensity={1.4} />
        <mesh rotation-x={-Math.PI / 2}>
          <planeGeometry args={[grid.size, grid.size]} />
          <meshStandardMaterial color="#cfc3a6" roughness={1} />
        </mesh>
        <Grid args={[grid.size, grid.size]} cellSize={grid.size / grid.divisions} sectionSize={5} cellColor="#7a6a4f" sectionColor="#3d3326" fadeDistance={60} position-y={0.005} />
        {tokens.map((t) => <Standee key={t.id} token={t} />)}
        <OrbitControls
          ref={controls}
          makeDefault
          enableDamping
          dampingFactor={0.12}
          rotateSpeed={0.7}
          zoomSpeed={0.9}
          panSpeed={0.8}
          screenSpacePanning={false}
          minDistance={4}
          maxDistance={40}
          maxPolarAngle={Math.PI / 2.1}
          touches={{ ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN }}
        />
        <CameraRig topDown={topDown} controls={controls} />
      </Canvas>
      {initializationError !== null && <div className="absolute inset-x-0 top-16 z-10"><ErrorDetails error={initializationError} /></div>}
      <span className="pointer-events-none absolute left-[max(0.75rem,env(safe-area-inset-left))] top-[max(0.75rem,env(safe-area-inset-top))] rounded-md bg-card/80 px-2 py-1 text-xs text-muted-foreground">
        {source === "owlbear" ? "Owlbear scene" : "Demo tokens"}
      </span>
      <button
        type="button"
        onClick={() => setTopDown((v) => !v)}
        aria-label={topDown ? "Tilt" : "Top-down"}
        aria-pressed={topDown}
        className="absolute right-[max(0.75rem,env(safe-area-inset-right))] top-[max(0.75rem,env(safe-area-inset-top))] flex h-11 items-center gap-1.5 rounded-full bg-primary px-3 text-xs font-medium text-primary-foreground shadow-md active:scale-95 transition-transform touch-manipulation"
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          {topDown ? <path d="M3 17l9-5 9 5M3 12l9-5 9 5" /> : <><rect x="4" y="4" width="16" height="16" rx="2" /><path d="M4 12h16M12 4v16" /></>}
        </svg>
        <span className="hidden sm:inline">{topDown ? "Tilt" : "Top-down"}</span>
      </button>
      <p className="pointer-events-none absolute bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 rounded-full bg-card/80 px-3 py-1 whitespace-nowrap text-[11px] text-muted-foreground sm:hidden">
        Drag to orbit · Pinch to zoom · Two fingers to pan
      </p>
    </div>
  );
}
