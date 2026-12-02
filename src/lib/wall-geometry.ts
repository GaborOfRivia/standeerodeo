import type { Item } from "@owlbear-rodeo/sdk";
import type { Path, PathCommand } from "@owlbear-rodeo/sdk";

export type WallSegment = {
  id: string;
  start: [number, number];
  end: [number, number];
};

const MOVE = 0;
const LINE = 1;
const QUAD = 2;
const CONIC = 3;
const CUBIC = 4;
const CLOSE = 5;
const CURVE_STEPS = 8;

type Point = [number, number];

function distanceSquared(a: Point, b: Point): number {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  return dx * dx + dy * dy;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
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

function transformPathPoint(point: Point, item: Path, dpi: number): Point {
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

/** Converts PATH commands on the FOG layer into world-space X/Z wall segments. */
export function buildFogPathSegments(items: Item[], rawDpi: number): WallSegment[] {
  const dpi = Number.isFinite(rawDpi) && rawDpi > 0 ? rawDpi : 150;
  const segments: WallSegment[] = [];

  for (const rawItem of items) {
    if (rawItem.type !== "PATH" || rawItem.layer !== "FOG" || rawItem.visible === false) continue;
    const item = rawItem as Path;
    let cursor: Point | null = null;
    let subpathStart: Point | null = null;
    const append = (from: Point | null, to: Point) => {
      if (!from || distanceSquared(from, to) < 1e-8) return;
      segments.push({
        id: item.id,
        start: transformPathPoint(from, item, dpi),
        end: transformPathPoint(to, item, dpi),
      });
    };

    for (const rawCommand of item.commands ?? []) {
      const command = rawCommand as PathCommand;
      const values = command as unknown as number[];
      switch (values[0]) {
        case MOVE: {
          if (values.length >= 3) {
            cursor = [values[1]!, values[2]!];
            subpathStart = cursor;
          }
          break;
        }
        case LINE: {
          if (values.length >= 3) {
            const next: Point = [values[1]!, values[2]!];
            append(cursor, next);
            cursor = next;
          }
          break;
        }
        case QUAD: {
          if (cursor && values.length >= 5) {
            const control: Point = [values[1]!, values[2]!];
            const end: Point = [values[3]!, values[4]!];
            let previous = cursor;
            for (let step = 1; step <= CURVE_STEPS; step++) {
              const next = quadratic(cursor, control, end, step / CURVE_STEPS);
              append(previous, next);
              previous = next;
            }
            cursor = end;
          }
          break;
        }
        case CONIC: {
          if (cursor && values.length >= 6) {
            const control: Point = [values[1]!, values[2]!];
            const end: Point = [values[3]!, values[4]!];
            const weight = Number.isFinite(values[5]) ? values[5]! : 1;
            let previous = cursor;
            for (let step = 1; step <= CURVE_STEPS; step++) {
              const next = conic(cursor, control, end, weight, step / CURVE_STEPS);
              append(previous, next);
              previous = next;
            }
            cursor = end;
          }
          break;
        }
        case CUBIC: {
          if (cursor && values.length >= 7) {
            const c1: Point = [values[1]!, values[2]!];
            const c2: Point = [values[3]!, values[4]!];
            const end: Point = [values[5]!, values[6]!];
            let previous = cursor;
            for (let step = 1; step <= CURVE_STEPS; step++) {
              const next = cubic(cursor, c1, c2, end, step / CURVE_STEPS);
              append(previous, next);
              previous = next;
            }
            cursor = end;
          }
          break;
        }
        case CLOSE: {
          if (cursor && subpathStart) append(cursor, subpathStart);
          cursor = subpathStart;
          break;
        }
      }
    }
  }

  return segments;
}
