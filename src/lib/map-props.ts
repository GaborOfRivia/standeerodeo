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

const COCO_CLASSES: Record<string, MapPropKind> = {
  "potted plant": "plant",
  chair: "chair",
  couch: "couch",
  "dining table": "table",
  bed: "bed",
  bench: "bench",
  vase: "decoration",
  clock: "decoration",
  book: "decoration",
  refrigerator: "cabinet",
  oven: "cabinet",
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
  detection: { bbox: [number, number, number, number]; class: string; score: number },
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
    selected: true,
  };
}

async function requireGm(): Promise<void> {
  if (!OBR.isAvailable) throw new Error("3D object saving is only available inside Owlbear Rodeo.");
  await obrReady();
  if ((await OBR.player.getRole()) !== "GM")
    throw new Error("Only the GM can save 3D map objects.");
}

export async function saveMapProps(mapId: string, props: MapProp[]): Promise<void> {
  await requireGm();
  const parsedProps = parseMapProps(props);
  if (parsedProps.length !== props.length)
    throw new Error("One or more 3D objects have invalid placement data and could not be saved.");
  let foundMap = false;
  await OBR.scene.items.updateItems<Image>([mapId], (items) => {
    for (const item of items) {
      if (item.type !== "IMAGE" || item.layer !== "MAP") continue;
      foundMap = true;
      if (parsedProps.length > 0) item.metadata[MAP_PROPS_KEY] = parsedProps;
      else delete item.metadata[MAP_PROPS_KEY];
    }
  });
  if (!foundMap)
    throw new Error("The selected map could not be found in the current Owlbear scene.");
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

export async function detectMapProps(map: MapFloor): Promise<MapPropCandidate[]> {
  if (!map.url) throw new Error("The selected map does not have an image URL.");
  const [image, model] = await Promise.all([loadMapImage(map.url), getDetectionModel()]);
  const longestSide = Math.max(image.naturalWidth, image.naturalHeight);
  if (longestSide <= 0) throw new Error("The map image has no readable dimensions.");
  const scale = Math.min(1, 1280 / longestSide);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Your browser could not create an image-processing canvas.");
  try {
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    context.getImageData(0, 0, 1, 1);
  } catch (error) {
    throw new Error(
      `The map image is not readable for local processing (likely a CORS restriction): ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const detections = await model.detect(canvas, 40, 0.3);
  return detections
    .map((detection) => createMapPropCandidate(detection, canvas.width, canvas.height))
    .filter((candidate): candidate is MapPropCandidate => candidate !== null);
}
