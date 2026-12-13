import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Grid, OrbitControls, Text, Line } from "@react-three/drei";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { OrbitControls as OrbitImpl } from "three-stdlib";
import { ErrorDetails } from "@/components/AppErrorBoundary";
import { Button } from "@/components/ui/button";
import RulerToolbar from "@/components/RulerToolbar";
import TokenPanel from "@/components/TokenPanel";
import ModelProp from "@/components/ModelProp";
import WallCustomizationPanel from "@/components/WallCustomizationPanel";
import MapPropDetectionPanel from "@/components/MapPropDetectionPanel";
import { useSharedRuler } from "@/hooks/useSharedRuler";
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
  type WallSegment,
} from "@/lib/scene-data";
import { loadSceneTexture } from "@/lib/texture-loader";
import { cutawayBlend, smoothCutaway, WALL_CUTAWAY } from "@/lib/wall-cutaway";
import OBR, { obrReady } from "@/lib/obr-sdk";
import {
  DEFAULT_WALL_APPEARANCE,
  WALL_DEFAULTS_KEY,
  PHYSICAL_WALL_HEIGHT_KEY,
  DEFAULT_PHYSICAL_WALL_HEIGHT_FT,
  parsePhysicalWallHeight,
  parseWallAppearance,
  resolveWallAppearance,
  type WallAppearance,
} from "@/lib/wall-customization";
import { findAffectedTokens } from "@/lib/aoe-targets";
import { getLineOfEffectStatuses } from "@/lib/aoe-line-of-effect";
import {
  addMapProp,
  createManualMapProp,
  getMapPropPosition,
  type MapProp,
  type MapPropPlacementConfig,
} from "@/lib/map-props";
import { buildRulerLayout, type RulerMeasurement, type RulerShape } from "@/lib/ruler-geometry";
import {
  buildVisibilityPolygons,
  clipSegmentsToVisibility,
  isPointVisible,
  type VisionPolygon,
} from "@/lib/player-vision";

const STANDEE_H = 1.4;
const CARD_ASPECT = 256 / 360;

function useThrottledValue<T>(value: T, intervalMs: number): T {
  const [throttled, setThrottled] = useState(value);
  const lastUpdate = useRef(0);
  useEffect(() => {
    const now = Date.now();
    const remaining = intervalMs - (now - lastUpdate.current);
    if (remaining <= 0) {
      lastUpdate.current = now;
      setThrottled(value);
      return;
    }
    const timeout = window.setTimeout(() => {
      lastUpdate.current = Date.now();
      setThrottled(value);
    }, remaining);
    return () => window.clearTimeout(timeout);
  }, [value, intervalMs]);
  return throttled;
}

type LoadedArt = { url: string; texture: THREE.Texture; aspect: number };
type CameraFocusRequest = { sequence: number; target: [number, number, number] };

function createContactShadowTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const context = canvas.getContext("2d");
  if (!context) return null;

  const gradient = context.createRadialGradient(64, 64, 4, 64, 64, 64);
  gradient.addColorStop(0, "rgba(0, 0, 0, 0.3)");
  gradient.addColorStop(0.45, "rgba(0, 0, 0, 0.14)");
  gradient.addColorStop(1, "rgba(0, 0, 0, 0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 128, 128);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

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
      const cancel = loadSceneTexture(url, (result) => {
        if (cancelled) {
          result.texture.dispose();
          return;
        }
        ownedTexture = result.texture;
        setLoaded({
          url,
          texture: result.texture,
          aspect: Math.min(1.6, Math.max(0.5, result.width / result.height)),
        });
      });
      return () => {
        cancelled = true;
        cancel();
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

function Standee({
  token,
  shadowY,
  contactShadow,
  interactive,
  affectedColor,
  affectedLabel,
  onSelect,
}: {
  token: Token;
  affectedColor?: string | undefined;
  affectedLabel?: "cover" | "blocked" | undefined;
  shadowY: number;
  contactShadow: THREE.Texture | null;
  interactive: boolean;
  onSelect: (id: string) => void;
}) {
  const { texture, aspect } = useCardTexture(token);
  const ringRadius = (token.sizeCells && token.sizeCells > 0 ? token.sizeCells : 1) / 2;
  const standeeScale = token.standeeScale ?? 1;
  const standeeHeight = STANDEE_H * standeeScale;
  const w = STANDEE_H * aspect * standeeScale;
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
        if (!interactive) return;
        if (event.delta > 6) return;
        event.stopPropagation();
        onSelect(token.id);
      }}
    >
      {contactShadow && (
        <mesh rotation-x={-Math.PI / 2} position-y={shadowY} scale={[1.25, 0.8, 1]}>
          <circleGeometry args={[0.45, 32]} />
          <meshBasicMaterial
            map={contactShadow}
            transparent
            depthWrite={false}
            toneMapped={false}
          />
        </mesh>
      )}
      {affectedColor && (
        <mesh rotation-x={-Math.PI / 2} position-y={shadowY + 0.004} renderOrder={12}>
          <ringGeometry args={[ringRadius * 0.82, ringRadius, 40]} />
          <meshBasicMaterial
            color={affectedColor}
            transparent
            opacity={0.9}
            depthWrite={false}
            toneMapped={false}
          />
        </mesh>
      )}
      {affectedLabel && (
        <Text
          rotation-x={-Math.PI / 2}
          position={[0, shadowY + 0.015, -ringRadius - 0.16]}
          fontSize={0.14}
          color={affectedColor ?? "#6b7280"}
          outlineWidth={0.015}
          outlineColor="#ffffff"
          anchorX="center"
          anchorY="middle"
        >
          {affectedLabel}
        </Text>
      )}
      {token.height > 0 && (
        <Line
          points={[
            [0, shadowY, 0],
            [0, elevation, 0],
          ]}
          color="#2b2118"
          lineWidth={1.5}
          dashed
          dashSize={0.15}
          gapSize={0.08}
        />
      )}
      <group ref={card} position-y={elevation + standeeHeight / 2}>
        <mesh>
          <planeGeometry args={[w, standeeHeight]} />
          <meshStandardMaterial
            key={texture.uuid}
            map={texture}
            emissive="#ffffff"
            emissiveMap={texture}
            emissiveIntensity={0.2}
            transparent
            alphaTest={0.1}
            side={THREE.DoubleSide}
            roughness={0.9}
          />
        </mesh>
        {token.height > 0 && (
          <Text
            position={[0, standeeHeight / 2 + 0.2 * standeeScale, 0]}
            fontSize={0.22 * standeeScale}
            color="#2b2118"
            outlineWidth={0.02 * standeeScale}
            outlineColor="#f4ead5"
          >
            {`${token.height} ft`}
          </Text>
        )}
      </group>
    </group>
  );
}

const RULER_COLORS: Record<RulerShape, string> = {
  cone: "#f97316",
  line: "#eab308",
  cube: "#3b82f6",
  cylinder: "#a855f7",
  emanation: "#10b981",
  sphere: "#06b6d4",
};

function RulerPreview({ measurement }: { measurement: RulerMeasurement }) {
  const layout = useMemo(() => buildRulerLayout(measurement), [measurement]);
  const footprintShape = useMemo(() => {
    if (!layout || layout.footprint.length < 3) return null;
    const shape = new THREE.Shape();
    const [firstX, firstZ] = layout.footprint[0]!;
    shape.moveTo(firstX, -firstZ);
    for (const [x, z] of layout.footprint.slice(1)) shape.lineTo(x, -z);
    shape.closePath();
    return shape;
  }, [layout]);
  const footprintGeometry = useMemo(() => {
    return footprintShape ? new THREE.ShapeGeometry(footprintShape) : null;
  }, [footprintShape]);
  const footprintOutline = useMemo(
    () => (footprintGeometry ? new THREE.EdgesGeometry(footprintGeometry) : null),
    [footprintGeometry],
  );
  const volumeGeometry = useMemo(() => {
    if (!layout) return null;
    if (layout.shape === "cube" && footprintShape) {
      return new THREE.ExtrudeGeometry(footprintShape, {
        depth: layout.heightCells,
        steps: 1,
        bevelEnabled: false,
      });
    }
    if (layout.shape === "cylinder") {
      return new THREE.CylinderGeometry(
        layout.radiusCells,
        layout.radiusCells,
        layout.heightCells,
        32,
        1,
        true,
      );
    }
    if (layout.shape === "sphere" || layout.shape === "emanation") {
      return new THREE.SphereGeometry(layout.radiusCells, 24, 16);
    }
    return null;
  }, [footprintShape, layout]);
  const volumeOutline = useMemo(
    () => (volumeGeometry ? new THREE.EdgesGeometry(volumeGeometry, 1) : null),
    [volumeGeometry],
  );

  useEffect(
    () => () => {
      footprintGeometry?.dispose();
      footprintOutline?.dispose();
      volumeGeometry?.dispose();
      volumeOutline?.dispose();
    },
    [footprintGeometry, footprintOutline, volumeGeometry, volumeOutline],
  );

  if (!layout) return null;
  const color = RULER_COLORS[layout.shape];
  const isCube = layout.shape === "cube";
  const isSphere = layout.shape === "sphere";
  const isEmanation = layout.shape === "emanation";
  const isCylinder = layout.shape === "cylinder";
  const volumeCenterY = isCube
    ? 0
    : isCylinder
      ? layout.heightCells / 2
      : isSphere
        ? 0
        : layout.radiusCells;

  return (
    <group position={[measurement.start.x, 0.02, measurement.start.z]} renderOrder={10}>
      {footprintGeometry && !isCube && (
        <mesh geometry={footprintGeometry} rotation-x={-Math.PI / 2} renderOrder={10}>
          <meshBasicMaterial
            color={color}
            transparent
            opacity={0.22}
            depthWrite={false}
            side={THREE.DoubleSide}
          />
        </mesh>
      )}
      {footprintOutline && !isCube && (
        <lineSegments geometry={footprintOutline} rotation-x={-Math.PI / 2} renderOrder={11}>
          <lineBasicMaterial color={color} depthTest={false} />
        </lineSegments>
      )}
      {volumeGeometry && (
        <mesh
          geometry={volumeGeometry}
          position-y={volumeCenterY}
          rotation-x={isCube ? -Math.PI / 2 : 0}
          renderOrder={10}
        >
          <meshBasicMaterial
            color={color}
            transparent
            opacity={isEmanation ? 0.38 : 0.16}
            wireframe={isEmanation}
            depthWrite={false}
            side={THREE.DoubleSide}
          />
        </mesh>
      )}
      {volumeOutline && (
        <lineSegments
          geometry={volumeOutline}
          position-y={volumeCenterY}
          rotation-x={isCube ? -Math.PI / 2 : 0}
          renderOrder={11}
        >
          <lineBasicMaterial
            color={color}
            transparent
            opacity={isSphere || isCylinder ? 0.8 : 0}
            depthTest={false}
          />
        </lineSegments>
      )}
      {isEmanation && (
        <mesh position-y={0.06}>
          <sphereGeometry args={[0.08, 8, 6]} />
          <meshBasicMaterial color={color} />
        </mesh>
      )}
      <Text
        position={layout.labelPosition}
        fontSize={0.22}
        color={color}
        outlineWidth={0.015}
        outlineColor="#ffffff"
        anchorX="center"
        anchorY="middle"
      >
        {layout.label}
      </Text>
    </group>
  );
}

function RulerSurface({
  activeShape,
  ruler,
  preserveRulerHeight,
  grid,
  cylinderHeightFt,
  onChange,
}: {
  activeShape: RulerShape | null;
  ruler: RulerMeasurement | null;
  preserveRulerHeight: boolean;
  grid: GridInfo;
  cylinderHeightFt: number;
  onChange: (measurement: RulerMeasurement) => void;
}) {
  const drawing = useRef(false);
  const dragStart = useRef<RulerMeasurement["start"] | null>(null);
  useEffect(() => {
    drawing.current = false;
    dragStart.current = null;
  }, [activeShape]);

  const updateAt = (event: { point: THREE.Vector3 }, start?: RulerMeasurement["start"]) => {
    if (!activeShape) return;
    const point = { x: event.point.x, z: event.point.z };
    const origin = start ?? point;
    onChange({
      shape: activeShape,
      start: origin,
      end: point,
      cylinderHeightFt,
    });
  };

  return (
    <>
      {ruler && (
        <RulerPreview measurement={preserveRulerHeight ? ruler : { ...ruler, cylinderHeightFt }} />
      )}
      {activeShape && (
        <mesh
          position={[grid.centerX ?? 0, 0.02, grid.centerZ ?? 0]}
          rotation-x={-Math.PI / 2}
          onPointerDown={(event) => {
            event.stopPropagation();
            drawing.current = true;
            dragStart.current = { x: event.point.x, z: event.point.z };
            const target = event.target;
            if (
              target &&
              "setPointerCapture" in target &&
              typeof target.setPointerCapture === "function"
            ) {
              target.setPointerCapture(event.pointerId);
            }
            updateAt(event);
          }}
          onPointerMove={(event) => {
            if (!drawing.current || !dragStart.current) return;
            event.stopPropagation();
            updateAt(event, dragStart.current);
          }}
          onPointerUp={(event) => {
            if (!drawing.current || !dragStart.current) return;
            event.stopPropagation();
            updateAt(event, dragStart.current);
            drawing.current = false;
            dragStart.current = null;
            const target = event.target;
            if (
              target &&
              "releasePointerCapture" in target &&
              typeof target.releasePointerCapture === "function"
            ) {
              target.releasePointerCapture(event.pointerId);
            }
          }}
          onPointerCancel={(event) => {
            drawing.current = false;
            dragStart.current = null;
            const target = event.target;
            if (
              target &&
              "releasePointerCapture" in target &&
              typeof target.releasePointerCapture === "function"
            ) {
              target.releasePointerCapture(event.pointerId);
            }
          }}
        >
          <planeGeometry args={[grid.size * 3, grid.size * 3]} />
          <meshBasicMaterial transparent opacity={0} colorWrite={false} depthWrite={false} />
        </mesh>
      )}
    </>
  );
}

function createVisionMaskTexture(grid: GridInfo, polygons: VisionPolygon[]): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 1024;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Unable to create player vision mask canvas context");

  context.fillStyle = "#000";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.globalCompositeOperation = "destination-out";
  const centerX = grid.centerX ?? 0;
  const centerZ = grid.centerZ ?? 0;
  for (const polygon of polygons) {
    if (polygon.length < 3) continue;
    context.beginPath();
    polygon.forEach(([x, z], index) => {
      const canvasX = ((x - centerX) / grid.size + 0.5) * canvas.width;
      const canvasY = ((z - centerZ) / grid.size + 0.5) * canvas.height;
      if (index === 0) context.moveTo(canvasX, canvasY);
      else context.lineTo(canvasX, canvasY);
    });
    context.closePath();
    context.fill();
  }
  context.globalCompositeOperation = "source-over";

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function PlayerVisionMask({
  grid,
  polygons,
  y,
}: {
  grid: GridInfo;
  polygons: VisionPolygon[];
  y: number;
}) {
  const texture = useMemo(() => createVisionMaskTexture(grid, polygons), [grid, polygons]);
  useEffect(() => () => texture.dispose(), [texture]);

  return (
    <mesh
      position={[grid.centerX ?? 0, y, grid.centerZ ?? 0]}
      rotation-x={-Math.PI / 2}
      renderOrder={100}
    >
      <planeGeometry args={[grid.size, grid.size]} />
      <meshBasicMaterial
        map={texture}
        transparent
        depthWrite={false}
        depthTest={false}
        toneMapped={false}
      />
    </mesh>
  );
}

const MAP_MATERIAL = "MeshBasicMaterial";

function MapFloorPlane({ map, y, order }: { map: MapFloor; y: number; order: number }) {
  const [texture, setTexture] = useState<THREE.Texture | null>(null);
  const gl = useThree((s) => s.gl);

  useEffect(() => {
    const maxTex = gl.capabilities.maxTextureSize;
    setMapDiagnostic(map.id, {
      url: map.url,
      maxTextureSize: maxTex,
      loaded: false,
      material: MAP_MATERIAL,
      error: "",
      naturalSize:
        map.imageWidth && map.imageHeight ? `${map.imageWidth} x ${map.imageHeight}` : "—",
      textureSize: "—",
    });
    setTexture((prev) => {
      prev?.dispose();
      return null;
    });
    if (!map.url) {
      setMapDiagnostic(map.id, { error: "Missing image URL" });
      return () => {
        removeMapDiagnostic(map.id);
      };
    }

    let active = true;
    const cancel = loadSceneTexture(
      map.url,
      (result) => {
        if (!active) {
          result.texture.dispose();
          return;
        }
        setMapDiagnostic(map.id, {
          loaded: true,
          textureSize: `${result.width} x ${result.height}`,
          error: "",
        });
        setTexture((prev) => {
          prev?.dispose();
          return result.texture;
        });
      },
      (reason) => {
        if (!active) return;
        setMapDiagnostic(map.id, { loaded: false, error: reason });
        setTexture((prev) => {
          prev?.dispose();
          return null;
        });
      },
    );
    const onLost = () => setMapDiagnostic(map.id, { error: "WebGL context lost" });
    gl.domElement.addEventListener("webglcontextlost", onLost);
    return () => {
      active = false;
      cancel();
      gl.domElement.removeEventListener("webglcontextlost", onLost);
      removeMapDiagnostic(map.id);
      setTexture((prev) => {
        prev?.dispose();
        return null;
      });
    };
  }, [map.url, map.id, gl]);

  const width = Math.max(0.01, map.width * Math.abs(map.scaleX));
  const height = Math.max(0.01, map.height * Math.abs(map.scaleY));
  const posX = map.offsetX * map.scaleX;
  const posZ = map.offsetZ * map.scaleY;

  return (
    <group position={[map.x, y, map.z]} rotation-y={-THREE.MathUtils.degToRad(map.rotationDeg)}>
      <mesh
        position={[posX, 0, posZ]}
        rotation-x={-Math.PI / 2}
        scale={[map.scaleX < 0 ? -1 : 1, map.scaleY < 0 ? -1 : 1, 1]}
        renderOrder={order}
      >
        <planeGeometry args={[width, height]} />
        {texture ? (
          <meshBasicMaterial
            key={texture.uuid}
            map={texture}
            toneMapped={false}
            transparent
            side={THREE.DoubleSide}
            polygonOffset
            polygonOffsetFactor={-1}
          />
        ) : (
          <meshBasicMaterial
            key="plain"
            color="#cfc3a6"
            toneMapped={false}
            side={THREE.DoubleSide}
          />
        )}
      </mesh>
    </group>
  );
}

function createWoodTableTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 1024;
  const context = canvas.getContext("2d");
  if (!context) return null;

  const gradient = context.createLinearGradient(0, 0, canvas.width, canvas.height);
  gradient.addColorStop(0, "#8a5935");
  gradient.addColorStop(0.28, "#5e3923");
  gradient.addColorStop(0.58, "#9a663d");
  gradient.addColorStop(0.82, "#6b4227");
  gradient.addColorStop(1, "#49301f");
  context.fillStyle = gradient;
  context.fillRect(0, 0, canvas.width, canvas.height);

  context.globalAlpha = 0.72;
  for (let row = 0; row < 36; row += 1) {
    const y = 18 + row * 29;
    context.strokeStyle = row % 5 === 0 ? "#3b2618" : "#c38a54";
    context.lineWidth = row % 7 === 0 ? 3 : 1.2;
    context.beginPath();
    for (let x = -30; x <= canvas.width + 30; x += 16) {
      const yOffset =
        Math.sin(x * 0.018 + row * 0.65) * (2.5 + (row % 4)) +
        Math.sin(x * 0.006 - row) * 4;
      if (x === -30) context.moveTo(x, y + yOffset);
      else context.lineTo(x, y + yOffset);
    }
    context.stroke();
  }

  context.globalAlpha = 0.58;
  for (let knot = 0; knot < 13; knot += 1) {
    const x = 55 + ((knot * 191) % 930);
    const y = 70 + ((knot * 263) % 890);
    const radius = 12 + (knot % 5) * 7;
    for (let ring = 0; ring < 4; ring += 1) {
      context.strokeStyle = ring % 2 === 0 ? "#382217" : "#b27a49";
      context.lineWidth = 2;
      context.beginPath();
      context.ellipse(
        x,
        y,
        radius + ring * 9,
        (radius + ring * 7) * (0.28 + (knot % 3) * 0.08),
        knot * 0.09,
        0,
        Math.PI * 2,
      );
      context.stroke();
    }
  }

  context.globalAlpha = 0.52;
  context.strokeStyle = "#302014";
  context.lineWidth = 4;
  for (let crack = 0; crack < 7; crack += 1) {
    const x = 100 + crack * 137;
    const y = 140 + ((crack * 227) % 600);
    context.beginPath();
    context.moveTo(x, y);
    context.bezierCurveTo(x - 18, y + 70, x + 22, y + 130, x - 10, y + 220);
    context.stroke();
  }

  context.globalAlpha = 0.12;
  context.fillStyle = "#21150e";
  for (let i = 0; i < 1700; i += 1) {
    const x = (i * 73) % canvas.width;
    const y = (i * 191) % canvas.height;
    context.fillRect(x, y, 1, 1 + (i % 4));
  }

  context.globalAlpha = 0.09;
  const worn = context.createRadialGradient(500, 420, 30, 500, 420, 520);
  worn.addColorStop(0, "#f2c78c");
  worn.addColorStop(1, "rgba(242,199,140,0)");
  context.fillStyle = worn;
  context.fillRect(0, 0, canvas.width, canvas.height);

  context.globalAlpha = 0.2;
  context.strokeStyle = "#241710";
  context.lineWidth = 8;
  for (let x = 192; x < canvas.width; x += 256) {
    context.beginPath();
    context.moveTo(x, 0);
    context.bezierCurveTo(x - 12, 300, x + 16, 700, x - 4, 1024);
    context.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(1.6, 1.6);
  texture.anisotropy = 16;
  return texture;
}

function OldWoodTable({
  centerX,
  centerZ,
  gridSize,
}: {
  centerX: number;
  centerZ: number;
  gridSize: number;
}) {
  const woodTexture = useMemo(createWoodTableTexture, []);
  useEffect(() => () => woodTexture?.dispose(), [woodTexture]);

  const tableSize = gridSize * 1.38;
  const edge = tableSize * 0.5;
  const plankCount = 5;
  const plankGap = gridSize * 0.012;
  const plankWidth = (tableSize - plankGap * (plankCount - 1)) / plankCount;
  const railHeight = gridSize * 0.13;
  const railDepth = gridSize * 0.09;
  const legWidth = gridSize * 0.16;
  const legHeight = gridSize * 0.38;
  const legTop = -legHeight * 0.5 - railHeight * 0.7;

  return (
    <group position={[centerX, 0, centerZ]}>
      {Array.from({ length: plankCount }, (_, index) => {
        const x = -edge + plankWidth * (index + 0.5) + plankGap * index;
        const warp = Math.sin(index * 1.7) * gridSize * 0.006;
        return (
          <mesh
            key={index}
            receiveShadow
            castShadow
            position={[x, -0.035 + warp, 0]}
            rotation-y={index % 2 === 0 ? -0.003 : 0.003}
          >
            <boxGeometry args={[plankWidth - 0.018, gridSize * 0.055, tableSize]} />
            <meshStandardMaterial
              key={`${woodTexture?.uuid ?? "wood"}-${index}`}
              map={woodTexture ?? undefined}
              color={index % 2 === 0 ? "#ae8260" : "#97704f"}
              roughness={0.88}
              metalness={0.01}
            />
          </mesh>
        );
      })}
      {[-1, 1].map((side) => (
        <mesh
          key={`front-${side}`}
          receiveShadow
          castShadow
          position={[0, -0.09, side * (edge - railDepth * 0.42)]}
        >
          <boxGeometry args={[tableSize + railDepth, railHeight, railDepth]} />
          <meshStandardMaterial color="#50311f" roughness={0.94} />
        </mesh>
      ))}
      {[-1, 1].map((side) => (
        <mesh
          key={`side-${side}`}
          receiveShadow
          castShadow
          position={[side * (edge - railDepth * 0.42), -0.09, 0]}
        >
          <boxGeometry args={[railDepth, railHeight, tableSize]} />
          <meshStandardMaterial color="#5b3923" roughness={0.94} />
        </mesh>
      ))}
      {[
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
      ].map(([x, z]) => (
        <mesh
          key={`${x}:${z}`}
          castShadow
          receiveShadow
          position={[x * (edge - legWidth), legTop, z * (edge - legWidth)]}
          rotation-z={x * 0.018}
        >
          <boxGeometry args={[legWidth, legHeight, legWidth]} />
          <meshStandardMaterial color="#4b2f20" roughness={0.96} />
        </mesh>
      ))}
      <mesh
        castShadow
        receiveShadow
        position={[0, legTop - legHeight * 0.18, edge - legWidth]}
      >
        <boxGeometry args={[tableSize * 0.82, legWidth * 0.34, legWidth * 0.42]} />
        <meshStandardMaterial color="#48301f" roughness={0.96} />
      </mesh>
      <mesh
        castShadow
        receiveShadow
        position={[0, legTop - legHeight * 0.18, -edge + legWidth]}
      >
        <boxGeometry args={[tableSize * 0.82, legWidth * 0.34, legWidth * 0.42]} />
        <meshStandardMaterial color="#48301f" roughness={0.96} />
      </mesh>
      <mesh
        castShadow
        receiveShadow
        position={[edge - legWidth, legTop - legHeight * 0.18, 0]}
        rotation-y={Math.PI / 2}
      >
        <boxGeometry args={[tableSize * 0.58, legWidth * 0.34, legWidth * 0.42]} />
        <meshStandardMaterial color="#48301f" roughness={0.96} />
      </mesh>
      <mesh
        castShadow
        receiveShadow
        position={[-edge + legWidth, legTop - legHeight * 0.18, 0]}
        rotation-y={Math.PI / 2}
      >
        <boxGeometry args={[tableSize * 0.58, legWidth * 0.34, legWidth * 0.42]} />
        <meshStandardMaterial color="#48301f" roughness={0.96} />
      </mesh>
      {[-1, 1].map((side) => (
        <mesh
          key={`iron-${side}`}
          castShadow
          position={[side * (edge - legWidth * 0.42), -0.18, edge - railDepth * 0.1]}
          rotation-y={side * 0.08}
        >
          <boxGeometry args={[legWidth * 0.12, railHeight * 0.25, railDepth * 1.15]} />
          <meshStandardMaterial color="#302a24" roughness={0.62} metalness={0.38} />
        </mesh>
      ))}
    </group>
  );
}

function CameraRig({
  topDown,
  controls,
  focusCenter,
  focusRequest,
  source,
}: {
  topDown: boolean;
  controls: React.RefObject<OrbitImpl | null>;
  focusCenter: [number, number, number];
  focusRequest: CameraFocusRequest | null;
  source: "owlbear" | "mock";
}) {
  const { camera } = useThree();
  const desiredTarget = useRef(new THREE.Vector3(...focusCenter));
  const desiredCamera = useRef(new THREE.Vector3());
  const animating = useRef(false);
  const framedLive = useRef(false);
  const lastFocusSequence = useRef(0);
  const lastSource = useRef<"owlbear" | "mock" | null>(null);
  const lastFocusCenter = useRef<[number, number, number] | null>(null);
  // A user gesture cancels the camera animation so touch orbiting is never pulled back.
  useEffect(() => {
    const c = controls.current;
    if (!c) return;
    const stop = () => {
      animating.current = false;
    };
    c.addEventListener("start", stop);
    return () => c.removeEventListener("start", stop);
  }, [controls]);

  useEffect(() => {
    const currentTarget = controls.current?.target ?? desiredTarget.current;
    const sourceChanged = source !== lastSource.current;
    const centerChanged =
      !lastFocusCenter.current ||
      focusCenter.some((coordinate, index) => coordinate !== lastFocusCenter.current?.[index]);
    if (focusRequest && focusRequest.sequence !== lastFocusSequence.current) {
      lastFocusSequence.current = focusRequest.sequence;
      desiredTarget.current.set(...focusRequest.target);
    } else if (source === "owlbear" && !framedLive.current) {
      framedLive.current = true;
      desiredTarget.current.set(...focusCenter);
    } else if (source === "mock" && (sourceChanged || centerChanged)) {
      framedLive.current = false;
      desiredTarget.current.set(...focusCenter);
    } else {
      desiredTarget.current.copy(currentTarget);
    }
    lastSource.current = source;
    lastFocusCenter.current = focusCenter;
    animating.current = true;
    const d = 14;
    const offset = topDown ? [0, d * 1.3, 0.001] : [0, d * Math.SQRT1_2, d * Math.SQRT1_2];
    desiredCamera.current.set(
      desiredTarget.current.x + (offset[0] ?? 0),
      desiredTarget.current.y + (offset[1] ?? 0),
      desiredTarget.current.z + (offset[2] ?? 0),
    );
  }, [topDown, source, focusCenter, focusRequest, controls]);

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

function WallMesh({
  walls,
  appearance,
  cutaway,
  controls,
  onTextureError,
}: {
  walls: WallSegment[];
  appearance: WallAppearance;
  cutaway: boolean;
  controls: React.RefObject<OrbitImpl | null>;
  onTextureError: (url: string, reason: string) => void;
}) {
  const [loadedTexture, setLoadedTexture] = useState<{
    url: string;
    texture: THREE.Texture;
  } | null>(null);
  const texture = loadedTexture?.url === appearance.textureUrl ? loadedTexture.texture : null;
  const profileHeightRatio = appearance.profile === "low" ? 0.5 : 1;
  const actualHeightFt = appearance.heightFt * profileHeightRatio;

  useEffect(() => {
    if (!appearance.textureUrl) {
      setLoadedTexture(null);
      return;
    }

    let active = true;
    let ownedTexture: THREE.Texture | null = null;
    const cancel = loadSceneTexture(
      appearance.textureUrl,
      (result) => {
        if (!active) {
          result.texture.dispose();
          return;
        }
        ownedTexture = result.texture;
        setLoadedTexture({ url: appearance.textureUrl, texture: result.texture });
      },
      (reason) => {
        if (active) onTextureError(appearance.textureUrl, reason);
      },
    );
    return () => {
      active = false;
      cancel();
      ownedTexture?.dispose();
    };
  }, [appearance.textureUrl, onTextureError]);

  const uniforms = useMemo(
    () => ({
      cutawayTarget: { value: new THREE.Vector2() },
      cutawayDirection: { value: new THREE.Vector2() },
      cutawayAmount: { value: 0 },
      cutawayHeightRatio: { value: 1 },
    }),
    [],
  );
  const material = useMemo(() => {
    const mat = new THREE.MeshStandardMaterial({
      color: texture ? "#ffffff" : "#8f7e6a",
      map: texture,
      roughness: 0.85,
    });
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          `
        #include <common>
        attribute vec2 segmentMidpoint;
        uniform vec2 cutawayTarget;
        uniform vec2 cutawayDirection;
        uniform float cutawayAmount;
        uniform float cutawayHeightRatio;
      `,
        )
        .replace(
          "#include <begin_vertex>",
          `
        #include <begin_vertex>
        vec2 fromTarget = segmentMidpoint - cutawayTarget;
        float distanceToTarget = length(fromTarget);
        float facing = dot(fromTarget / max(distanceToTarget, 0.0001), cutawayDirection);
        float nearSide = smoothstep(${WALL_CUTAWAY.dotStart}, ${WALL_CUTAWAY.dotFull}, facing)
          * (1.0 - smoothstep(${WALL_CUTAWAY.distanceFull}.0, ${WALL_CUTAWAY.distanceEnd}.0, distanceToTarget));
        transformed.y *= mix(1.0, cutawayHeightRatio, nearSide * cutawayAmount);
      `,
        );
    };
    mat.customProgramCacheKey = () => "wall-cutaway-v1";
    return mat;
  }, [uniforms, texture]);
  useEffect(() => () => material.dispose(), [material]);

  useFrame(({ camera }, delta) => {
    const target = controls.current?.target;
    if (!target) return;
    const dx = camera.position.x - target.x;
    const dz = camera.position.z - target.z;
    const horizontal = Math.hypot(dx, dz);
    const distance = Math.hypot(horizontal, camera.position.y - target.y);
    const blend = cutawayBlend(delta);
    uniforms.cutawayTarget.value.set(target.x, target.z);
    if (horizontal > 0.0001) {
      uniforms.cutawayDirection.value.x +=
        (dx / horizontal - uniforms.cutawayDirection.value.x) * blend;
      uniforms.cutawayDirection.value.y +=
        (dz / horizontal - uniforms.cutawayDirection.value.y) * blend;
    }
    const amount = cutaway
      ? smoothCutaway(
          WALL_CUTAWAY.horizontalStart,
          WALL_CUTAWAY.horizontalFull,
          horizontal / Math.max(distance, 0.0001),
        )
      : 0;
    uniforms.cutawayAmount.value += (amount - uniforms.cutawayAmount.value) * blend;
    uniforms.cutawayHeightRatio.value =
      actualHeightFt > 0 ? Math.min(actualHeightFt, WALL_CUTAWAY.heightFt) / actualHeightFt : 1;
  });

  const geometry = useMemo(() => {
    const segments: THREE.BufferGeometry[] = [];
    for (const seg of walls) {
      const dx = seg.x2 - seg.x1;
      const dz = seg.z2 - seg.z1;
      const len = Math.hypot(dx, dz);
      if (len < 1e-4) continue;
      const shape = new THREE.Shape();
      const halfLength = len / 2;
      const top = appearance.profile === "low" ? 0.5 : 1;
      shape.moveTo(-halfLength, 0);
      shape.lineTo(halfLength, 0);
      if (appearance.profile === "palisade") {
        shape.lineTo(halfLength, 0.65);
        let x = halfLength;
        while (x > -halfLength) {
          const toothLength = Math.min(0.6, x + halfLength);
          shape.lineTo(x - toothLength / 2, 1);
          shape.lineTo(x - toothLength, 0.65);
          x -= toothLength;
        }
      } else {
        shape.lineTo(halfLength, top);
        shape.lineTo(-halfLength, top);
      }
      shape.lineTo(-halfLength, 0);
      shape.closePath();

      const segmentGeometry = new THREE.ExtrudeGeometry(shape, {
        depth: appearance.thickness,
        bevelEnabled: false,
        steps: 1,
      });
      segmentGeometry.translate(0, 0, -appearance.thickness / 2);
      segmentGeometry.rotateY(-Math.atan2(dz, dx));
      segmentGeometry.translate((seg.x1 + seg.x2) / 2, 0, (seg.z1 + seg.z2) / 2);
      const midpoints = new Float32Array(segmentGeometry.getAttribute("position").count * 2);
      for (let i = 0; i < midpoints.length; i += 2) {
        midpoints[i] = (seg.x1 + seg.x2) / 2;
        midpoints[i + 1] = (seg.z1 + seg.z2) / 2;
      }
      segmentGeometry.setAttribute("segmentMidpoint", new THREE.BufferAttribute(midpoints, 2));
      segments.push(segmentGeometry);
    }
    if (segments.length === 0) return null;
    const merged = mergeGeometries(segments, false);
    for (const segment of segments) segment.dispose();
    return merged;
  }, [walls, appearance.profile, appearance.thickness]);

  useEffect(() => () => geometry?.dispose(), [geometry]);

  const heightCells = appearance.heightFt / FEET_PER_CELL;
  if (!geometry || heightCells <= 0) return null;

  return (
    <mesh geometry={geometry} material={material} scale={[1, heightCells, 1]} renderOrder={5} />
  );
}

function WallsMesh({
  walls,
  defaults,
  cutaway,
  controls,
  onTextureError,
}: {
  walls: WallSegment[];
  defaults: WallAppearance;
  cutaway: boolean;
  controls: React.RefObject<OrbitImpl | null>;
  onTextureError: (url: string, reason: string) => void;
}) {
  const groups = useMemo(() => {
    const grouped = new Map<string, { appearance: WallAppearance; walls: WallSegment[] }>();
    for (const wall of walls) {
      const appearance = resolveWallAppearance(defaults, wall.overrides);
      const key = JSON.stringify(appearance);
      const group = grouped.get(key) ?? { appearance, walls: [] };
      group.walls.push(wall);
      grouped.set(key, group);
    }
    return [...grouped.entries()];
  }, [walls, defaults]);

  return (
    <>
      {groups.map(([key, group]) => (
        <WallMesh
          key={key}
          walls={group.walls}
          appearance={group.appearance}
          cutaway={cutaway}
          controls={controls}
          onTextureError={onTextureError}
        />
      ))}
    </>
  );
}

function WallOutline({ walls, y }: { walls: WallSegment[]; y: number }) {
  const geometry = useMemo(() => {
    if (walls.length === 0) return null;
    const positions = new Float32Array(walls.length * 6);
    for (let i = 0; i < walls.length; i++) {
      const w = walls[i]!;
      const base = i * 6;
      positions[base] = w.x1;
      positions[base + 1] = y;
      positions[base + 2] = w.z1;
      positions[base + 3] = w.x2;
      positions[base + 4] = y;
      positions[base + 5] = w.z2;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    return geo;
  }, [walls, y]);

  useEffect(() => () => geometry?.dispose(), [geometry]);

  if (!geometry) return null;
  return (
    <lineSegments geometry={geometry} renderOrder={20}>
      <lineBasicMaterial color="#ef4444" />
    </lineSegments>
  );
}

function MapPropMesh({ map, prop, y }: { map: MapFloor; prop: MapProp; y: number }) {
  const position = getMapPropPosition(map, prop);
  const width = Math.max(0.08, position.width);
  const depth = Math.max(0.08, position.depth);
  const height = Math.max(0.08, prop.heightFt / FEET_PER_CELL);
  const supportWidth = Math.max(0.035, Math.min(width, depth) * 0.12);
  const seatY = height * 0.45;
  const topThickness = Math.max(0.04, Math.min(width, depth) * 0.07);
  const corners = [
    [-width / 2 + supportWidth / 2, -depth / 2 + supportWidth / 2],
    [width / 2 - supportWidth / 2, -depth / 2 + supportWidth / 2],
    [-width / 2 + supportWidth / 2, depth / 2 - supportWidth / 2],
    [width / 2 - supportWidth / 2, depth / 2 - supportWidth / 2],
  ] as const;

  return (
    <group
      position={[position.x, y, position.z]}
      rotation-y={-THREE.MathUtils.degToRad(position.rotationDeg)}
    >
      {prop.kind === "tree" && (
        <>
          <mesh position={[0, height * 0.2, 0]}>
            <cylinderGeometry args={[supportWidth * 1.4, supportWidth * 2, height * 0.4, 6]} />
            <meshStandardMaterial color="#68442b" />
          </mesh>
          <mesh position={[0, height * 0.68, 0]}>
            <coneGeometry args={[Math.max(width, depth) * 0.48, height * 0.64, 7]} />
            <meshStandardMaterial color="#386b3d" roughness={0.95} />
          </mesh>
        </>
      )}
      {prop.kind === "plant" && (
        <>
          <mesh position={[0, height * 0.16, 0]}>
            <cylinderGeometry args={[width * 0.22, width * 0.3, height * 0.32, 8]} />
            <meshStandardMaterial color="#9b5637" />
          </mesh>
          <mesh position={[0, height * 0.63, 0]}>
            <sphereGeometry args={[Math.max(width, depth) * 0.38, 8, 6]} />
            <meshStandardMaterial color="#477b43" roughness={0.9} />
          </mesh>
        </>
      )}
      {(prop.kind === "table" || prop.kind === "bench") && (
        <>
          <mesh position={[0, seatY, 0]}>
            <boxGeometry args={[width, topThickness, depth]} />
            <meshStandardMaterial color="#79583b" roughness={0.9} />
          </mesh>
          {corners.map(([x, z], index) => (
            <mesh key={index} position={[x, seatY / 2, z]}>
              <boxGeometry args={[supportWidth, seatY, supportWidth]} />
              <meshStandardMaterial color="#62452f" roughness={0.95} />
            </mesh>
          ))}
        </>
      )}
      {prop.kind === "chair" && (
        <>
          <mesh position={[0, seatY, 0]}>
            <boxGeometry args={[width, topThickness, depth]} />
            <meshStandardMaterial color="#79583b" roughness={0.9} />
          </mesh>
          {corners.map(([x, z], index) => (
            <mesh key={index} position={[x, seatY / 2, z]}>
              <boxGeometry args={[supportWidth, seatY, supportWidth]} />
              <meshStandardMaterial color="#62452f" roughness={0.95} />
            </mesh>
          ))}
          <mesh position={[0, seatY + height * 0.27, -depth * 0.44]}>
            <boxGeometry args={[width, height * 0.54, topThickness]} />
            <meshStandardMaterial color="#79583b" roughness={0.9} />
          </mesh>
        </>
      )}
      {prop.kind === "couch" && (
        <>
          <mesh position={[0, height * 0.22, 0]}>
            <boxGeometry args={[width, height * 0.4, depth]} />
            <meshStandardMaterial color="#765044" roughness={0.95} />
          </mesh>
          <mesh position={[0, height * 0.62, -depth * 0.4]}>
            <boxGeometry args={[width, height * 0.64, depth * 0.2]} />
            <meshStandardMaterial color="#765044" roughness={0.95} />
          </mesh>
          {[-1, 1].map((side) => (
            <mesh key={side} position={[side * width * 0.44, height * 0.4, 0]}>
              <boxGeometry args={[width * 0.12, height * 0.55, depth]} />
              <meshStandardMaterial color="#694339" roughness={0.95} />
            </mesh>
          ))}
        </>
      )}
      {prop.kind === "bed" && (
        <>
          <mesh position={[0, height * 0.28, 0]}>
            <boxGeometry args={[width, height * 0.45, depth]} />
            <meshStandardMaterial color="#886b4c" roughness={0.9} />
          </mesh>
          <mesh position={[0, height * 0.56, -depth * 0.28]}>
            <boxGeometry args={[width * 0.38, height * 0.12, depth * 0.25]} />
            <meshStandardMaterial color="#e1d8c6" roughness={1} />
          </mesh>
        </>
      )}
      {prop.kind === "cabinet" && (
        <mesh position={[0, height / 2, 0]}>
          <boxGeometry args={[width, height, depth]} />
          <meshStandardMaterial color="#8b7359" roughness={0.9} />
        </mesh>
      )}
      {prop.kind === "decoration" && (
        <>
          <mesh position={[0, height * 0.3, 0]}>
            <cylinderGeometry args={[width * 0.18, width * 0.28, height * 0.6, 8]} />
            <meshStandardMaterial color="#9b6549" roughness={0.65} />
          </mesh>
          <mesh position={[0, height * 0.68, 0]}>
            <sphereGeometry args={[Math.max(width, depth) * 0.22, 8, 6]} />
            <meshStandardMaterial color="#b39770" roughness={0.75} />
          </mesh>
        </>
      )}
    </group>
  );
}

function MapPropPlacementSurface({
  grid,
  y,
  onPlace,
}: {
  grid: GridInfo;
  y: number;
  onPlace: (x: number, z: number) => void;
}) {
  return (
    <mesh
      position={[grid.centerX ?? 0, y, grid.centerZ ?? 0]}
      rotation-x={-Math.PI / 2}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.stopPropagation();
        onPlace(event.point.x, event.point.z);
      }}
    >
      <planeGeometry args={[grid.size * 3, grid.size * 3]} />
      <meshBasicMaterial transparent opacity={0} colorWrite={false} depthWrite={false} />
    </mesh>
  );
}

export default function StandeeScene() {
  const [tokens, setTokens] = useState<Token[]>(MOCK_TOKENS);
  const [maps, setMaps] = useState<MapFloor[]>([]);
  const [walls, setWalls] = useState<WallSegment[]>([]);
  const [visionWalls, setVisionWalls] = useState<WallSegment[]>([]);
  const [effectWalls, setEffectWalls] = useState<WallSegment[]>([]);
  const [grid, setGrid] = useState<GridInfo>(MOCK_GRID);
  const [source, setSource] = useState<"owlbear" | "mock">("mock");
  const [role, setRole] = useState<"GM" | "PLAYER">();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showWalls, setShowWalls] = useState(true);
  const [cutaway, setCutaway] = useState<boolean>(WALL_CUTAWAY.defaultEnabled);
  const [wallAppearance, setWallAppearance] = useState<WallAppearance>(DEFAULT_WALL_APPEARANCE);
  const [physicalWallHeightFt, setPhysicalWallHeightFt] = useState(DEFAULT_PHYSICAL_WALL_HEIGHT_FT);
  const [showWallSettings, setShowWallSettings] = useState(false);
  const [showMapPropPanel, setShowMapPropPanel] = useState(false);
  const [mapPropPlacement, setMapPropPlacement] = useState<MapPropPlacementConfig | null>(null);
  const [mapPropPlacementMessage, setMapPropPlacementMessage] = useState("");
  const [mapPropPlacementError, setMapPropPlacementError] = useState("");
  const [showWallOutline, setShowWallOutline] = useState(false);
  const [activeRuler, setActiveRuler] = useState<RulerShape | null>(null);
  const [ruler, setRuler] = useState<RulerMeasurement | null>(null);
  const [cylinderHeightFt, setCylinderHeightFt] = useState(10);
  const [includeOrigin, setIncludeOrigin] = useState(false);
  const [blockedByWalls, setBlockedByWalls] = useState(true);
  const [gridStrength, setGridStrength] = useState(70);
  const [focusRequest, setFocusRequest] = useState<CameraFocusRequest | null>(null);
  const [demoReason, setDemoReason] = useState("waiting for Owlbear Rodeo");
  const [topDown, setTopDown] = useState(false);
  const [ready, setReady] = useState(false);
  const [initializationError, setInitializationError] = useState<unknown>(null);
  const [wallTextureError, setWallTextureError] = useState<{ url: string; reason: string } | null>(
    null,
  );
  const controls = useRef<OrbitImpl | null>(null);
  const focusSequence = useRef(0);
  const contactShadow = useMemo(createContactShadowTexture, []);

  useEffect(() => () => contactShadow?.dispose(), [contactShadow]);

  useEffect(() => {
    return subscribeSceneData(
      (d) => {
        setTokens(d.tokens);
        setMaps(d.maps);
        setWalls(d.walls);
        setVisionWalls(d.visionWalls);
        setEffectWalls(d.effectWalls);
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
    loadPlayerRole()
      .then((nextRole) => {
        if (active) setRole(nextRole);
      })
      .catch((error: unknown) => {
        if (active) setInitializationError(error);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!OBR.isAvailable) return;
    let active = true;
    let stopMetadata = () => {};
    let stopReady = () => {};
    void obrReady()
      .then(() => {
        if (!active) return;
        const refreshDefaults = () => {
          void OBR.scene
            .getMetadata()
            .then((metadata) => {
              if (active) {
                setWallAppearance(parseWallAppearance(metadata[WALL_DEFAULTS_KEY]));
                setPhysicalWallHeightFt(
                  parsePhysicalWallHeight(metadata[PHYSICAL_WALL_HEIGHT_KEY]),
                );
              }
            })
            .catch((error: unknown) => {
              if (active) setInitializationError(error);
            });
        };
        stopMetadata = OBR.scene.onMetadataChange((metadata) => {
          if (active) {
            setWallAppearance(parseWallAppearance(metadata[WALL_DEFAULTS_KEY]));
            setPhysicalWallHeightFt(parsePhysicalWallHeight(metadata[PHYSICAL_WALL_HEIGHT_KEY]));
          }
        });
        stopReady = OBR.scene.onReadyChange((ready) => {
          if (active && ready) refreshDefaults();
        });
        refreshDefaults();
      })
      .catch((error: unknown) => {
        if (active) setInitializationError(error);
      });
    return () => {
      active = false;
      stopMetadata();
      stopReady();
    };
  }, []);

  const gridCenterX = grid.centerX ?? 0;
  const gridCenterZ = grid.centerZ ?? 0;
  const focusCenter = useMemo<[number, number, number]>(
    () => [gridCenterX, 0, gridCenterZ],
    [gridCenterX, gridCenterZ],
  );
  const gridY = 0.005 + maps.length * 0.001;
  const shadowY = 0.008 + maps.length * 0.001;
  const isGm = role === "GM";
  const isPlayerView = source === "owlbear" && !isGm;
  const visibilityPolygons = useMemo(() => {
    if (!isPlayerView) return [];
    const sources = tokens.flatMap((token) =>
      token.visible !== false && token.visionRangeCells && token.visionRangeCells > 0
        ? [{ x: token.x, z: token.z, rangeCells: token.visionRangeCells }]
        : [],
    );
    return buildVisibilityPolygons(sources, visionWalls);
  }, [isPlayerView, tokens, visionWalls]);
  const visibleTokens = useMemo(
    () =>
      isPlayerView
        ? tokens.filter(
            (token) =>
              token.visible !== false && isPointVisible([token.x, token.z], visibilityPolygons),
          )
        : tokens,
    [isPlayerView, tokens, visibilityPolygons],
  );
  const visibleMaps = useMemo(
    () => (isPlayerView ? maps.filter((map) => map.visible !== false) : maps),
    [isPlayerView, maps],
  );
  const visiblePlayerWalls = useMemo(
    () => (isPlayerView ? clipSegmentsToVisibility(visionWalls, visibilityPolygons) : []),
    [isPlayerView, visionWalls, visibilityPolygons],
  );
  const { remoteRuler, syncError, publishRuler } = useSharedRuler({
    isGm,
    isPlayerView,
    ruler,
    visionPolygons: visibilityPolygons,
  });
  const displayedRuler = isPlayerView ? (ruler ?? remoteRuler) : ruler;
  const isDisplayingRemoteRuler = isPlayerView && ruler === null && remoteRuler !== null;
  const handleRulerChange = useCallback(
    (measurement: RulerMeasurement) => {
      setRuler(measurement);
      publishRuler(measurement);
    },
    [publishRuler],
  );
  const clearRuler = useCallback(() => {
    setRuler(null);
    publishRuler(null);
  }, [publishRuler]);
  const handleMapPropPlacementChange = useCallback(
    (config: MapPropPlacementConfig | null) => {
      if (config) {
        setActiveRuler(null);
        clearRuler();
      }
      setMapPropPlacement(config);
      setMapPropPlacementMessage("");
      setMapPropPlacementError("");
    },
    [clearRuler],
  );
  const handleManualMapPropPlace = useCallback(
    async (worldX: number, worldZ: number) => {
      if (!mapPropPlacement) return;
      const map = maps.find((candidate) => candidate.id === mapPropPlacement.mapId);
      if (!map) {
        setMapPropPlacementError("The selected map is no longer available.");
        return;
      }
      const prop = createManualMapProp(map, worldX, worldZ, mapPropPlacement);
      if (!prop) {
        setMapPropPlacementError(
          "Click inside the selected map and keep the object footprint within its bounds.",
        );
        return;
      }
      setMapPropPlacementError("");
      try {
        await addMapProp(map.id, prop);
        setMapPropPlacementMessage(`${prop.kind} placed and saved.`);
      } catch (error) {
        setMapPropPlacementError(error instanceof Error ? error.message : String(error));
      }
    },
    [mapPropPlacement, maps],
  );
  const throttledRuler = useThrottledValue(ruler, 100);
  const affectedIds = useMemo(
    () =>
      throttledRuler
        ? findAffectedTokens({ ...throttledRuler, cylinderHeightFt }, visibleTokens, {
            includeOrigin,
          })
        : [],
    [throttledRuler, cylinderHeightFt, visibleTokens, includeOrigin],
  );
  const affectedSet = useMemo(() => new Set(affectedIds), [affectedIds]);
  const allAffectedTokens = useMemo(
    () => visibleTokens.filter((token) => affectedSet.has(token.id)),
    [visibleTokens, affectedSet],
  );
  const lineOfEffectStatuses = useMemo(
    () =>
      throttledRuler
        ? getLineOfEffectStatuses(
            { ...throttledRuler, cylinderHeightFt },
            allAffectedTokens,
            visibleTokens,
            blockedByWalls ? effectWalls : [],
            physicalWallHeightFt,
          )
        : new Map<string, { status: "clear" | "cover" | "blocked"; blockedRays: number }>(),
    [
      throttledRuler,
      cylinderHeightFt,
      allAffectedTokens,
      visibleTokens,
      blockedByWalls,
      effectWalls,
      physicalWallHeightFt,
    ],
  );
  const blockedTokens = useMemo(
    () =>
      allAffectedTokens.filter((token) => lineOfEffectStatuses.get(token.id)?.status === "blocked"),
    [allAffectedTokens, lineOfEffectStatuses],
  );
  const affectedTokens = useMemo(
    () =>
      allAffectedTokens.filter((token) => lineOfEffectStatuses.get(token.id)?.status !== "blocked"),
    [allAffectedTokens, lineOfEffectStatuses],
  );
  const coverCount = useMemo(
    () =>
      affectedTokens.filter((token) => lineOfEffectStatuses.get(token.id)?.status === "cover")
        .length,
    [affectedTokens, lineOfEffectStatuses],
  );
  const selectedToken = visibleTokens.find((token) => token.id === selectedId);
  const wallPaths = useMemo(() => {
    const paths = new Map<
      string,
      { id: string; name: string; overrides: WallSegment["overrides"] }
    >();
    for (const wall of walls) {
      if (!paths.has(wall.id))
        paths.set(wall.id, { id: wall.id, name: wall.name, overrides: wall.overrides });
    }
    return [...paths.values()];
  }, [walls]);
  const wallTextureUrls = useMemo(
    () =>
      new Set(
        [
          wallAppearance.textureUrl,
          ...walls.map((wall) => resolveWallAppearance(wallAppearance, wall.overrides).textureUrl),
        ].filter(Boolean),
      ),
    [wallAppearance, walls],
  );
  const handleWallTextureError = useCallback((url: string, reason: string) => {
    setWallTextureError({ url, reason });
  }, []);
  const focusToken = useCallback((token: Token) => {
    setFocusRequest({
      sequence: ++focusSequence.current,
      target: [
        token.x,
        token.height / FEET_PER_CELL + (STANDEE_H * (token.standeeScale ?? 1)) / 2,
        token.z,
      ],
    });
  }, []);
  const chipLabel =
    source === "owlbear"
      ? isPlayerView
        ? `Players · ${visibleTokens.length}`
        : `Live · ${tokens.length}`
      : `Demo tokens — ${initializationError !== null ? "Owlbear initialization failed" : demoReason}`;

  return (
    <div
      className="relative h-dvh w-full overflow-hidden bg-background"
      data-scene-ready={ready ? "" : undefined}
    >
      <Canvas
        className="touch-none select-none"
        camera={{ position: [0, 10, 10], fov: 45 }}
        shadows
        onCreated={() => requestAnimationFrame(() => setReady(true))}
      >
        <color attach="background" args={["#211a14"]} />
        <fog attach="fog" args={["#211a14", 34, 72]} />
        <hemisphereLight args={["#fff4d6", "#3a2a1d", 1.35]} />
        <ambientLight intensity={0.32} />
        <directionalLight
          castShadow
          position={[5, 14, 7]}
          intensity={1.55}
          shadow-mapSize-width={2048}
          shadow-mapSize-height={2048}
          shadow-camera-far={40}
          shadow-camera-left={-24}
          shadow-camera-right={24}
          shadow-camera-top={24}
          shadow-camera-bottom={-24}
        />
        <OldWoodTable centerX={gridCenterX} centerZ={gridCenterZ} gridSize={grid.size} />
        {visibleMaps.map((m, idx) => (
          <MapFloorPlane key={m.id} map={m} y={0.002 + idx * 0.001} order={idx + 1} />
        ))}
        <Grid
          args={[grid.size, grid.size]}
          cellSize={grid.size / grid.divisions}
          sectionSize={5}
          cellColor="#7a6a4f"
          sectionColor="#3d3326"
          cellThickness={(0.5 * gridStrength) / 100}
          sectionThickness={gridStrength / 100}
          fadeDistance={Math.max(60, grid.size * 1.5)}
          position={[gridCenterX, gridY, gridCenterZ]}
        />
        {visibleMaps.flatMap((map) =>
          map.props.map((prop) => (
            <MapPropMesh key={`${map.id}:${prop.id}`} map={map} prop={prop} y={gridY + 0.001} />
          )),
        )}
        {mapPropPlacement && (
          <MapPropPlacementSurface
            grid={grid}
            y={gridY + 0.002}
            onPlace={(x, z) => void handleManualMapPropPlace(x, z)}
          />
        )}
        <RulerSurface
          activeShape={activeRuler}
          ruler={displayedRuler}
          preserveRulerHeight={isDisplayingRemoteRuler}
          grid={grid}
          cylinderHeightFt={cylinderHeightFt}
          onChange={handleRulerChange}
        />
        {((isGm && showWalls) || (isPlayerView && visiblePlayerWalls.length > 0)) && (
          <WallsMesh
            walls={isGm ? walls : visiblePlayerWalls}
            defaults={wallAppearance}
            cutaway={cutaway}
            controls={controls}
            onTextureError={handleWallTextureError}
          />
        )}
        {isGm && showWallOutline && <WallOutline walls={walls} y={gridY + 0.002} />}
        {visibleTokens
          .filter((t) => !t.model)
          .map((t) => (
            <Standee
              key={t.id}
              token={t}
              shadowY={shadowY}
              contactShadow={contactShadow}
              interactive={activeRuler === null}
              affectedColor={
                ruler && affectedSet.has(t.id)
                  ? lineOfEffectStatuses.get(t.id)?.status === "blocked"
                    ? "#9ca3af"
                    : lineOfEffectStatuses.get(t.id)?.status === "cover"
                      ? "#eab308"
                      : "#3b82f6"
                  : undefined
              }
              affectedLabel={
                ruler && affectedSet.has(t.id)
                  ? lineOfEffectStatuses.get(t.id)?.status === "cover"
                    ? "cover"
                    : lineOfEffectStatuses.get(t.id)?.status === "blocked"
                      ? "blocked"
                      : undefined
                  : undefined
              }
              onSelect={setSelectedId}
            />
          ))}
        {visibleTokens.map((token) =>
          token.model ? (
            <ModelProp
              key={token.id}
              token={token}
              model={token.model}
              floorY={shadowY}
              interactive={activeRuler === null && mapPropPlacement === null}
              onSelect={setSelectedId}
              affectedColor={
                ruler && affectedSet.has(token.id)
                  ? lineOfEffectStatuses.get(token.id)?.status === "blocked"
                    ? "#9ca3af"
                    : lineOfEffectStatuses.get(token.id)?.status === "cover"
                      ? "#eab308"
                      : "#3b82f6"
                  : undefined
              }
            />
          ) : null,
        )}
        {isPlayerView && (
          <PlayerVisionMask grid={grid} polygons={visibilityPolygons} y={gridY + 0.001} />
        )}
        <OrbitControls
          ref={controls}
          makeDefault
          enabled={activeRuler === null && mapPropPlacement === null}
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
        <CameraRig
          topDown={topDown}
          controls={controls}
          focusCenter={focusCenter}
          focusRequest={focusRequest}
          source={source}
        />
      </Canvas>
      {initializationError !== null && (
        <div className="absolute inset-x-0 top-16 z-10">
          <ErrorDetails error={initializationError} />
        </div>
      )}
      {syncError !== null && (
        <div className="absolute inset-x-0 top-24 z-10">
          <ErrorDetails error={syncError} />
        </div>
      )}
      {wallTextureError && wallTextureUrls.has(wallTextureError.url) && (
        <div
          role="alert"
          className="absolute inset-x-3 bottom-14 z-10 rounded-md border border-destructive/40 bg-card/95 p-2 text-xs text-destructive sm:left-auto sm:right-3 sm:max-w-sm"
        >
          Wall texture failed to load: {wallTextureError.reason}
        </div>
      )}
      <span className="pointer-events-none absolute left-[max(0.75rem,env(safe-area-inset-left))] top-[max(0.75rem,env(safe-area-inset-top))] max-w-[calc(50vw-4rem)] whitespace-normal break-words rounded-md bg-card/80 px-2 py-1 text-[11px] leading-tight text-muted-foreground">
        {chipLabel}
      </span>
      {isGm && (
        <details className="group absolute left-[max(0.75rem,env(safe-area-inset-left))] top-[max(3rem,calc(env(safe-area-inset-top)+2.25rem))] z-20 max-w-[calc(100vw-1.5rem)] rounded-lg bg-card/90 text-xs shadow-md backdrop-blur">
          <summary className="flex min-h-9 cursor-pointer list-none items-center gap-2 px-3 py-1.5 font-medium text-card-foreground [&::-webkit-details-marker]:hidden">
            Walls
            <span aria-hidden="true" className="transition-transform group-open:rotate-90">
              ▸
            </span>
          </summary>
          <div className="flex max-w-[calc(100vw-1.5rem)] flex-wrap items-center gap-2 px-2.5 pb-2">
            <button
              type="button"
              aria-pressed={showWalls}
              onClick={() => setShowWalls((v) => !v)}
              className={
                "rounded px-2 py-1 font-medium " +
                (showWalls
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-muted-foreground")
              }
            >
              {showWalls ? "Walls on" : "Walls off"}
            </button>
            <Button
              type="button"
              size="sm"
              variant={cutaway ? "default" : "secondary"}
              aria-pressed={cutaway}
              onClick={() => setCutaway((v) => !v)}
              className="h-auto rounded px-2 py-1"
            >
              Cutaway
            </Button>
            <Button
              type="button"
              size="sm"
              variant={showWallSettings ? "default" : "secondary"}
              aria-expanded={showWallSettings}
              onClick={() => setShowWallSettings((value) => !value)}
              className="h-auto rounded px-2 py-1"
            >
              Wall settings
            </Button>
            <Button
              type="button"
              size="sm"
              variant={showMapPropPanel ? "default" : "secondary"}
              aria-expanded={showMapPropPanel}
              onClick={() => setShowMapPropPanel((value) => !value)}
              className="h-auto rounded px-2 py-1"
            >
              3D map objects
            </Button>
            <button
              type="button"
              aria-pressed={showWallOutline}
              onClick={() => setShowWallOutline((v) => !v)}
              className={
                "rounded px-2 py-1 font-medium " +
                (showWallOutline
                  ? "bg-destructive text-destructive-foreground"
                  : "bg-muted text-muted-foreground")
              }
            >
              Wall outline
            </button>
          </div>
        </details>
      )}
      {isGm && showWallSettings && (
        <WallCustomizationPanel
          defaults={wallAppearance}
          paths={wallPaths}
          gridStrength={gridStrength}
          onGridStrengthChange={setGridStrength}
          physicalWallHeightFt={physicalWallHeightFt}
          onClose={() => setShowWallSettings(false)}
        />
      )}
      {isGm && showMapPropPanel && (
        <MapPropDetectionPanel
          maps={maps}
          placement={mapPropPlacement}
          placementMessage={mapPropPlacementMessage}
          placementError={mapPropPlacementError}
          onPlacementChange={handleMapPropPlacementChange}
          onClose={() => {
            setShowMapPropPanel(false);
            handleMapPropPlacementChange(null);
          }}
        />
      )}
      <RulerToolbar
        activeShape={activeRuler}
        hasMeasurement={ruler !== null}
        cylinderHeightFt={cylinderHeightFt}
        includeOrigin={includeOrigin}
        onIncludeOriginChange={setIncludeOrigin}
        blockedByWalls={blockedByWalls}
        onBlockedByWallsChange={setBlockedByWalls}
        onSelect={(shape) => {
          handleMapPropPlacementChange(null);
          if (shape === activeRuler) {
            setActiveRuler(null);
            clearRuler();
            return;
          }
          setActiveRuler(shape);
          clearRuler();
        }}
        onClear={clearRuler}
        onDone={() => {
          setActiveRuler(null);
          clearRuler();
        }}
        onCylinderHeightChange={setCylinderHeightFt}
      />
      {ruler && (
        <details
          aria-label="Affected tokens"
          className="group absolute bottom-[max(4.5rem,calc(env(safe-area-inset-bottom)+3.75rem))] right-[max(0.75rem,env(safe-area-inset-right))] z-20 flex max-w-[min(calc(40vw-1rem),13rem)] flex-col-reverse rounded-lg bg-card/90 text-xs shadow-md backdrop-blur"
        >
          <summary className="flex min-h-9 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-3 py-1.5 font-semibold [&::-webkit-details-marker]:hidden">
            <span className="min-w-0 flex-1 whitespace-normal">
              Affected: {affectedTokens.length} (cover: {coverCount}), blocked:{" "}
              {blockedTokens.length}
            </span>
            <span aria-hidden="true" className="transition-transform group-open:rotate-90">
              ▸
            </span>
          </summary>
          <div className="max-h-40 space-y-1 overflow-y-auto px-2 pt-2 pb-2">
            <div className="font-semibold text-blue-600">Affected</div>
            {affectedTokens.length > 0 ? (
              <ul className="space-y-0.5">
                {affectedTokens.map((token) => (
                  <li key={token.id}>
                    <button
                      type="button"
                      onClick={() => focusToken(token)}
                      className="flex w-full items-center justify-between gap-2 rounded px-1.5 py-1 text-left hover:bg-muted"
                      title={token.visibleLabel?.trim() || token.name}
                    >
                      <span className="min-w-0 truncate">
                        {token.visibleLabel?.trim() ||
                          (token.name.length > 18 ? token.name.slice(0, 17) + "…" : token.name)}
                      </span>
                      {lineOfEffectStatuses.get(token.id)?.status === "cover" && (
                        <span className="shrink-0 text-yellow-600">cover</span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-1.5 text-muted-foreground">None</p>
            )}
            <div className="pt-1 font-semibold text-muted-foreground">Blocked</div>
            {blockedTokens.length > 0 ? (
              <ul className="space-y-0.5">
                {blockedTokens.map((token) => (
                  <li key={token.id}>
                    <button
                      type="button"
                      onClick={() => focusToken(token)}
                      className="flex w-full items-center justify-between gap-2 rounded px-1.5 py-1 text-left hover:bg-muted"
                      title={token.visibleLabel?.trim() || token.name}
                    >
                      <span className="min-w-0 truncate">
                        {token.visibleLabel?.trim() ||
                          (token.name.length > 18 ? token.name.slice(0, 17) + "…" : token.name)}
                      </span>
                      <span className="shrink-0 text-muted-foreground">blocked</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-1.5 text-muted-foreground">None</p>
            )}
          </div>
        </details>
      )}
      <button
        type="button"
        onClick={() => setTopDown((v) => !v)}
        aria-label={topDown ? "Tilt" : "Top-down"}
        aria-pressed={topDown}
        className="absolute right-[max(0.75rem,env(safe-area-inset-right))] top-[max(0.75rem,env(safe-area-inset-top))] flex h-11 items-center gap-1.5 rounded-full bg-primary px-3 text-xs font-medium text-primary-foreground shadow-md active:scale-95 transition-transform touch-manipulation"
      >
        <svg
          viewBox="0 0 24 24"
          className="h-4 w-4"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          aria-hidden="true"
        >
          {topDown ? (
            <path d="M3 17l9-5 9 5M3 12l9-5 9 5" />
          ) : (
            <>
              <rect x="4" y="4" width="16" height="16" rx="2" />
              <path d="M4 12h16M12 4v16" />
            </>
          )}
        </svg>
        <span className="hidden sm:inline">{topDown ? "Tilt" : "Top-down"}</span>
      </button>
      {selectedToken && (
        <TokenPanel
          token={selectedToken}
          role={role}
          onClose={() => setSelectedId(null)}
          onFocus={() => focusToken(selectedToken)}
        />
      )}
      {!selectedToken && !activeRuler && !ruler && (
        <p className="pointer-events-none absolute bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 rounded-full bg-card/80 px-3 py-1 whitespace-nowrap text-[11px] text-muted-foreground sm:hidden">
          Drag to orbit · Pinch to zoom · Two fingers to pan
        </p>
      )}
    </div>
  );
}
