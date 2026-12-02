import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Grid, OrbitControls, Text, Line } from "@react-three/drei";
import * as THREE from "three";
import * as BufferGeometryUtils from "three/addons/utils/BufferGeometryUtils.js";
import type { OrbitControls as OrbitImpl } from "three-stdlib";
import { ErrorDetails } from "@/components/AppErrorBoundary";
import TokenPanel from "@/components/TokenPanel";
import { removeMapDiagnostic, setMapDiagnostic } from "@/components/map-diagnostics";
import {
  FEET_PER_CELL,
  MOCK_GRID,
  MOCK_TOKENS,
  loadPlayerRole,
  subscribeSceneData,
  type GridInfo,
  type MapFloor,
  type Token,
} from "@/lib/scene-data";
import type { WallSegment } from "@/lib/wall-geometry";

const STANDEE_H = 1.4;
const CARD_ASPECT = 256 / 360;

type LoadedArt = { url: string; texture: THREE.Texture; aspect: number };

function useCardTexture(token: Token) {
  const { name, color, textureUrl, textureKind } = token;
  const [loaded, setLoaded] = useState<LoadedArt | null>(null);
  const placeholder = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 360;
    const g = c.getContext("2d")!;
    g.fillStyle = "#f4ead5";
    g.fillRect(0, 0, 256, 360);
    g.fillStyle = color;
    g.beginPath();
    g.arc(128, 140, 90, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#f4ead5";
    g.font = "bold 110px serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(name.charAt(0), 128, 145);
    g.fillStyle = "#2b2118";
    g.font = "bold 34px serif";
    g.fillText(name.slice(0, 12), 128, 300);
    g.strokeStyle = "#2b2118";
    g.lineWidth = 8;
    g.strokeRect(4, 4, 248, 352);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, [name, color]);

  useEffect(() => () => placeholder.dispose(), [placeholder]);

  useEffect(() => {
    if (!textureUrl || !textureKind) return;
    const url = textureUrl;
    let cancelled = false;
    let ownedTexture: THREE.Texture | null = null;
    const disposeLoaded = () => {
      ownedTexture?.dispose();
      ownedTexture = null;
    };

    if (textureKind === "image") {
      const loader = new THREE.TextureLoader();
      loader.setCrossOrigin("anonymous");
      loader.load(url, (texture) => {
        if (cancelled) {
          texture.dispose();
          return;
        }
        texture.colorSpace = THREE.SRGBColorSpace;
        const img = texture.image as { width?: number; height?: number } | undefined;
        const aspect = img?.width && img?.height
          ? Math.min(1.6, Math.max(0.5, img.width / img.height))
          : CARD_ASPECT;
        ownedTexture = texture;
        setLoaded({ url, texture, aspect });
      });
      return () => {
        cancelled = true;
        disposeLoaded();
      };
    }

    // Capture one frame into a canvas; the video element is never played or rendered.
    const video = document.createElement("video");
    video.crossOrigin = "anonymous";
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    const captureFrame = () => {
      if (cancelled || video.videoWidth === 0 || video.videoHeight === 0) return;
      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const context = canvas.getContext("2d");
      if (!context) return;
      try {
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
      } catch {
        return;
      }
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      ownedTexture = texture;
      setLoaded({
        url,
        texture,
        aspect: Math.min(1.6, Math.max(0.5, canvas.width / canvas.height)),
      });
      video.pause();
      video.removeEventListener("loadeddata", captureFrame);
    };
    video.addEventListener("loadeddata", captureFrame);
    video.src = url;
    video.load();

    return () => {
      cancelled = true;
      video.removeEventListener("loadeddata", captureFrame);
      video.removeAttribute("src");
      video.load();
      disposeLoaded();
    };
  }, [textureUrl, textureKind]);

  const active = loaded?.url === textureUrl ? loaded : null;
  return { texture: active?.texture ?? placeholder, aspect: active?.aspect ?? CARD_ASPECT };
}

function Standee({ token, onSelect }: { token: Token; onSelect: (id: string) => void }) {
  const { texture, aspect } = useCardTexture(token);
  const w = STANDEE_H * aspect;
  const elevation = token.height / FEET_PER_CELL;
  const card = useRef<THREE.Group>(null);
  // Turn only the card around Y toward the camera; keep the last angle when looking straight down.
  useFrame(({ camera }) => {
    const dx = camera.position.x - token.x;
    const dz = camera.position.z - token.z;
    if (card.current && dx * dx + dz * dz > 0.01) card.current.rotation.y = Math.atan2(dx, dz);
  });
  return (
    <group
      position={[token.x, 0, token.z]}
      onClick={(event) => {
        if (event.delta > 6) return;
        event.stopPropagation();
        onSelect(token.id);
      }}
    >
      <mesh rotation-x={-Math.PI / 2} position-y={0.01}>
        <circleGeometry args={[0.35, 24]} />
        <meshBasicMaterial color="#000" transparent opacity={0.35} />
      </mesh>
      {token.height > 0 && <Line points={[[0, 0.01, 0], [0, elevation, 0]]} color="#2b2118" lineWidth={1.5} dashed dashSize={0.15} gapSize={0.08} />}
      <group ref={card} position-y={elevation + STANDEE_H / 2}>
        <mesh>
          <planeGeometry args={[w, STANDEE_H]} />
          <meshStandardMaterial map={texture} transparent alphaTest={0.1} side={THREE.DoubleSide} roughness={0.9} />
        </mesh>
        {token.height > 0 && (
          <Text position={[0, STANDEE_H / 2 + 0.2, 0]} fontSize={0.22} color="#2b2118" outlineWidth={0.02} outlineColor="#f4ead5">
            {`${token.height} ft`}
          </Text>
        )}
      </group>
    </group>
  );
}

const MAX_MAP_TEXTURE = 2048;
const MAP_MATERIAL = "MeshBasicMaterial";

/** Draw the image through a canvas so its longest side is at most `limit` px, then build the texture. */
function textureFromImage(img: HTMLImageElement, limit: number): THREE.Texture {
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  const ratio = Math.min(1, limit / Math.max(w, h, 1));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w * ratio));
  canvas.height = Math.max(1, Math.round(h * ratio));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas 2D context unavailable");
  context.drawImage(img, 0, 0, canvas.width, canvas.height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function MapFloorPlane({ map, y }: { map: MapFloor; y: number }) {
  const [texture, setTexture] = useState<THREE.Texture | null>(null);
  const gl = useThree((s) => s.gl);

  useEffect(() => {
    const maxTex = gl.capabilities.maxTextureSize;
    const limit = Math.min(MAX_MAP_TEXTURE, maxTex);
    setMapDiagnostic(map.id, { url: map.url, maxTextureSize: maxTex, loaded: false, material: MAP_MATERIAL, error: "", naturalSize: "—", textureSize: "—" });
    let cancelled = false;
    const loader = new THREE.ImageLoader();
    loader.setCrossOrigin("anonymous");
    loader.load(
      map.url,
      (img) => {
        if (cancelled) return;
        setMapDiagnostic(map.id, { naturalSize: `${img.naturalWidth} x ${img.naturalHeight}` });
        try {
          const finalTexture = textureFromImage(img, limit);
          const c = finalTexture.image as HTMLCanvasElement;
          setMapDiagnostic(map.id, { loaded: true, textureSize: `${c.width} x ${c.height}` });
          setTexture((prev) => { prev?.dispose(); return finalTexture; });
        } catch (error) {
          setMapDiagnostic(map.id, { error: `Canvas/texture error: ${error instanceof Error ? error.message : String(error)}` });
        }
      },
      undefined,
      (error) => {
        const msg = error instanceof Event ? `Image load failed (${error.type}); possibly CORS or network` : String(error);
        setMapDiagnostic(map.id, { error: msg });
        console.warn("Map image failed to load", map.url, error);
      },
    );
    const onLost = () => setMapDiagnostic(map.id, { error: "WebGL context lost" });
    gl.domElement.addEventListener("webglcontextlost", onLost);
    return () => {
      cancelled = true;
      gl.domElement.removeEventListener("webglcontextlost", onLost);
      removeMapDiagnostic(map.id);
      setTexture((prev) => { prev?.dispose(); return null; });
    };
  }, [map.url, map.id, gl]);

  return (
    <group position={[map.x, y, map.z]} rotation-y={-THREE.MathUtils.degToRad(map.rotationDeg)}>
      <group scale={[map.scaleX, 1, map.scaleY]}>
        <mesh position={[map.offsetX, 0, map.offsetZ]} rotation-x={-Math.PI / 2} renderOrder={10}>
          <planeGeometry args={[map.width, map.height]} />
          {texture ? (
            <meshBasicMaterial key="tex" map={texture} toneMapped={false} transparent side={THREE.DoubleSide} polygonOffset polygonOffsetFactor={-1} />
          ) : (
            <meshBasicMaterial key="plain" color="#cfc3a6" toneMapped={false} side={THREE.DoubleSide} />
          )}
        </mesh>
      </group>
    </group>
  );
}


function WallMeshes({
  segments,
  heightFeet,
  showWalls,
  showOutline,
  outlineY,
}: {
  segments: WallSegment[];
  heightFeet: number;
  showWalls: boolean;
  showOutline: boolean;
  outlineY: number;
}) {
  const geometry = useMemo(() => {
    if (!showWalls || heightFeet <= 0 || segments.length === 0) return null;
    const height = heightFeet / FEET_PER_CELL;
    const pieces = segments.map((segment) => {
      const dx = segment.end[0] - segment.start[0];
      const dz = segment.end[1] - segment.start[1];
      const length = Math.hypot(dx, dz);
      const piece = new THREE.BoxGeometry(length, height, 0.1);
      piece.rotateY(-Math.atan2(dz, dx));
      piece.translate(
        (segment.start[0] + segment.end[0]) / 2,
        0.025 + height / 2,
        (segment.start[1] + segment.end[1]) / 2,
      );
      return piece;
    });
    const merged = BufferGeometryUtils.mergeGeometries(pieces, false);
    pieces.forEach((piece) => piece.dispose());
    return merged;
  }, [segments, heightFeet, showWalls]);

  useEffect(() => () => geometry?.dispose(), [geometry]);

  return (
    <>
      {geometry && (
        <mesh geometry={geometry} frustumCulled>
          <meshBasicMaterial color="#77716a" toneMapped={false} />
        </mesh>
      )}
      {showOutline && segments.map((segment, index) => (
        <Line
          key={`${segment.id}-outline-${index}`}
          points={[[segment.start[0], outlineY, segment.start[1]], [segment.end[0], outlineY, segment.end[1]]]}
          color="#e53935"
          lineWidth={1.5}
        />
      ))}
    </>
  );
}

function CameraRig({
  topDown,
  controls,
  focusCenter,
  source,
}: {
  topDown: boolean;
  controls: React.RefObject<OrbitImpl | null>;
  focusCenter: [number, number, number];
  source: "owlbear" | "mock";
}) {
  const { camera } = useThree();
  const desiredTarget = useRef(new THREE.Vector3(...focusCenter));
  const desiredCamera = useRef(new THREE.Vector3());
  const animating = useRef(false);
  const framedLive = useRef(false);
  // A user gesture cancels the camera animation so touch orbiting is never pulled back.
  useEffect(() => {
    const c = controls.current;
    if (!c) return;
    const stop = () => { animating.current = false; };
    c.addEventListener("start", stop);
    return () => c.removeEventListener("start", stop);
  }, [controls]);

  useEffect(() => {
    const currentTarget = controls.current?.target ?? desiredTarget.current;
    if (source === "owlbear" && !framedLive.current) {
      framedLive.current = true;
      desiredTarget.current.set(...focusCenter);
    } else if (source === "mock") {
      framedLive.current = false;
      desiredTarget.current.set(...focusCenter);
    } else {
      desiredTarget.current.copy(currentTarget);
    }
    animating.current = true;
    const d = 14;
    const offset = topDown ? [0, d * 1.3, 0.001] : [0, d * Math.SQRT1_2, d * Math.SQRT1_2];
    desiredCamera.current.set(
      desiredTarget.current.x + (offset[0] ?? 0),
      desiredTarget.current.y + (offset[1] ?? 0),
      desiredTarget.current.z + (offset[2] ?? 0),
    );
  }, [topDown, source, focusCenter, controls]);

  useFrame((_, delta) => {
    const k = 1 - Math.exp(-6 * Math.min(delta, 0.05));
    if (!animating.current) return;
    controls.current?.target.lerp(desiredTarget.current, k);
    camera.position.lerp(desiredCamera.current, k);
    controls.current?.update();
    if (camera.position.distanceTo(desiredCamera.current) < 0.01) animating.current = false;
  });
  return null;
}

export default function StandeeScene() {
  const [tokens, setTokens] = useState<Token[]>(MOCK_TOKENS);
  const [maps, setMaps] = useState<MapFloor[]>([]);
  const [walls, setWalls] = useState<WallSegment[]>([]);
  const [wallItemCount, setWallItemCount] = useState(0);
  const [wallsEnabled, setWallsEnabled] = useState(true);
  const [wallHeightFeet, setWallHeightFeet] = useState(10);
  const [wallOutline, setWallOutline] = useState(false);
  const [grid, setGrid] = useState<GridInfo>(MOCK_GRID);
  const [source, setSource] = useState<"owlbear" | "mock">("mock");
  const [role, setRole] = useState<"GM" | "PLAYER">();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [demoReason, setDemoReason] = useState("waiting for Owlbear Rodeo");
  const [topDown, setTopDown] = useState(false);
  const [ready, setReady] = useState(false);
  const [initializationError, setInitializationError] = useState<unknown>(null);
  const controls = useRef<OrbitImpl | null>(null);

  useEffect(() => {
    return subscribeSceneData(
      (d) => {
        setTokens(d.tokens);
        setMaps(d.maps);
        setWalls(d.walls);
        setWallItemCount(d.wallItemCount);
        setGrid(d.grid);
        setSource(d.source);
        if (d.reason) setDemoReason(d.reason);
        setInitializationError(null);
      },
      (error) => setInitializationError(error),
    );
  }, []);

  useEffect(() => {
    let active = true;
    loadPlayerRole().then((nextRole) => {
      if (active) setRole(nextRole);
    }).catch((error: unknown) => {
      if (active) setInitializationError(error);
    });
    return () => { active = false; };
  }, []);

  const gridCenterX = grid.centerX ?? 0;
  const gridCenterZ = grid.centerZ ?? 0;
  const focusCenter = useMemo<[number, number, number]>(
    () => [gridCenterX, 0, gridCenterZ],
    [gridCenterX, gridCenterZ],
  );
  const gridY = maps.length > 0 ? 0.03 + maps.length * 0.002 : 0.005;
  const selectedToken = tokens.find((token) => token.id === selectedId);
  const chipLabel = source === "owlbear"
    ? `Live scene (${tokens.length} ${tokens.length === 1 ? "token" : "tokens"})`
    : `Demo tokens — ${initializationError !== null ? "Owlbear initialization failed" : demoReason}`;

  return (
    <div className="relative h-dvh w-full overflow-hidden bg-background" data-scene-ready={ready ? "" : undefined}>
      <Canvas className="touch-none select-none" camera={{ position: [0, 10, 10], fov: 45 }} onCreated={() => requestAnimationFrame(() => setReady(true))}>
        <color attach="background" args={["#e9e1cf"]} />
        <hemisphereLight args={["#fff8e7", "#8a7a5c", 1.2]} />
        <directionalLight position={[5, 10, 4]} intensity={1.4} />
        {maps.length === 0 ? (
          <mesh rotation-x={-Math.PI / 2} position={[gridCenterX, 0, gridCenterZ]}>
            <planeGeometry args={[grid.size, grid.size]} />
            <meshStandardMaterial color="#cfc3a6" roughness={1} />
          </mesh>
        ) : (
          maps.map((m, idx) => <MapFloorPlane key={m.id} map={m} y={0.02 + idx * 0.002} />)
        )}
        <Grid
          args={[grid.size, grid.size]}
          cellSize={grid.size / grid.divisions}
          sectionSize={5}
          cellColor="#7a6a4f"
          sectionColor="#3d3326"
          fadeDistance={Math.max(60, grid.size * 1.5)}
          position={[gridCenterX, gridY, gridCenterZ]}
        />
        {tokens.map((t) => <Standee key={t.id} token={t} onSelect={setSelectedId} />)}
        {role === "GM" && (
          <WallMeshes
            segments={walls}
            heightFeet={wallHeightFeet}
            showWalls={wallsEnabled}
            showOutline={wallOutline}
            outlineY={gridY + 0.015}
          />
        )}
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
          maxDistance={Math.max(40, grid.size * 1.5)}
          maxPolarAngle={Math.PI / 2.1}
          touches={{ ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN }}
        />
        <CameraRig topDown={topDown} controls={controls} focusCenter={focusCenter} source={source} />
      </Canvas>
      {initializationError !== null && <div className="absolute inset-x-0 top-16 z-10"><ErrorDetails error={initializationError} /></div>}
      <span className="pointer-events-none absolute left-[max(0.75rem,env(safe-area-inset-left))] top-[max(0.75rem,env(safe-area-inset-top))] rounded-md bg-card/80 px-2 py-1 text-xs text-muted-foreground">
        {chipLabel}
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
      {role === "GM" && (
        <section className="absolute bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-[max(0.75rem,env(safe-area-inset-left))] z-10 w-56 rounded-lg border border-border bg-card/95 p-3 text-xs text-card-foreground shadow-lg backdrop-blur">
          <div className="mb-2 flex items-center justify-between font-semibold">
            <span>Fog walls</span>
            <span className="text-muted-foreground">{wallItemCount} paths · {walls.length} segments</span>
          </div>
          <label className="mb-2 flex items-center justify-between gap-2">
            <span>Walls on/off</span>
            <input type="checkbox" checked={wallsEnabled} onChange={(event) => setWallsEnabled(event.target.checked)} className="h-4 w-4 accent-primary" />
          </label>
          <label className="mb-2 flex items-center justify-between gap-2">
            <span>Wall height</span>
            <span className="font-mono tabular-nums">{wallHeightFeet} ft</span>
          </label>
          <input
            aria-label="Wall height in feet"
            type="range"
            min="0"
            max="10"
            step="0.5"
            value={wallHeightFeet}
            onChange={(event) => setWallHeightFeet(Number(event.target.value))}
            className="mb-2 w-full accent-primary"
          />
          <label className="flex items-center justify-between gap-2">
            <span>Wall outline</span>
            <input type="checkbox" checked={wallOutline} onChange={(event) => setWallOutline(event.target.checked)} className="h-4 w-4 accent-primary" />
          </label>
        </section>
      )}
      {selectedToken && <TokenPanel token={selectedToken} role={role} onClose={() => setSelectedId(null)} />}
      {!selectedToken && <p className="pointer-events-none absolute bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 rounded-full bg-card/80 px-3 py-1 whitespace-nowrap text-[11px] text-muted-foreground sm:hidden">
        Drag to orbit · Pinch to zoom · Two fingers to pan
      </p>}
    </div>
  );
}
