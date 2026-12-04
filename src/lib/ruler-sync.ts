import { Command, type PathCommand } from "./obr-sdk";
import {
  clipSegmentsToVisibility,
  isPointVisible,
  type VisionPoint,
  type VisionPolygon,
  type VisionSegment,
} from "./player-vision";
import { buildRulerLayout, type RulerMeasurement, type RulerShape } from "./ruler-geometry";

export const RULER_BROADCAST_CHANNEL = "standeerodeo/temporary-ruler";
const CIRCLE_STEPS = 48;

export type RulerSyncMessage =
  { type: "request" } | { type: "state"; sequence: number; measurement: RulerMeasurement | null };

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isRulerShape(value: unknown): value is RulerShape {
  return (
    value === "cone" ||
    value === "line" ||
    value === "cube" ||
    value === "cylinder" ||
    value === "emanation" ||
    value === "sphere"
  );
}

function isRulerMeasurement(value: unknown): value is RulerMeasurement {
  if (!isRecord(value) || !isRulerShape(value["shape"])) return false;
  const start = value["start"];
  const end = value["end"];
  const cylinderHeightFt = value["cylinderHeightFt"];
  return (
    isRecord(start) &&
    isRecord(end) &&
    typeof start["x"] === "number" &&
    Number.isFinite(start["x"]) &&
    typeof start["z"] === "number" &&
    Number.isFinite(start["z"]) &&
    typeof end["x"] === "number" &&
    Number.isFinite(end["x"]) &&
    typeof end["z"] === "number" &&
    Number.isFinite(end["z"]) &&
    typeof cylinderHeightFt === "number" &&
    Number.isFinite(cylinderHeightFt) &&
    cylinderHeightFt >= 0
  );
}

export function parseRulerSyncMessage(value: unknown): RulerSyncMessage | null {
  if (!isRecord(value)) return null;
  const type = value["type"];
  if (type === "request") return { type: "request" };
  const sequence = value["sequence"];
  const measurement = value["measurement"];
  if (
    type !== "state" ||
    typeof sequence !== "number" ||
    !Number.isSafeInteger(sequence) ||
    sequence < 0 ||
    !(measurement === null || isRulerMeasurement(measurement))
  )
    return null;

  return {
    type: "state",
    sequence,
    measurement,
  };
}

function getFootprint(measurement: RulerMeasurement): Array<[number, number]> {
  const layout = buildRulerLayout(measurement);
  if (!layout) return [];
  if (layout.footprint.length > 0) return layout.footprint;
  return Array.from({ length: CIRCLE_STEPS }, (_, index) => {
    const angle = (index / CIRCLE_STEPS) * Math.PI * 2;
    return [Math.cos(angle) * layout.radiusCells, Math.sin(angle) * layout.radiusCells];
  });
}

function getPolygonEdges(polygon: VisionPolygon): VisionSegment[] {
  return polygon.map((point, index) => {
    const next = polygon[(index + 1) % polygon.length]!;
    return { x1: point[0], z1: point[1], x2: next[0], z2: next[1] };
  });
}

function intersectionPosition(
  a: VisionPoint,
  b: VisionPoint,
  c: VisionPoint,
  d: VisionPoint,
): number | null {
  const lineX = b[0] - a[0];
  const lineZ = b[1] - a[1];
  const edgeX = d[0] - c[0];
  const edgeZ = d[1] - c[1];
  const denominator = lineX * edgeZ - lineZ * edgeX;
  if (Math.abs(denominator) < 1e-9) return null;

  const offsetX = c[0] - a[0];
  const offsetZ = c[1] - a[1];
  const linePosition = (offsetX * edgeZ - offsetZ * edgeX) / denominator;
  const edgePosition = (offsetX * lineZ - offsetZ * lineX) / denominator;
  return linePosition >= 0 && linePosition <= 1 && edgePosition >= 0 && edgePosition <= 1
    ? linePosition
    : null;
}

function clipSegmentsToPolygon(segments: VisionSegment[], polygon: VisionPolygon): VisionSegment[] {
  const clipped: VisionSegment[] = [];
  for (const segment of segments) {
    const start: VisionPoint = [segment.x1, segment.z1];
    const end: VisionPoint = [segment.x2, segment.z2];
    const cuts = [0, 1];
    for (let index = 0; index < polygon.length; index++) {
      const a = polygon[index]!;
      const b = polygon[(index + 1) % polygon.length]!;
      const intersection = intersectionPosition(start, end, a, b);
      if (intersection !== null) cuts.push(intersection);
    }

    cuts.sort((a, b) => a - b);
    const uniqueCuts = cuts.filter((cut, index) => index === 0 || cut - cuts[index - 1]! > 1e-8);
    for (let index = 1; index < uniqueCuts.length; index++) {
      const startT = uniqueCuts[index - 1]!;
      const endT = uniqueCuts[index]!;
      const midpointT = (startT + endT) / 2;
      const midpoint: VisionPoint = [
        segment.x1 + (segment.x2 - segment.x1) * midpointT,
        segment.z1 + (segment.z2 - segment.z1) * midpointT,
      ];
      if (!isPointVisible(midpoint, [polygon])) continue;
      clipped.push({
        x1: segment.x1 + (segment.x2 - segment.x1) * startT,
        z1: segment.z1 + (segment.z2 - segment.z1) * startT,
        x2: segment.x1 + (segment.x2 - segment.x1) * endT,
        z2: segment.z1 + (segment.z2 - segment.z1) * endT,
      });
    }
  }
  return clipped;
}

export function buildVisibleRulerOutlineCommands(
  measurement: RulerMeasurement,
  dpi: number,
  polygons: VisionPolygon[],
): PathCommand[] {
  if (!Number.isFinite(dpi) || dpi <= 0 || polygons.length === 0) return [];
  const footprint = getFootprint(measurement);
  if (footprint.length < 3) return [];

  const rulerPolygon: VisionPolygon = footprint.map((point) => [
    measurement.start.x + point[0],
    measurement.start.z + point[1],
  ]);
  const rulerEdges = getPolygonEdges(rulerPolygon);
  const visibleSegments = [
    ...clipSegmentsToVisibility(rulerEdges, polygons),
    ...polygons.flatMap((polygon) => clipSegmentsToPolygon(getPolygonEdges(polygon), rulerPolygon)),
  ];
  const commands: PathCommand[] = [];

  for (const segment of visibleSegments) {
    commands.push(
      [
        Command.MOVE,
        (segment.x1 - measurement.start.x) * dpi,
        (segment.z1 - measurement.start.z) * dpi,
      ],
      [
        Command.LINE,
        (segment.x2 - measurement.start.x) * dpi,
        (segment.z2 - measurement.start.z) * dpi,
      ],
    );
  }
  return commands;
}
