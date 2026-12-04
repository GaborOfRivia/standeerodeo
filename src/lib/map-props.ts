import type { Image } from "@owlbear-rodeo/sdk";
import OBR, { obrReady } from "./obr-sdk";
import type { MapFloor } from "./scene-data";

export const MAP_PROPS_KEY = "standee/map-props";

export const MAP_PROP_KINDS = [
  "tree",
  "plant",
  "chair",
  "table",
  "couch",
  "bed",
  "bench",
  "cabinet",
  "decoration",
] as const;

export type MapPropKind = (typeof MAP_PROP_KINDS)[number];

export type MapProp = {
  id: string;
  label: string;
  kind: MapPropKind;
  /** Position and footprint are normalized against the source map image. */
  u: number;
  v: number;
  widthFraction: number;
  depthFraction: number;
  heightFt: number;
};

export type MapPropCandidate = MapProp & {
  confidence: number;
  sourceClass: string;
  selected: boolean;
};

export type MapPropPosition = {
  x: number;
  z: number;
  width: number;
  depth: number;
  rotationDeg: number;
};

export type MapPropPlacementConfig = {
  mapId: string;
  kind: MapPropKind;
  widthCells: number;
  depthCells: number;
  heightFt: number;
};

type RawDetection = {
  bbox: [number, number, number, number];
  class: string;
  score: number;
};

export type MapPropTile = {
  x: number;
  y: number;
  width: number;
  height: number;
};

const DETECTION_TILE_SIZE = 768;

const DEFAULT_HEIGHTS: Record<MapPropKind, number> = {
  tree: 20,
  plant: 5,
  chair: 3,
  table: 3,
  couch: 3,
  bed: 2,
  bench: 3,
  cabinet: 5,
  decoration: 2,
};

export function getDefaultMapPropHeight(kind: MapPropKind): number {
  return DEFAULT_HEIGHTS[kind];
}

const COCO_CLASSES: Record<string, MapPropKind> = {
  "potted plant": "plant",
  backpack: "decoration",
  chair: "chair",
  couch: "couch",
  "dining table": "table",
  bed: "bed",
  bench: "bench",
  vase: "decoration",
  clock: "decoration",
  book: "decoration",
  bottle: "decoration",
  "wine glass": "decoration",
  cup: "decoration",
  bowl: "decoration",
  laptop: "decoration",
  mouse: "decoration",
  keyboard: "decoration",
  "teddy bear": "decoration",
  refrigerator: "cabinet",
  microwave: "cabinet",
  toaster: "cabinet",
  sink: "cabinet",
  toilet: "cabinet",
  tv: "cabinet",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isMapPropKind(value: unknown): value is MapPropKind {
  return typeof value === "string" && MAP_PROP_KINDS.includes(value as MapPropKind);
}

export function parseMapProps(value: unknown): MapProp[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry): MapProp[] => {
    if (!isRecord(entry)) return [];
    const { id, label, kind, u, v, widthFraction, depthFraction, heightFt } = entry;
    if (
      typeof id !== "string" ||
      id.length === 0 ||
      typeof label !== "string" ||
      !isMapPropKind(kind) ||
      typeof u !== "number" ||
      !Number.isFinite(u) ||
      u < 0 ||
      u > 1 ||
      typeof v !== "number" ||
      !Number.isFinite(v) ||
      v < 0 ||
      v > 1 ||
      typeof widthFraction !== "number" ||
      !Number.isFinite(widthFraction) ||
      widthFraction <= 0 ||
      widthFraction > 1 ||
      typeof depthFraction !== "number" ||
      !Number.isFinite(depthFraction) ||
      depthFraction <= 0 ||
      depthFraction > 1 ||
      typeof heightFt !== "number" ||
      !Number.isFinite(heightFt) ||
      heightFt <= 0 ||
      heightFt > 100
    )
      return [];
    return [{ id, label: label.slice(0, 100), kind, u, v, widthFraction, depthFraction, heightFt }];
  });
}

export function getMapPropPosition(map: MapFloor, prop: MapProp): MapPropPosition {
  const localX = ((prop.u - 0.5) * map.width + map.offsetX) * map.scaleX;
  const localZ = ((prop.v - 0.5) * map.height + map.offsetZ) * map.scaleY;
  const angle = (map.rotationDeg * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return {
    x: map.x + localX * cos - localZ * sin,
    z: map.z + localX * sin + localZ * cos,
    width: prop.widthFraction * map.width * Math.abs(map.scaleX),
    depth: prop.depthFraction * map.height * Math.abs(map.scaleY),
    rotationDeg: map.rotationDeg,
  };
}

export function createMapPropCandidate(
  detection: RawDetection,
  imageWidth: number,
  imageHeight: number,
  id: string = crypto.randomUUID(),
): MapPropCandidate | null {
  const kind = COCO_CLASSES[detection.class];
  if (!kind || imageWidth <= 0 || imageHeight <= 0) return null;
  const [x, y, width, height] = detection.bbox;
  if (![x, y, width, height, detection.score].every(Number.isFinite) || width <= 0 || height <= 0)
    return null;
  const u = Math.max(0, Math.min(1, (x + width / 2) / imageWidth));
  const v = Math.max(0, Math.min(1, (y + height / 2) / imageHeight));
  return {
    id,
    label: detection.class,
    sourceClass: detection.class,
    kind,
    u,
    v,
    widthFraction: Math.max(0.01, Math.min(1, width / imageWidth)),
    depthFraction: Math.max(0.01, Math.min(1, height / imageHeight)),
    heightFt: DEFAULT_HEIGHTS[kind],
    confidence: Math.max(0, Math.min(1, detection.score)),
    selected: false,
  };
}

export function createManualMapProp(
  map: MapFloor,
  worldX: number,
  worldZ: number,
  config: MapPropPlacementConfig,
  id: string = crypto.randomUUID(),
): MapProp | null {
  if (
    config.mapId !== map.id ||
    ![
      worldX,
      worldZ,
      map.x,
      map.z,
      map.width,
      map.height,
      map.offsetX,
      map.offsetZ,
      map.rotationDeg,
      map.scaleX,
      map.scaleY,
      config.widthCells,
      config.depthCells,
      config.heightFt,
    ].every(Number.isFinite) ||
    map.width <= 0 ||
    map.height <= 0 ||
    map.scaleX === 0 ||
    map.scaleY === 0 ||
    config.widthCells <= 0 ||
    config.depthCells <= 0 ||
    config.heightFt <= 0 ||
    config.heightFt > 100
  )
    return null;

  const angle = (map.rotationDeg * Math.PI) / 180;
  const dx = worldX - map.x;
  const dz = worldZ - map.z;
  const localX = dx * Math.cos(angle) + dz * Math.sin(angle);
  const localZ = -dx * Math.sin(angle) + dz * Math.cos(angle);
  const u = (localX / map.scaleX - map.offsetX) / map.width + 0.5;
  const v = (localZ / map.scaleY - map.offsetZ) / map.height + 0.5;
  const edgeTolerance = 1e-9;
  const widthFraction = config.widthCells / (map.width * Math.abs(map.scaleX));
  const depthFraction = config.depthCells / (map.height * Math.abs(map.scaleY));
  if (
    u < -edgeTolerance ||
    u > 1 + edgeTolerance ||
    v < -edgeTolerance ||
    v > 1 + edgeTolerance ||
    widthFraction <= 0 ||
    widthFraction > 1 ||
    depthFraction <= 0 ||
    depthFraction > 1 ||
    !isMapPropKind(config.kind)
  )
    return null;

  return {
    id,
    label: config.kind,
    kind: config.kind,
    u: u <= edgeTolerance ? 0 : u >= 1 - edgeTolerance ? 1 : u,
    v: v <= edgeTolerance ? 0 : v >= 1 - edgeTolerance ? 1 : v,
    widthFraction,
    depthFraction,
    heightFt: config.heightFt,
  };
}

export function getMapPropTileRegions(
  imageWidth: number,
  imageHeight: number,
  tileSize = DETECTION_TILE_SIZE,
): MapPropTile[] {
  if (
    ![imageWidth, imageHeight, tileSize].every(Number.isFinite) ||
    imageWidth <= 0 ||
    imageHeight <= 0 ||
    tileSize <= 0
  )
    return [];
  const step = Math.max(1, Math.floor(tileSize * 0.8));
  const getStarts = (length: number) => {
    if (length <= tileSize) return [0];
    const tileCount = Math.ceil((length - tileSize) / step) + 1;
    return Array.from({ length: tileCount }, (_, index) =>
      Math.round((index * (length - tileSize)) / (tileCount - 1)),
    );
  };
  return getStarts(imageHeight).flatMap((y) =>
    getStarts(imageWidth).map((x) => ({
      x,
      y,
      width: Math.min(tileSize, imageWidth - x),
      height: Math.min(tileSize, imageHeight - y),
    })),
  );
}

async function requireGm(): Promise<void> {
  if (!OBR.isAvailable) throw new Error("3D object saving is only available inside Owlbear Rodeo.");
  await obrReady();
  if ((await OBR.player.getRole()) !== "GM")
    throw new Error("Only the GM can save 3D map objects.");
}

async function updateMapProps(
  mapId: string,
  update: (current: MapProp[]) => MapProp[],
): Promise<void> {
  await requireGm();
  let foundMap = false;
  await OBR.scene.items.updateItems<Image>([mapId], (items) => {
    for (const item of items) {
      if (item.type !== "IMAGE" || item.layer !== "MAP") continue;
      foundMap = true;
      const current = parseMapProps(item.metadata[MAP_PROPS_KEY]);
      const updated = update(current);
      const parsed = parseMapProps(updated);
      if (parsed.length !== updated.length)
        throw new Error(
          "One or more 3D objects have invalid placement data and could not be saved.",
        );
      if (parsed.length > 0) item.metadata[MAP_PROPS_KEY] = parsed;
      else delete item.metadata[MAP_PROPS_KEY];
    }
  });
  if (!foundMap)
    throw new Error("The selected map could not be found in the current Owlbear scene.");
}

export async function saveMapProps(mapId: string, props: MapProp[]): Promise<void> {
  const parsed = parseMapProps(props);
  if (parsed.length !== props.length)
    throw new Error("One or more 3D objects have invalid placement data and could not be saved.");
  await updateMapProps(mapId, () => parsed);
}

export async function appendMapProps(mapId: string, props: MapProp[]): Promise<void> {
  const parsed = parseMapProps(props);
  if (parsed.length !== props.length)
    throw new Error("One or more 3D objects have invalid placement data and could not be saved.");
  await updateMapProps(mapId, (current) => [...current, ...parsed]);
}

export async function addMapProp(mapId: string, prop: MapProp): Promise<void> {
  await updateMapProps(mapId, (current) => {
    if (current.some((existing) => existing.id === prop.id))
      throw new Error("This 3D object is already saved on the map.");
    return [...current, prop];
  });
}

export async function updateMapProp(
  mapId: string,
  propId: string,
  changes: Partial<Pick<MapProp, "kind" | "heightFt">>,
): Promise<void> {
  let updated = false;
  await updateMapProps(mapId, (current) =>
    current.map((prop) => {
      if (prop.id !== propId) return prop;
      updated = true;
      return { ...prop, ...changes };
    }),
  );
  if (!updated) throw new Error("The selected 3D object is no longer on this map.");
}

export async function removeMapProp(mapId: string, propId: string): Promise<void> {
  let removed = false;
  await updateMapProps(mapId, (current) =>
    current.filter((prop) => {
      if (prop.id !== propId) return true;
      removed = true;
      return false;
    }),
  );
  if (!removed) throw new Error("The selected 3D object is no longer on this map.");
}

type DetectionModel = import("@tensorflow-models/coco-ssd").ObjectDetection;
let detectionModelPromise: Promise<DetectionModel> | null = null;

async function loadDetectionModel(): Promise<DetectionModel> {
  const tf = await import("@tensorflow/tfjs-core");
  await Promise.all([
    import("@tensorflow/tfjs-backend-webgl"),
    import("@tensorflow/tfjs-backend-cpu"),
  ]);
  if (!tf.getBackend()) {
    try {
      if (!(await tf.setBackend("webgl"))) await tf.setBackend("cpu");
    } catch (webglError) {
      try {
        if (!(await tf.setBackend("cpu"))) throw new Error("CPU backend was unavailable.");
      } catch (cpuError) {
        throw new Error(
          `Could not initialize browser inference (WebGL: ${String(webglError)}; CPU: ${String(cpuError)}).`,
        );
      }
    }
  }
  await tf.ready();
  const cocoSsd = await import("@tensorflow-models/coco-ssd");
  return cocoSsd.load({ base: "lite_mobilenet_v2" });
}

function getDetectionModel(): Promise<DetectionModel> {
  detectionModelPromise ??= loadDetectionModel();
  return detectionModelPromise.catch((error: unknown) => {
    detectionModelPromise = null;
    throw error;
  });
}

function loadMapImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => resolve(image);
    image.onerror = () =>
      reject(new Error("Could not load the map image. Check its URL and browser network access."));
    image.src = url;
  });
}

export async function detectMapProps(
  map: MapFloor,
  onProgress?: (completed: number, total: number) => void,
): Promise<MapPropCandidate[]> {
  if (!map.url) throw new Error("The selected map does not have an image URL.");
  const [image, model] = await Promise.all([loadMapImage(map.url), getDetectionModel()]);
  const longestSide = Math.max(image.naturalWidth, image.naturalHeight);
  if (longestSide <= 0) throw new Error("The map image has no readable dimensions.");
  const scale = Math.min(1, 2304 / longestSide);
  const analysisCanvas = document.createElement("canvas");
  analysisCanvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  analysisCanvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const analysisContext = analysisCanvas.getContext("2d", { willReadFrequently: true });
  if (!analysisContext)
    throw new Error("Your browser could not create an image-processing canvas.");
  try {
    analysisContext.drawImage(image, 0, 0, analysisCanvas.width, analysisCanvas.height);
    analysisContext.getImageData(0, 0, 1, 1);
  } catch (error) {
    throw new Error(
      `The map image is not readable for local processing (likely a CORS restriction): ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const tiles = getMapPropTileRegions(analysisCanvas.width, analysisCanvas.height);
  const tileCanvas = document.createElement("canvas");
  const tileContext = tileCanvas.getContext("2d", { willReadFrequently: true });
  if (!tileContext) throw new Error("Your browser could not create an image-processing canvas.");
  const detections: RawDetection[] = [];
  for (const [index, tile] of tiles.entries()) {
    tileCanvas.width = tile.width;
    tileCanvas.height = tile.height;
    tileContext.drawImage(
      analysisCanvas,
      tile.x,
      tile.y,
      tile.width,
      tile.height,
      0,
      0,
      tile.width,
      tile.height,
    );
    const tileDetections = await model.detect(tileCanvas, 40, 0.2);
    detections.push(
      ...tileDetections.map((detection) => {
        const bbox: [number, number, number, number] = [
          detection.bbox[0] + tile.x,
          detection.bbox[1] + tile.y,
          detection.bbox[2],
          detection.bbox[3],
        ];
        return { ...detection, bbox };
      }),
    );
    onProgress?.(index + 1, tiles.length);
  }
  return deduplicateMapPropDetections(detections, analysisCanvas.width, analysisCanvas.height);
}

export function deduplicateMapPropDetections(
  detections: RawDetection[],
  imageWidth: number,
  imageHeight: number,
): MapPropCandidate[] {
  const sorted = [...detections].sort((a, b) => b.score - a.score);
  const kept: RawDetection[] = [];
  for (const detection of sorted) {
    const [x, y, width, height] = detection.bbox;
    const duplicate = kept.some((existing) => {
      if (existing.class !== detection.class) return false;
      const [otherX, otherY, otherWidth, otherHeight] = existing.bbox;
      const overlapWidth = Math.max(
        0,
        Math.min(x + width, otherX + otherWidth) - Math.max(x, otherX),
      );
      const overlapHeight = Math.max(
        0,
        Math.min(y + height, otherY + otherHeight) - Math.max(y, otherY),
      );
      const intersection = overlapWidth * overlapHeight;
      const union = width * height + otherWidth * otherHeight - intersection;
      return union > 0 && intersection / union >= 0.45;
    });
    if (!duplicate) kept.push(detection);
  }
  return kept
    .map((detection) => createMapPropCandidate(detection, imageWidth, imageHeight))
    .filter((candidate): candidate is MapPropCandidate => candidate !== null);
}
