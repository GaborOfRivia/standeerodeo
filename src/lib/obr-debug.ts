// Read-only Owlbear inspection: only get* calls, never add/update/delete.
import type { Image, Item, Path } from "@owlbear-rodeo/sdk";
import OBR, { obrReady } from "./obr-sdk";
import type { ModelConfig } from "./model-props";
import {
  buildSceneFromItems,
  DOORS_METADATA_KEY,
  getTokenArt,
  getTokenLabel,
  type PortraitStatus,
} from "./scene-data";

export const DEBUG_TIMEOUT_MS = 30_000;

export class SceneReadyTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`Waiting for the scene… (timed out after ${timeoutMs / 1000}s)`);
    this.name = "SceneReadyTimeoutError";
  }
}

async function waitForDebugSceneReady(timeoutMs: number): Promise<void> {
  await obrReady();

  return new Promise<void>((resolve, reject) => {
    let settled = false;
    let stop = () => {};
    let unsubscribe: (() => void) | undefined;
    let readyFromEvent = false;

    const finish = (error?: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      stop();
      if (error !== undefined) reject(error);
      else resolve();
    };

    const timer = setTimeout(() => {
      stop();
      if (settled) return;
      settled = true;
      reject(new SceneReadyTimeoutError(timeoutMs));
    }, timeoutMs);

    if (typeof OBR.scene.onReadyChange === "function") {
      unsubscribe = OBR.scene.onReadyChange((ready) => {
        if (!ready) return;
        if (!unsubscribe) {
          readyFromEvent = true;
          return;
        }
        finish();
      });
      stop = unsubscribe;
      if (readyFromEvent) finish();
    }

    // Subscribe before checking: this closes the gap where readiness changes
    // between the state check and event registration.
    void OBR.scene.isReady().then((ready) => {
      if (ready) finish();
    }).catch((error: unknown) => finish(error));
  });
}

export type DebugStepId =
  | "scene_ready"
  | "items_read"
  | "map_found"
  | "image_fetched"
  | "downscaled"
  | "texture_created";

export type DebugStepStatus = "pending" | "running" | "ok" | "fallback" | "failed";

export type DebugTimelineStep = {
  id: DebugStepId;
  label: string;
  status: DebugStepStatus;
  detail?: string;
};

export type DebugItem = { id: string; type: string; layer: string; zIndex: number; points?: number; metadataKeys: string[] };
export type DebugGroup = { type: string; layer: string; count: number };
export type DebugMapItem = {
  id: string;
  name: string;
  url: string;
  imageWidth: number;
  imageHeight: number;
  x: number;
  z: number;
  scaleX: number;
  scaleY: number;
  rotation: number;
  gridDpi: number;
};
export type DebugTokenItem = {
  id: string;
  name: string;
  layer: string;
  url: string;
  x: number;
  z: number;
  height: number;
  portraitStatus: PortraitStatus;
  model?: ModelConfig;
};

export type DebugDoorSample = {
  id: string;
  name: string;
  type: string;
  layer: string;
  value: unknown;
};

export const FORECAST_ITEM_METADATA_KEY = "rodeo.owlbear.forecast-item";

export type DebugFogDoorItem = {
  id: string;
  name: string;
  zIndex: number;
  doors: unknown;
  commands: unknown[];
  position: { x: number; y: number };
  hasForecast: boolean;
  forecast: unknown;
};

export type DebugData =
  | { available: false }
  | {
      available: true;
      role: string;
      dpi: number;
      scale: string;
      gridType: string;
      total: number;
      groups: DebugGroup[];
      relevant: DebugItem[];
      maps: DebugMapItem[];
      tokens: DebugTokenItem[];
      wallItemCount: number;
      wallSegmentCount: number;
      doorSamples: DebugDoorSample[];
      doorKeyItemCount: number;
      fogDoorItemCount: number;
      fogDoorSamples: DebugFogDoorItem[];
      forecastSample: { id: string; value: unknown } | null;
      steps: DebugTimelineStep[];
    };

export function createInitialDebugSteps(): DebugTimelineStep[] {
  return [
    { id: "scene_ready", label: "scene ready", status: "pending" },
    { id: "items_read", label: "items read", status: "pending" },
    { id: "map_found", label: "map found", status: "pending" },
    { id: "image_fetched", label: "image fetched", status: "pending" },
    { id: "downscaled", label: "downscaled", status: "pending" },
    { id: "texture_created", label: "texture created", status: "pending" },
  ];
}

export async function loadDebugData(options?: {
  onProgress?: (steps: DebugTimelineStep[]) => void;
  timeoutMs?: number;
}): Promise<DebugData> {
  const steps = createInitialDebugSteps();
  const timeoutMs = options?.timeoutMs ?? DEBUG_TIMEOUT_MS;

  const updateStep = (id: DebugStepId, status: DebugStepStatus, detail?: string) => {
    const step = steps.find((s) => s.id === id);
    if (!step) return;
    step.status = status;
    if (detail !== undefined) step.detail = detail;
    else delete step.detail;
    options?.onProgress?.(steps.map((s) => ({ ...s })));
  };

  const run = async (): Promise<DebugData> => {
    if (!OBR.isAvailable) return { available: false };

    updateStep("scene_ready", "running");
    try {
      await waitForDebugSceneReady(timeoutMs);
      updateStep("scene_ready", "ok");
    } catch (error) {
      if (error instanceof SceneReadyTimeoutError) {
        updateStep("scene_ready", "running", "Waiting for the scene…");
        throw error;
      }
      const msg = error instanceof Error ? error.message : String(error);
      updateStep("scene_ready", "failed", msg);
      throw new Error(`Owlbear initialization failed: ${msg}`, { cause: error });
    }
    let role = "";
    let dpi = 150;
    let scaleRaw = "";
    let gridType = "";
    let items: Item[] = [];

    updateStep("items_read", "running");
    try {
      const [r, d, s, gt, it] = await Promise.all([
        OBR.player.getRole(),
        OBR.scene.grid.getDpi(),
        OBR.scene.grid.getScale(),
        OBR.scene.grid.getType(),
        OBR.scene.items.getItems(),
      ]);
      role = r;
      dpi = d;
      scaleRaw = s.raw;
      gridType = gt;
      items = it;
      updateStep("items_read", "ok", `${items.length} items`);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      updateStep("items_read", "failed", msg);
      throw new Error(`Owlbear initialization failed: ${msg}`, { cause: error });
    }

    const safeDpi = typeof dpi === "number" && Number.isFinite(dpi) && dpi > 0 ? dpi : 150;

    let maps: DebugMapItem[] = [];
    updateStep("map_found", "running");
    try {
      const rawMaps = items.filter((i): i is Image => i.type === "IMAGE" && i.layer === "MAP");
      maps = [...rawMaps]
        .sort((a, b) => a.zIndex - b.zIndex)
        .map((i) => ({
          id: i.id,
          name: getTokenLabel(i),
          url: i.image?.url ?? "",
          imageWidth: i.image?.width ?? 0,
          imageHeight: i.image?.height ?? 0,
          x: i.position.x / safeDpi,
          z: i.position.y / safeDpi,
          scaleX: i.scale?.x ?? 1,
          scaleY: i.scale?.y ?? 1,
          rotation: i.rotation ?? 0,
          gridDpi: i.grid?.dpi ?? safeDpi,
        }));
      updateStep("map_found", "ok", `${maps.length} map item${maps.length === 1 ? "" : "s"}`);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      updateStep("map_found", "failed", msg);
      throw new Error(`Owlbear initialization failed: ${msg}`, { cause: error });
    }

    const groupMap = new Map<string, DebugGroup>();
    const relevant: DebugItem[] = [];
    for (const i of items) {
      const k = `${i.type}|${i.layer}`;
      const g = groupMap.get(k) ?? { type: i.type, layer: i.layer, count: 0 };
      g.count++;
      groupMap.set(k, g);
      if (i.type === "WALL" || i.layer === "FOG") {
        const pts = (i as { points?: unknown }).points;
        const d: DebugItem = { id: i.id, type: i.type, layer: i.layer, zIndex: i.zIndex, metadataKeys: Object.keys(i.metadata ?? {}) };
        if (Array.isArray(pts)) d.points = pts.length;
        relevant.push(d);
      }
    }
    const groups = [...groupMap.values()].sort((a, b) => b.count - a.count);

    const itemById = new Map(items.map((i) => [i.id, i]));
    const scene = buildSceneFromItems(items, safeDpi);
    const tokens: DebugTokenItem[] = scene.tokens.map((t) => {
      const rawItem = itemById.get(t.id);
      const portraitStatus = rawItem && rawItem.type === "IMAGE" ? getTokenArt(rawItem as Image).portraitStatus : t.portraitStatus;
      return {
        id: t.id,
        name: t.name,
        layer: rawItem?.layer ?? "CHARACTER",
        url: t.textureUrl ?? "",
        x: t.x,
        z: t.z,
        height: t.height,
        portraitStatus,
        ...(t.model ? { model: t.model } : {}),
      };
    });

    const doorSamples: DebugDoorSample[] = [];
    for (const i of items) {
      if (doorSamples.length >= 3) break;
      const doorMeta = i.metadata?.[DOORS_METADATA_KEY];
      if (doorMeta !== undefined) {
        doorSamples.push({
          id: i.id,
          name: i.name || i.id,
          type: i.type,
          layer: i.layer,
          value: doorMeta,
        });
      }
    }

    const hasDoorsKey = (i: Item) => DOORS_METADATA_KEY in (i.metadata ?? {});
    const doorKeyItems = items.filter(hasDoorsKey);
    const fogDoorItems = doorKeyItems.filter((i): i is Path => i.type === "PATH" && i.layer === "FOG");
    const fogDoorSamples: DebugFogDoorItem[] = fogDoorItems.slice(0, 3).map((i) => {
      const meta = i.metadata ?? {};
      const hasForecast = FORECAST_ITEM_METADATA_KEY in meta;
      return {
        id: i.id,
        name: i.name || i.id,
        zIndex: i.zIndex,
        doors: meta[DOORS_METADATA_KEY],
        commands: Array.isArray(i.commands) ? i.commands : [],
        position: { x: i.position?.x ?? 0, y: i.position?.y ?? 0 },
        hasForecast,
        forecast: hasForecast ? meta[FORECAST_ITEM_METADATA_KEY] : undefined,
      };
    });
    const forecastSource = fogDoorSamples.find((s) => s.hasForecast) ?? fogDoorSamples[0];
    const forecastSample = forecastSource ? { id: forecastSource.id, value: forecastSource.forecast } : null;

    return {
      available: true,
      role,
      dpi,
      scale: scaleRaw,
      gridType,
      total: items.length,
      groups,
      relevant,
      maps,
      tokens,
      wallItemCount: scene.wallItemCount,
      wallSegmentCount: scene.walls.length,
      doorSamples,
      doorKeyItemCount: doorKeyItems.length,
      fogDoorItemCount: fogDoorItems.length,
      fogDoorSamples,
      forecastSample,
      steps: steps.map((s) => ({ ...s })),
    };
  };

  return run();
}
