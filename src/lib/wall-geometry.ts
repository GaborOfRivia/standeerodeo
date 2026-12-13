import { Command, type Item, type Path, type Wall } from "@owlbear-rodeo/sdk";

export type WallSegment = {
  id: string;
  name: string;
  start: [number, number];
  end: [number, number];
  isDoor?: boolean;
  doorOpen?: boolean;
  /** Closed Dynamic Fog doors stop at 85% of physical wall height for area effects. */
  blockHeightRatio?: number;
};

type Point = [number, number];
type DoorRange = { start: number; end: number; open: boolean };

const CURVE_STEPS = 8;
const DOORS_KEY = "rodeo.owlbear.dynamic-fog/doors";

function distance(a: Point, b: Point): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function interpolate(a: Point, b: Point, t: number): Point {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];
}

function quadratic(a: Point, control: Point, end: Point, t: number): Point {
  const u = 1 - t;
  return [
    u * u * a[0] + 2 * u * t * control[0] + t * t * end[0],
    u * u * a[1] + 2 * u * t * control[1] + t * t * end[1],
  ];
}

function cubic(a: Point, c1: Point, c2: Point, end: Point, t: number): Point {
  const u = 1 - t;
  return [
    u ** 3 * a[0] + 3 * u ** 2 * t * c1[0] + 3 * u * t ** 2 * c2[0] + t ** 3 * end[0],
    u ** 3 * a[1] + 3 * u ** 2 * t * c1[1] + 3 * u * t ** 2 * c2[1] + t ** 3 * end[1],
  ];
}

function conic(a: Point, control: Point, end: Point, weight: number, t: number): Point {
  const u = 1 - t;
  const denominator = u * u + 2 * weight * u * t + t * t;
  if (Math.abs(denominator) < 1e-8) return end;
  return [
    (u * u * a[0] + 2 * weight * u * t * control[0] + t * t * end[0]) / denominator,
    (u * u * a[1] + 2 * weight * u * t * control[1] + t * t * end[1]) / denominator,
  ];
}

function transformPathPoint(point: Point, item: Item, dpi: number): Point {
  const sx = item.scale?.x ?? 1;
  const sy = item.scale?.y ?? 1;
  const radians = ((item.rotation ?? 0) * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const x = (point[0] / dpi) * sx;
  const y = (point[1] / dpi) * sy;
  return [
    (item.position.x / dpi) + x * cos - y * sin,
    (item.position.y / dpi) + x * sin + y * cos,
  ];
}

/** Split a PATH's command stream into contours, sampling curve commands into short line segments. */
function pathContours(commands: Path["commands"]): Point[][] {
  const contours: Point[][] = [];
  let points: Point[] | null = null;
  let cursor: Point | null = null;
  let subpathStart: Point | null = null;
  const append = (next: Point) => {
    if (!points) {
      points = [next];
    } else if (cursor && distance(cursor, next) > 1e-8) {
      points.push(next);
    }
    cursor = next;
  };

  for (const command of commands ?? []) {
    const values = command as unknown as number[];
    switch (values[0]) {
      case Command.MOVE: {
        if (points && points.length > 1) contours.push(points);
        cursor = [values[1]!, values[2]!];
        subpathStart = cursor;
        points = [cursor];
        break;
      }
      case Command.LINE: {
        if (values.length >= 3) append([values[1]!, values[2]!]);
        break;
      }
      case Command.QUAD: {
        if (cursor && values.length >= 5) {
          const start = cursor;
          const control: Point = [values[1]!, values[2]!];
          const end: Point = [values[3]!, values[4]!];
          for (let step = 1; step <= CURVE_STEPS; step++) {
            append(quadratic(start, control, end, step / CURVE_STEPS));
          }
        }
        break;
      }
      case Command.CONIC: {
        if (cursor && values.length >= 6) {
          const start = cursor;
          const control: Point = [values[1]!, values[2]!];
          const end: Point = [values[3]!, values[4]!];
          const weight = Number.isFinite(values[5]) ? values[5]! : 1;
          for (let step = 1; step <= CURVE_STEPS; step++) {
            append(conic(start, control, end, weight, step / CURVE_STEPS));
          }
        }
        break;
      }
      case Command.CUBIC: {
        if (cursor && values.length >= 7) {
          const start = cursor;
          const c1: Point = [values[1]!, values[2]!];
          const c2: Point = [values[3]!, values[4]!];
          const end: Point = [values[5]!, values[6]!];
          for (let step = 1; step <= CURVE_STEPS; step++) {
            append(cubic(start, c1, c2, end, step / CURVE_STEPS));
          }
        }
        break;
      }
      case Command.CLOSE: {
        if (cursor && subpathStart) append(subpathStart);
        if (points && points.length > 1) contours.push(points);
        points = null;
        cursor = null;
        subpathStart = null;
        break;
      }
    }
  }

  if (points && points.length > 1) contours.push(points);
  return contours;
}

/** Reads the official Dynamic Fog door ranges, stored as absolute arc distances per contour. */
function readDoorRanges(item: Path): Map<number, DoorRange[]> {
  const ranges = new Map<number, DoorRange[]>();
  const rawDoors = item.metadata?.[DOORS_KEY];
  if (!Array.isArray(rawDoors)) return ranges;

  for (const raw of rawDoors) {
    if (!raw || typeof raw !== "object") continue;
    const door = raw as {
      open?: unknown;
      start?: { index?: unknown; distance?: unknown };
      end?: { index?: unknown; distance?: unknown };
    };
    const contourIndex = Number(door.start?.index);
    const endIndex = Number(door.end?.index);
    const startDistance = Number(door.start?.distance);
    const endDistance = Number(door.end?.distance);
    if (
      !Number.isInteger(contourIndex) ||
      contourIndex < 0 ||
      contourIndex !== endIndex ||
      !Number.isFinite(startDistance) ||
      !Number.isFinite(endDistance)
    ) continue;

    const list = ranges.get(contourIndex) ?? [];
    list.push({
      start: Math.max(0, Math.min(startDistance, endDistance)),
      end: Math.max(0, Math.max(startDistance, endDistance)),
      open: door.open === true,
    });
    ranges.set(contourIndex, list);
  }

  for (const list of ranges.values()) {
    list.sort((a, b) => a.start - b.start);
  }
  return ranges;
}

/** Emit only the portions of a contour that are not marked as door openings. */
function appendContourSegments(
  output: WallSegment[],
  item: Path,
  contour: Point[],
  contourIndex: number,
  doorRanges: DoorRange[],
  dpi: number,
  doorMode: "visual" | "blocking" | "effect",
): void {
  let travelled = 0;
  for (let i = 1; i < contour.length; i++) {
    const a = contour[i - 1]!;
    const b = contour[i]!;
    const length = distance(a, b);
    if (length < 1e-8) continue;
    const segmentStart = travelled;
    const segmentEnd = travelled + length;
    const cuts = [0, 1];

    for (const range of doorRanges) {
      if (range.end <= segmentStart || range.start >= segmentEnd) continue;
      cuts.push(Math.max(0, Math.min(1, (range.start - segmentStart) / length)));
      cuts.push(Math.max(0, Math.min(1, (range.end - segmentStart) / length)));
    }

    cuts.sort((x, y) => x - y);
    const uniqueCuts = cuts.filter((value, index) => index === 0 || value - cuts[index - 1]! > 1e-8);
    for (let cut = 1; cut < uniqueCuts.length; cut++) {
      const t0 = uniqueCuts[cut - 1]!;
      const t1 = uniqueCuts[cut]!;
      if (t1 - t0 < 1e-8) continue;
      const midpointDistance = segmentStart + ((t0 + t1) / 2) * length;
      const activeDoor = doorRanges.find(
        (range) => midpointDistance >= range.start && midpointDistance <= range.end,
      );
      const start = transformPathPoint(interpolate(a, b, t0), item, dpi);
      const end = transformPathPoint(interpolate(a, b, t1), item, dpi);
      if (activeDoor && doorMode === "visual") {
        output.push({
          id: item.id,
          name: item.name || "Door",
          start,
          end,
          isDoor: true,
          doorOpen: activeDoor.open,
        });
        continue;
      }
      if (activeDoor?.open) {
        continue;
      }
      output.push({
        id: item.id,
        name: item.name || "Wall",
        start,
        end,
        ...(doorMode === "effect" && activeDoor ? { blockHeightRatio: 0.85 } : {}),
      });
    }

    travelled = segmentEnd;
  }
}

function buildFogSegments(items: Item[], rawDpi: number, doorMode: "visual" | "blocking" | "effect"): WallSegment[] {
  const dpi = Number.isFinite(rawDpi) && rawDpi > 0 ? rawDpi : 150;
  const segments: WallSegment[] = [];

  for (const rawItem of items) {
    if (rawItem.type !== "PATH" || rawItem.layer !== "FOG" || rawItem.visible === false) continue;
    const item = rawItem as Path;
    const contours = pathContours(item.commands ?? []);
    const doors = readDoorRanges(item);

    contours.forEach((contour, index) => {
      const totalLength = contour.slice(1).reduce((sum, point, i) => sum + distance(contour[i]!, point), 0);
      const ranges = (doors.get(index) ?? []).filter((range) => range.start < totalLength && range.end > 0);
      appendContourSegments(segments, item, contour, index, ranges, dpi, doorMode);
    });
  }

  return segments;
}

/** Converts FOG PATH items into wall segments, leaving all marked door ranges as gaps. */
export function buildFogPathSegments(items: Item[], rawDpi: number): WallSegment[] {
  return buildFogSegments(items, rawDpi, "visual");
}

/** Converts FOG PATH items into line-of-sight blockers; closed doors remain solid. */
export function buildFogBlockingSegments(items: Item[], rawDpi: number): WallSegment[] {
  return buildFogSegments(items, rawDpi, "blocking");
}

/** Converts FOG PATH items into area-effect blockers; open doors are gaps and closed doors block to 85% height. */
export function buildFogLineOfEffectSegments(items: Item[], rawDpi: number): WallSegment[] {
  return buildFogSegments(items, rawDpi, "effect");
}

function getNativeWallItems(items: Item[]): Wall[] {
  const fogPathIds = new Set(
    items
      .filter(
        (item): item is Path =>
          item.type === "PATH" && item.layer === "FOG" && item.visible !== false,
      )
      .map((item) => item.id),
  );
  return items.filter(
    (item): item is Wall =>
      item.type === "WALL" &&
      item.visible !== false &&
      (!item.attachedTo || !fogPathIds.has(item.attachedTo)),
  );
}

function buildNativeWallSegments(items: Item[], rawDpi: number, blockingOnly: boolean): WallSegment[] {
  const dpi = Number.isFinite(rawDpi) && rawDpi > 0 ? rawDpi : 150;
  const segments: WallSegment[] = [];

  for (const item of getNativeWallItems(items)) {
    if (blockingOnly && !item.blocking) continue;
    for (let index = 1; index < item.points.length; index++) {
      const previous = item.points[index - 1]!;
      const current = item.points[index]!;
      if (![previous.x, previous.y, current.x, current.y].every(Number.isFinite)) continue;
      const start = transformPathPoint([previous.x, previous.y], item, dpi);
      const end = transformPathPoint([current.x, current.y], item, dpi);
      if (distance(start, end) < 1e-8) continue;
      segments.push({
        id: item.id,
        name: item.name || "Wall",
        start,
        end,
      });
    }
  }

  return segments;
}

export function buildWallItemSegments(items: Item[], rawDpi: number): WallSegment[] {
  return buildNativeWallSegments(items, rawDpi, false);
}

export function buildBlockingWallItemSegments(items: Item[], rawDpi: number): WallSegment[] {
  return buildNativeWallSegments(items, rawDpi, true);
}
