import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Grid, OrbitControls, Billboard, Text, Line } from "@react-three/drei";
import * as THREE from "three";
import type { OrbitControls as OrbitImpl } from "three-stdlib";
import { loadSceneData, MOCK_GRID, MOCK_TOKENS, type GridInfo, type Token } from "@/lib/scene-data";

const STANDEE_H = 1.4;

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
  useEffect(() => {
    const d = 14;
    target.current.set(...(topDown ? [0, d * 1.3, 0.001] : [0, d * Math.SQRT1_2, d * Math.SQRT1_2]) as [number, number, number]);
  }, [topDown]);
  useFrame((_, delta) => {
    const k = 1 - Math.exp(-6 * Math.min(delta, 0.05));
    if (camera.position.distanceTo(target.current) > 0.01) {
      camera.position.lerp(target.current, k);
      controls.current?.update();
    }
  });
  return null;
}

export default function StandeeScene() {
  const [tokens, setTokens] = useState<Token[]>(MOCK_TOKENS);
  const [grid, setGrid] = useState<GridInfo>(MOCK_GRID);
  const [source, setSource] = useState<"owlbear" | "mock">("mock");
  const [topDown, setTopDown] = useState(false);
  const [ready, setReady] = useState(false);
  const controls = useRef<OrbitImpl | null>(null);

  useEffect(() => {
    loadSceneData().then((d) => { setTokens(d.tokens); setGrid(d.grid); setSource(d.source); }).catch(() => {});
  }, []);

  return (
    <div className="relative h-screen w-full bg-background" data-scene-ready={ready ? "" : undefined}>
      <Canvas camera={{ position: [0, 10, 10], fov: 45 }} onCreated={() => requestAnimationFrame(() => setReady(true))}>
        <color attach="background" args={["#e9e1cf"]} />
        <hemisphereLight args={["#fff8e7", "#8a7a5c", 1.2]} />
        <directionalLight position={[5, 10, 4]} intensity={1.4} />
        <mesh rotation-x={-Math.PI / 2}>
          <planeGeometry args={[grid.size, grid.size]} />
          <meshStandardMaterial color="#cfc3a6" roughness={1} />
        </mesh>
        <Grid args={[grid.size, grid.size]} cellSize={grid.size / grid.divisions} sectionSize={5} cellColor="#7a6a4f" sectionColor="#3d3326" fadeDistance={60} position-y={0.005} />
        {tokens.map((t) => <Standee key={t.id} token={t} />)}
        <OrbitControls ref={controls} makeDefault maxPolarAngle={Math.PI / 2.1} />
        <CameraRig topDown={topDown} controls={controls} />
      </Canvas>
      <div className="absolute left-3 top-3 flex items-center gap-2">
        <button onClick={() => setTopDown((v) => !v)} className="rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground shadow-sm">
          {topDown ? "Tilt" : "Top-down"}
        </button>
        <span className="rounded-md bg-card/80 px-2 py-1 text-xs text-muted-foreground">
          {source === "owlbear" ? "Owlbear scene" : "Demo tokens"}
        </span>
      </div>
    </div>
  );
}
