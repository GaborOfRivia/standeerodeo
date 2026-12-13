import type { Image, Item, Path, PathCommand } from "@owlbear-rodeo/sdk";
import {
  buildFogBlockingSegments,
  buildFogLineOfEffectSegments,
  buildFogPathSegments,
  buildBlockingWallItemSegments,
  buildWallItemSegments,
} from "./wall-geometry";
import OBR, { obrReady } from "./obr-sdk";
import {
  WALL_APPEARANCE_KEY,
  parseWallAppearanceOverrides,
  type WallAppearanceOverrides,
} from "./wall-customization";
import { MAP_PROPS_KEY, parseMapProps, type MapProp } from "./map-props";
import { MODEL_KEY, parseModelConfig, type ModelConfig } from "./model-props";

export type PortraitStatus = "portrait" | "image" | "video" | "placeholder";
export type Token = {
  id: string;
  name: string;
  layer?: Item["layer"];
  /** Visible label entered in Owlbear text, when present. */
  visibleLabel?: string;
  x: number;
  z: number;
  height: number;
  /** Footprint in grid cells (1 = one 5-ft square). */
  sizeCells?: number;
  standeeScale?: number;
  color: string;
  visible?: boolean;
  visionRangeCells?: number;
  textureUrl?: string;
  textureKind?: "image" | "video";
  portraitStatus: PortraitStatus;
  model?: ModelConfig;
};
export type MapFloor = {
  id: string;
  name: string;
  url: string;
  visible?: boolean;
  imageWidth: number;
  imageHeight: number;
  x: number;
  z: number;
  width: number;
  height: number;
  offsetX: number;
  offsetZ: number;
  scaleX: number;
  scaleY: number;
  rotationDeg: number;
  props: MapProp[];
};
export type WallSegment = {
  id: string;
  name: string;
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  overrides: WallAppearanceOverrides;
  isDoor?: boolean;
  doorOpen?: boolean;
  blockHeightRatio?: number;
};
export type GridInfo = { size: number; divisions: number; centerX?: number; centerZ?: number };
export type SceneData = {
  tokens: Token[];
  maps: MapFloor[];
  walls: WallSegment[];
  visionWalls: WallSegment[];
  effectWalls: WallSegment[];
  wallItemCount: number;
  grid: GridInfo;
  source: "owlbear" | "mock";
  reason?: string;
};

export const MOCK_GRID: GridInfo = { size: 20, divisions: 20 };
export const MOCK_TOKENS: Token[] = [
  {
    id: "1",
    name: "Knight",
    x: -3,
    z: 2,
    height: 0,
    color: "#c0392b",
    portraitStatus: "placeholder",
  },
  {
    id: "2",
    name: "Wizard",
    x: 1,
    z: -2,
    height: 2,
    color: "#2e5aa8",
    portraitStatus: "placeholder",
  },
  {
    id: "3",
    name: "Rogue",
    x: 4,
    z: 3,
    height: 1,
    color: "#3a7d44",
    portraitStatus: "placeholder",
  },
  {
    id: "4",
    name: "Dragon",
    x: -1,
    z: -5,
    height: 5,
    color: "#8e44ad",
    portraitStatus: "placeholder",
  },
  {
    id: "5",
    name: "Cleric",
    x: 2,
    z: 5,
    height: 0.5,
    color: "#d68910",
    portraitStatus: "placeholder",
  },
];

const PALETTE = ["#c0392b", "#2e5aa8", "#3a7d44", "#8e44ad", "#d68910"];
const TOKEN_LAYERS = new Set<Item["layer"]>(["CHARACTER", "MOUNT", "PROP"]);
export const HEIGHT_KEY = "standee/height";
export const PORTRAIT_KEY = "standee/portrait";
export const STANDEE_SCALE_KEY = "standee/scale";
export const MIN_STANDEE_SCALE = 0.5;
export const MAX_STANDEE_SCALE = 2;
const LEGACY_HEIGHT_KEY = "standee3d/height";
export const FEET_PER_CELL = 5;
export const DOORS_METADATA_KEY = "rodeo.owlbear.dynamic-fog/doors";
export const DYNAMIC_FOG_LIGHT_KEY = "rodeo.owlbear.dynamic-fog/light";
const DEFAULT_DPI = 150;

const CMD_MOVE = 0;
const CMD_LINE = 1;
const CMD_QUAD = 2;
const CMD_CONIC = 3;
const CMD_CUBIC = 4;
const CMD_CLOSE = 5;
const CURVE_STEPS = 6;

function transformPixelPoint(
  lx: number,
  ly: number,
  posX: number,
  posY: number,
  scaleX: number,
  scaleY: number,
  cosR: number,
  sinR: number,
  dpi: number,
): { x: number; z: number } {
  const sx = lx * scaleX;
  const sy = ly * scaleY;
  const px = posX + sx * cosR - sy * sinR;
  const py = posY + sx * sinR + sy * cosR;
  return { x: px / dpi, z: py / dpi };
}

/** Extracts world-space wall segments from a FOG PATH item using the same pixel-to-cell transform. */
export function extractWallSegments(item: Path, rawDpi: number): WallSegment[] {
  const dpi = normalizeDpi(rawDpi);
  const commands: PathCommand[] = Array.isArray(item.commands) ? item.commands : [];
  if (commands.length === 0) return [];

  const posX = item.position?.x ?? 0;
  const posY = item.position?.y ?? 0;
  const scaleX = item.scale?.x ?? 1;
  const scaleY = item.scale?.y ?? 1;
  const rad = ((item.rotation ?? 0) * Math.PI) / 180;
  const cosR = Math.cos(rad);
  const sinR = Math.sin(rad);

  const toWorld = (lx: number, ly: number) =>
    transformPixelPoint(lx, ly, posX, posY, scaleX, scaleY, cosR, sinR, dpi);

  const segments: WallSegment[] = [];
  let cur: { x: number; y: number } | null = null;
  let start: { x: number; y: number } | null = null;

  const pushSegment = (ax: number, ay: number, bx: number, by: number) => {
    const p1 = toWorld(ax, ay);
    const p2 = toWorld(bx, by);
    const dx = p2.x - p1.x;
    const dz = p2.z - p1.z;
    if (dx * dx + dz * dz >= 1e-8) {
      segments.push({
        id: item.id,
        name: item.name || "Wall",
        x1: p1.x,
        z1: p1.z,
        x2: p2.x,
        z2: p2.z,
        overrides: parseWallAppearanceOverrides(item.metadata?.[WALL_APPEARANCE_KEY]),
      });
    }
  };

  for (const cmd of commands) {
    if (!Array.isArray(cmd)) continue;
    const type = cmd[0];
    if (type === CMD_MOVE) {
      const x = Number(cmd[1] ?? 0);
      const y = Number(cmd[2] ?? 0);
      cur = { x, y };
      start = { x, y };
    } else if (type === CMD_LINE) {
      const x = Number(cmd[1] ?? 0);
      const y = Number(cmd[2] ?? 0);
      if (cur) pushSegment(cur.x, cur.y, x, y);
      cur = { x, y };
      if (!start) start = { x, y };
    } else if (type === CMD_QUAD) {
      const cx = Number(cmd[1] ?? 0);
      const cy = Number(cmd[2] ?? 0);
      const x = Number(cmd[3] ?? 0);
      const y = Number(cmd[4] ?? 0);
      if (cur) {
        let px = cur.x;
        let py = cur.y;
        for (let i = 1; i <= CURVE_STEPS; i++) {
          const t = i / CURVE_STEPS;
          const u = 1 - t;
          const nx = u * u * cur.x + 2 * u * t * cx + t * t * x;
          const ny = u * u * cur.y + 2 * u * t * cy + t * t * y;
          pushSegment(px, py, nx, ny);
          px = nx;
          py = ny;
        }
      }
      cur = { x, y };
    } else if (type === CMD_CONIC) {
      const cx = Number(cmd[1] ?? 0);
      const cy = Number(cmd[2] ?? 0);
      const x = Number(cmd[3] ?? 0);
      const y = Number(cmd[4] ?? 0);
      const w = Number(cmd[5] ?? 1);
      if (cur) {
        let px = cur.x;
        let py = cur.y;
        for (let i = 1; i <= CURVE_STEPS; i++) {
          const t = i / CURVE_STEPS;
          const u = 1 - t;
          const w0 = u * u;
          const w1 = 2 * u * t * w;
          const w2 = t * t;
          const den = w0 + w1 + w2 || 1;
          const nx = (w0 * cur.x + w1 * cx + w2 * x) / den;
          const ny = (w0 * cur.y + w1 * cy + w2 * y) / den;
          pushSegment(px, py, nx, ny);
          px = nx;
          py = ny;
        }
      }
      cur = { x, y };
    } else if (type === CMD_CUBIC) {
      const cx1 = Number(cmd[1] ?? 0);
      const cy1 = Number(cmd[2] ?? 0);
      const cx2 = Number(cmd[3] ?? 0);
      const cy2 = Number(cmd[4] ?? 0);
      const x = Number(cmd[5] ?? 0);
      const y = Number(cmd[6] ?? 0);
      if (cur) {
        let px = cur.x;
        let py = cur.y;
        for (let i = 1; i <= CURVE_STEPS; i++) {
          const t = i / CURVE_STEPS;
          const u = 1 - t;
          const nx = u * u * u * cur.x + 3 * u * u * t * cx1 + 3 * u * t * t * cx2 + t * t * t * x;
          const ny = u * u * u * cur.y + 3 * u * u * t * cy1 + 3 * u * t * t * cy2 + t * t * t * y;
          pushSegment(px, py, nx, ny);
          px = nx;
          py = ny;
        }
      }
      cur = { x, y };
    } else if (type === CMD_CLOSE) {
      if (cur && start) {
        pushSegment(cur.x, cur.y, start.x, start.y);
        cur = { ...start };
      }
    }
  }

  return segments;
}

function extractRichText(nodes: unknown): string {
  if (!Array.isArray(nodes)) return "";
  return nodes
    .map((node) => {
      if (!node || typeof node !== "object") return "";
      const record = node as { text?: unknown; children?: unknown };
      if (typeof record.text === "string") return record.text;
      return extractRichText(record.children);
    })
    .join("")
    .trim();
}

export function getTokenLabel(item: Image): string {
  const name = typeof item.name === "string" ? item.name.trim() : "";
  if (name) return name;
  const plain = typeof item.text?.plainText === "string" ? item.text.plainText.trim() : "";
  if (plain) return plain;
  const rich = extractRichText(item.text?.richText);
  if (rich) return rich;
  return "Token";
}

export const PORTRAIT_STATUS_LABELS: Record<PortraitStatus, string> = {
  portrait: "Custom portrait",
  image: "Still image fallback",
  video: "Video first frame",
  placeholder: "Letter placeholder",
};

const IMAGE_URL = /\.(?:avif|bmp|gif|jpe?g|png|svg|webp)(?:$|[?#])/i;
const VIDEO_URL = /\.(?:m4v|mov|mp4|ogv|webm)(?:$|[?#])/i;

/** Resolves portrait metadata first, then safe still fallbacks for top-down token art. */
export function getTokenArt(
  item: Image,
): Pick<Token, "textureUrl" | "textureKind" | "portraitStatus"> {
  const rawPortrait = item.metadata?.[PORTRAIT_KEY];
  if (typeof rawPortrait === "string" && rawPortrait.trim()) {
    return { textureUrl: rawPortrait.trim(), textureKind: "image", portraitStatus: "portrait" };
  }

  const url = item.image?.url;
  const mime = item.image?.mime?.toLowerCase() ?? "";
  if (url && (mime.startsWith("image/") || IMAGE_URL.test(url))) {
    return { textureUrl: url, textureKind: "image", portraitStatus: "image" };
  }
  if (url && (mime.startsWith("video/") || VIDEO_URL.test(url))) {
    return { textureUrl: url, textureKind: "video", portraitStatus: "video" };
  }
  return { portraitStatus: "placeholder" };
}

function normalizeDpi(dpi: number | undefined): number {
  return typeof dpi === "number" && Number.isFinite(dpi) && dpi > 0 ? dpi : DEFAULT_DPI;
}

function isImageItem(item: Item): item is Image {
  return item.type === "IMAGE";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function getDynamicFogVisionRange(metadata: Item["metadata"], dpi: number): number | undefined {
  const rawLight = metadata[DYNAMIC_FOG_LIGHT_KEY];
  if (!isRecord(rawLight)) return undefined;
  const radius = rawLight["attenuationRadius"];
  if (typeof radius !== "number" || !Number.isFinite(radius) || radius <= 0) return undefined;
  return radius / dpi;
}

export function isTokenItem(item: Item): item is Image {
  return isImageItem(item) && TOKEN_LAYERS.has(item.layer);
}

function computeSceneGrid(tokens: Token[], maps: MapFloor[]): GridInfo {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (const m of maps) {
    const hw = (m.width * Math.abs(m.scaleX)) / 2;
    const hh = (m.height * Math.abs(m.scaleY)) / 2;
    const rad = (m.rotationDeg * Math.PI) / 180;
    const cos = Math.abs(Math.cos(rad));
    const sin = Math.abs(Math.sin(rad));
    const ox = m.offsetX * m.scaleX;
    const oz = m.offsetZ * m.scaleY;
    const cx = m.x + ox * Math.cos(rad) - oz * Math.sin(rad);
    const cz = m.z + ox * Math.sin(rad) + oz * Math.cos(rad);
    const rx = hw * cos + hh * sin;
    const rz = hw * sin + hh * cos;
    minX = Math.min(minX, cx - rx);
    maxX = Math.max(maxX, cx + rx);
    minZ = Math.min(minZ, cz - rz);
    maxZ = Math.max(maxZ, cz + rz);
  }

  for (const t of tokens) {
    minX = Math.min(minX, t.x - 1);
    maxX = Math.max(maxX, t.x + 1);
    minZ = Math.min(minZ, t.z - 1);
    maxZ = Math.max(maxZ, t.z + 1);
  }

  if (!Number.isFinite(minX)) return { size: 40, divisions: 40, centerX: 0, centerZ: 0 };

  // Keep grid center on integer cell boundaries so grid lines align with Owlbear's origin.
  const centerX = Math.round((minX + maxX) / 2);
  const centerZ = Math.round((minZ + maxZ) / 2);
  const span = Math.max(maxX - minX, maxZ - minZ) + 8;
  const size = Math.max(40, Math.ceil(span / 2) * 2);
  return { size, divisions: size, centerX, centerZ };
}

function getTokenSizeCells(item: Image): number {
  const itemDpi = normalizeDpi(item.grid?.dpi);
  const w = (item.image?.width ?? itemDpi) * Math.abs(item.scale?.x ?? 1);
  const h = (item.image?.height ?? itemDpi) * Math.abs(item.scale?.y ?? 1);
  const size = Math.max(w, h) / itemDpi;
  return Number.isFinite(size) && size > 0 ? size : 1;
}

/** Converts raw Owlbear scene items and DPI into 3D tokens, map planes, and grid bounds. */
export function buildSceneFromItems(items: Item[], rawDpi: number): SceneData {
  const dpi = normalizeDpi(rawDpi);
  const imageItems = items.filter(isImageItem);

  const tokens: Token[] = items
    .filter((i) => (isImageItem(i) && TOKEN_LAYERS.has(i.layer)) || i.layer === "PROP")
    .map((i, idx) => {
      const rawHeight = i.metadata?.[HEIGHT_KEY] ?? i.metadata?.[LEGACY_HEIGHT_KEY] ?? 0;
      const h = Number(rawHeight);
      const visionRangeCells =
        i.layer === "CHARACTER" ? getDynamicFogVisionRange(i.metadata, dpi) : undefined;
      const image = isImageItem(i) ? i : undefined;
      const visibleLabel =
        typeof image?.text?.plainText === "string" ? image.text.plainText.trim() : "";
      const model = i.layer === "PROP" ? parseModelConfig(i.metadata?.[MODEL_KEY]) : undefined;
      const rawStandeeScale = i.metadata?.[STANDEE_SCALE_KEY];
      const standeeScale =
        typeof rawStandeeScale === "number" &&
        Number.isFinite(rawStandeeScale) &&
        rawStandeeScale >= MIN_STANDEE_SCALE &&
        rawStandeeScale <= MAX_STANDEE_SCALE
          ? rawStandeeScale
          : undefined;
      return {
        id: i.id,
        name: image ? getTokenLabel(image) : i.name || "Prop",
        layer: i.layer,
        ...(model ? { model } : {}),
        ...(visibleLabel ? { visibleLabel } : {}),
        x: i.position.x / dpi,
        z: i.position.y / dpi,
        height: Number.isFinite(h) ? h : 0,
        sizeCells: model ? model.sizeFt / FEET_PER_CELL : image ? getTokenSizeCells(image) : 1,
        ...(standeeScale !== undefined ? { standeeScale } : {}),
        color: PALETTE[idx % PALETTE.length] ?? "#888",
        visible: i.visible !== false,
        ...(visionRangeCells !== undefined ? { visionRangeCells } : {}),
        ...(image ? getTokenArt(image) : { portraitStatus: "placeholder" as const }),
      };
    });

  const maps: MapFloor[] = imageItems
    .filter((i) => i.layer === "MAP")
    .sort((a, b) => a.zIndex - b.zIndex)
    .map((i) => {
      const itemDpi = normalizeDpi(i.grid?.dpi);
      const rawW = i.image?.width ?? 0;
      const rawH = i.image?.height ?? 0;
      const imgW = rawW > 0 ? rawW : itemDpi;
      const imgH = rawH > 0 ? rawH : itemDpi;
      const offX = i.grid?.offset?.x ?? 0;
      const offY = i.grid?.offset?.y ?? 0;
      return {
        id: i.id,
        name: getTokenLabel(i),
        url: i.image?.url ?? "",
        visible: i.visible !== false,
        imageWidth: rawW,
        imageHeight: rawH,
        x: i.position.x / dpi,
        z: i.position.y / dpi,
        width: imgW / itemDpi,
        height: imgH / itemDpi,
        offsetX: (imgW / 2 - offX) / itemDpi,
        offsetZ: (imgH / 2 - offY) / itemDpi,
        scaleX: i.scale?.x ?? 1,
        scaleY: i.scale?.y ?? 1,
        rotationDeg: i.rotation ?? 0,
        props: parseMapProps(i.metadata?.[MAP_PROPS_KEY]),
      };
    });

  const wallItems = items.filter((i): i is Path => i.type === "PATH" && i.layer === "FOG");
  const mapWallSegments = (
    segments: ReturnType<typeof buildFogPathSegments>,
    item: Path,
  ): WallSegment[] =>
    segments.map((segment) => ({
      id: segment.id,
      name: segment.name,
      x1: segment.start[0],
      z1: segment.start[1],
      x2: segment.end[0],
      z2: segment.end[1],
      overrides: parseWallAppearanceOverrides(item.metadata?.[WALL_APPEARANCE_KEY]),
      ...(segment.isDoor ? { isDoor: true, doorOpen: segment.doorOpen === true } : {}),
      ...(segment.blockHeightRatio !== undefined
        ? { blockHeightRatio: segment.blockHeightRatio }
        : {}),
    }));
  const walls = wallItems.flatMap((item) =>
    mapWallSegments(buildFogPathSegments([item], dpi), item),
  );
  const nativeWallSegments = buildWallItemSegments(items, dpi);
  const visionWalls = wallItems.flatMap((item) =>
    mapWallSegments(buildFogBlockingSegments([item], dpi), item),
  );
  const nativeBlockingSegments = buildBlockingWallItemSegments(items, dpi);
  const effectWalls = wallItems.flatMap((item) =>
    mapWallSegments(buildFogLineOfEffectSegments([item], dpi), item),
  );
  const nativeWallIds = new Set(nativeWallSegments.map((segment) => segment.id));

  return {
    tokens,
    maps,
    walls: [...walls, ...nativeWallSegments.map((segment) => ({
      id: segment.id,
      name: segment.name,
      x1: segment.start[0],
      z1: segment.start[1],
      x2: segment.end[0],
      z2: segment.end[1],
      overrides: {},
    }))],
    visionWalls: [
      ...visionWalls,
      ...nativeBlockingSegments.map((segment) => ({
        id: segment.id,
        name: segment.name,
        x1: segment.start[0],
        z1: segment.start[1],
        x2: segment.end[0],
        z2: segment.end[1],
        overrides: {},
      })),
    ],
    effectWalls: [
      ...effectWalls,
      ...nativeBlockingSegments.map((segment) => ({
        id: segment.id,
        name: segment.name,
        x1: segment.start[0],
        z1: segment.start[1],
        x2: segment.end[0],
        z2: segment.end[1],
        overrides: {},
      })),
    ],
    wallItemCount: wallItems.length + nativeWallIds.size,
    grid: computeSceneGrid(tokens, maps),
    source: "owlbear",
  };
}

function formatInitError(error: unknown): Error {
  return new Error(
    `Owlbear initialization failed: ${error instanceof Error ? error.message : String(error)}`,
    { cause: error },
  );
}

export async function loadPlayerRole(): Promise<"GM" | "PLAYER" | undefined> {
  try {
    if (!OBR.isAvailable) return undefined;
    await obrReady();
    return await OBR.player.getRole();
  } catch (error) {
    throw formatInitError(error);
  }
}

export async function waitForSceneReady(isCancelled?: () => boolean): Promise<boolean> {
  if (typeof OBR.scene.isReady !== "function") return true;
  if (await OBR.scene.isReady()) return true;
  if (typeof OBR.scene.onReadyChange !== "function") return false;
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const stop = OBR.scene.onReadyChange((ready) => {
      if (isCancelled?.()) {
        if (!settled) {
          settled = true;
          stop();
          resolve(false);
        }
        return;
      }
      if (ready && !settled) {
        settled = true;
        stop();
        resolve(true);
      }
    });
  });
}

/** Loads tokens and map from Owlbear Rodeo when running as an extension, else mock data. */
export async function loadSceneData(): Promise<SceneData> {
  try {
    if (!OBR.isAvailable) {
      return {
        tokens: MOCK_TOKENS,
        maps: [],
        walls: [],
        visionWalls: [],
        effectWalls: [],
        wallItemCount: 0,
        grid: MOCK_GRID,
        source: "mock",
        reason: "Owlbear Rodeo not detected",
      };
    }
    await obrReady();
    const sceneReady = await waitForSceneReady();
    if (!sceneReady) {
      return {
        tokens: MOCK_TOKENS,
        maps: [],
        walls: [],
        visionWalls: [],
        effectWalls: [],
        wallItemCount: 0,
        grid: MOCK_GRID,
        source: "mock",
        reason: "waiting for Owlbear scene",
      };
    }
    const [items, dpi] = await Promise.all([OBR.scene.items.getItems(), OBR.scene.grid.getDpi()]);
    return buildSceneFromItems(items, dpi);
  } catch (error) {
    throw formatInitError(error);
  }
}

/** Subscribes to live Owlbear scene updates (waiting for SDK + scene readiness) and returns an unsubscribe callback. */
export function subscribeSceneData(
  onData: (data: SceneData) => void,
  onError: (error: unknown) => void,
): () => void {
  if (!OBR.isAvailable) {
    onData({
      tokens: MOCK_TOKENS,
      maps: [],
      walls: [],
      visionWalls: [],
      effectWalls: [],
      wallItemCount: 0,
      grid: MOCK_GRID,
      source: "mock",
      reason: "Owlbear Rodeo not detected",
    });
    return () => {};
  }

  let active = true;
  let stopItems: (() => void) | null = null;
  let stopGrid: (() => void) | null = null;
  let stopReady: (() => void) | null = null;
  let currentDpi = DEFAULT_DPI;
  let currentItems: Item[] = [];

  const clearSceneListeners = () => {
    stopItems?.();
    stopItems = null;
    stopGrid?.();
    stopGrid = null;
  };

  const attachLiveScene = async () => {
    try {
      const [items, dpi] = await Promise.all([OBR.scene.items.getItems(), OBR.scene.grid.getDpi()]);
      if (!active) return;
      currentDpi = normalizeDpi(dpi);
      currentItems = items;
      onData(buildSceneFromItems(currentItems, currentDpi));

      if (typeof OBR.scene.items.onChange === "function") {
        stopItems = OBR.scene.items.onChange((nextItems) => {
          if (!active) return;
          currentItems = nextItems;
          onData(buildSceneFromItems(currentItems, currentDpi));
        });
      }
      if (typeof OBR.scene.grid.onChange === "function") {
        stopGrid = OBR.scene.grid.onChange((nextGrid) => {
          if (!active) return;
          currentDpi = normalizeDpi(nextGrid.dpi);
          onData(buildSceneFromItems(currentItems, currentDpi));
        });
      }
    } catch (error) {
      if (active) onError(formatInitError(error));
    }
  };

  const start = async () => {
    try {
      onData({
        tokens: MOCK_TOKENS,
        maps: [],
        walls: [],
        visionWalls: [],
        effectWalls: [],
        wallItemCount: 0,
        grid: MOCK_GRID,
        source: "mock",
        reason: "waiting for Owlbear Rodeo",
      });
      await obrReady();
      if (!active) return;

      const readyNow = typeof OBR.scene.isReady === "function" ? await OBR.scene.isReady() : true;
      if (!active) return;

      if (readyNow) {
        await attachLiveScene();
      } else {
        onData({
          tokens: MOCK_TOKENS,
          maps: [],
          walls: [],
          visionWalls: [],
          effectWalls: [],
          wallItemCount: 0,
          grid: MOCK_GRID,
          source: "mock",
          reason: "waiting for Owlbear scene",
        });
      }

      if (typeof OBR.scene.onReadyChange === "function") {
        stopReady = OBR.scene.onReadyChange((ready) => {
          if (!active) return;
          clearSceneListeners();
          if (ready) {
            void attachLiveScene();
          } else {
            onData({
              tokens: MOCK_TOKENS,
              maps: [],
              walls: [],
              visionWalls: [],
              effectWalls: [],
              wallItemCount: 0,
              grid: MOCK_GRID,
              source: "mock",
              reason: "waiting for Owlbear scene",
            });
          }
        });
      }
    } catch (error) {
      if (active) onError(formatInitError(error));
    }
  };

  void start();

  return () => {
    active = false;
    stopReady?.();
    stopReady = null;
    clearSceneListeners();
  };
}
