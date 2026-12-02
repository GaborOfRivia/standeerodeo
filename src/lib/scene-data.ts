import type { Image, Item } from "@owlbear-rodeo/sdk";
import { buildFogPathSegments, type WallSegment } from "./wall-geometry";
import OBR, { obrReady } from "./obr-sdk";

export type PortraitStatus = "portrait" | "image" | "video" | "placeholder";
export type Token = {
  id: string;
  name: string;
  x: number;
  z: number;
  height: number;
  color: string;
  textureUrl?: string;
  textureKind?: "image" | "video";
  portraitStatus: PortraitStatus;
};
export type MapFloor = {
  id: string;
  url: string;
  x: number;
  z: number;
  width: number;
  height: number;
  offsetX: number;
  offsetZ: number;
  scaleX: number;
  scaleY: number;
  rotationDeg: number;
};
export type GridInfo = { size: number; divisions: number; centerX?: number; centerZ?: number };
export type SceneData = { tokens: Token[]; maps: MapFloor[]; walls: WallSegment[]; wallItemCount: number; grid: GridInfo; source: "owlbear" | "mock"; reason?: string };

export const MOCK_GRID: GridInfo = { size: 20, divisions: 20 };
export const MOCK_TOKENS: Token[] = [
  { id: "1", name: "Knight", x: -3, z: 2, height: 0, color: "#c0392b", portraitStatus: "placeholder" },
  { id: "2", name: "Wizard", x: 1, z: -2, height: 2, color: "#2e5aa8", portraitStatus: "placeholder" },
  { id: "3", name: "Rogue", x: 4, z: 3, height: 1, color: "#3a7d44", portraitStatus: "placeholder" },
  { id: "4", name: "Dragon", x: -1, z: -5, height: 5, color: "#8e44ad", portraitStatus: "placeholder" },
  { id: "5", name: "Cleric", x: 2, z: 5, height: 0.5, color: "#d68910", portraitStatus: "placeholder" },
];

const PALETTE = ["#c0392b", "#2e5aa8", "#3a7d44", "#8e44ad", "#d68910"];
const TOKEN_LAYERS = new Set<Item["layer"]>(["CHARACTER", "MOUNT", "PROP"]);
export const HEIGHT_KEY = "standee/height";
export const PORTRAIT_KEY = "standee/portrait";
const LEGACY_HEIGHT_KEY = "standee3d/height";
export const FEET_PER_CELL = 5;
const DEFAULT_DPI = 150;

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
export function getTokenArt(item: Image): Pick<Token, "textureUrl" | "textureKind" | "portraitStatus"> {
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

/** Converts raw Owlbear scene items and DPI into 3D tokens, map planes, and grid bounds. */
export function buildSceneFromItems(items: Item[], rawDpi: number): SceneData {
  const dpi = normalizeDpi(rawDpi);
  const imageItems = items.filter(isImageItem);

  const tokens: Token[] = imageItems
    .filter((i) => TOKEN_LAYERS.has(i.layer))
    .map((i, idx) => {
      const rawHeight = i.metadata?.[HEIGHT_KEY] ?? i.metadata?.[LEGACY_HEIGHT_KEY] ?? 0;
      const h = Number(rawHeight);
      return {
        id: i.id,
        name: getTokenLabel(i),
        x: i.position.x / dpi,
        z: i.position.y / dpi,
        height: Number.isFinite(h) ? h : 0,
        color: PALETTE[idx % PALETTE.length] ?? "#888",
        ...getTokenArt(i),
      };
    });

  const maps: MapFloor[] = imageItems
    .filter((i) => i.layer === "MAP" && Boolean(i.image?.url))
    .sort((a, b) => a.zIndex - b.zIndex)
    .map((i) => {
      const itemDpi = normalizeDpi(i.grid?.dpi);
      const imgW = i.image.width > 0 ? i.image.width : itemDpi;
      const imgH = i.image.height > 0 ? i.image.height : itemDpi;
      const offX = i.grid?.offset?.x ?? 0;
      const offY = i.grid?.offset?.y ?? 0;
      return {
        id: i.id,
        url: i.image.url,
        x: i.position.x / dpi,
        z: i.position.y / dpi,
        width: imgW / itemDpi,
        height: imgH / itemDpi,
        offsetX: (imgW / 2 - offX) / itemDpi,
        offsetZ: (imgH / 2 - offY) / itemDpi,
        scaleX: i.scale?.x ?? 1,
        scaleY: i.scale?.y ?? 1,
        rotationDeg: i.rotation ?? 0,
      };
    });

  const wallItems = items.filter((item) => item.type === "PATH" && item.layer === "FOG");
  const walls = buildFogPathSegments(wallItems, dpi);
  return { tokens, maps, walls, wallItemCount: wallItems.length, grid: computeSceneGrid(tokens, maps), source: "owlbear" };
}

function formatInitError(error: unknown): Error {
  return new Error(`Owlbear initialization failed: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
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

async function waitForSceneReady(isCancelled?: () => boolean): Promise<boolean> {
  if (typeof OBR.scene.isReady !== "function") return true;
  if (await OBR.scene.isReady()) return true;
  if (typeof OBR.scene.onReadyChange !== "function") return false;
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const stop = OBR.scene.onReadyChange((ready) => {
      if (isCancelled?.()) {
        if (!settled) { settled = true; stop(); resolve(false); }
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
      return { tokens: MOCK_TOKENS, maps: [], walls: [], wallItemCount: 0, grid: MOCK_GRID, source: "mock", reason: "Owlbear Rodeo not detected" };
    }
    await obrReady();
    const sceneReady = await waitForSceneReady();
    if (!sceneReady) {
      return { tokens: MOCK_TOKENS, maps: [], walls: [], wallItemCount: 0, grid: MOCK_GRID, source: "mock", reason: "waiting for Owlbear scene" };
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
    onData({ tokens: MOCK_TOKENS, maps: [], grid: MOCK_GRID, source: "mock", reason: "Owlbear Rodeo not detected" });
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
      onData({ tokens: MOCK_TOKENS, maps: [], grid: MOCK_GRID, source: "mock", reason: "waiting for Owlbear Rodeo" });
      await obrReady();
      if (!active) return;

      const readyNow = typeof OBR.scene.isReady === "function" ? await OBR.scene.isReady() : true;
      if (!active) return;

      if (readyNow) {
        await attachLiveScene();
      } else {
        onData({ tokens: MOCK_TOKENS, maps: [], grid: MOCK_GRID, source: "mock", reason: "waiting for Owlbear scene" });
      }

      if (typeof OBR.scene.onReadyChange === "function") {
        stopReady = OBR.scene.onReadyChange((ready) => {
          if (!active) return;
          clearSceneListeners();
          if (ready) {
            void attachLiveScene();
          } else {
            onData({ tokens: MOCK_TOKENS, maps: [], grid: MOCK_GRID, source: "mock", reason: "waiting for Owlbear scene" });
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
