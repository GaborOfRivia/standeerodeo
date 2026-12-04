import { FEET_PER_CELL, type Token } from "./scene-data";
import type { RulerMeasurement } from "./ruler-geometry";

export const LINE_WIDTH_FT = 5;
export const LINE_HEIGHT_FT = 5;
/** Half angle where the cone is as wide as it is long: atan(0.5) ≈ 26.6°. */
export const CONE_HALF_ANGLE = Math.atan(0.5);

/** A token's space in feet: a vertical cylinder. */
type Space = { x: number; z: number; r: number; y0: number; y1: number };

function tokenSpace(token: Token): Space {
  const size = token.sizeCells && token.sizeCells > 0 ? token.sizeCells : 1;
  const y0 = Math.max(0, token.height);
  return {
    x: token.x * FEET_PER_CELL,
    z: token.z * FEET_PER_CELL,
    r: (size * FEET_PER_CELL) / 2,
    y0,
    y1: y0 + FEET_PER_CELL * size,
  };
}

/** Distance from point (u, v) to the segment (au, av)-(bu, bv). */
function segmentDistance(u: number, v: number, au: number, av: number, bu: number, bv: number): number {
  const du = bu - au;
  const dv = bv - av;
  const len2 = du * du + dv * dv;
  const t = len2 > 0 ? Math.min(1, Math.max(0, ((u - au) * du + (v - av) * dv) / len2)) : 0;
  return Math.hypot(u - (au + du * t), v - (av + dv * t));
}

/** Circle vs axis-aligned rectangle in local (u, v) coordinates. */
function circleHitsRect(u: number, v: number, r: number, u0: number, u1: number, v0: number, v1: number): boolean {
  const cu = Math.min(u1, Math.max(u0, u));
  const cv = Math.min(v1, Math.max(v0, v));
  return Math.hypot(u - cu, v - cv) <= r;
}

/** Ids of tokens with any part of their space inside the area. */
export function findAffectedTokens(
  measurement: RulerMeasurement,
  tokens: readonly Token[],
  options: { includeOrigin?: boolean } = {},
): string[] {
  const ox = measurement.start.x * FEET_PER_CELL;
  const oz = measurement.start.z * FEET_PER_CELL;
  const dx = measurement.end.x * FEET_PER_CELL - ox;
  const dz = measurement.end.z * FEET_PER_CELL - oz;
  const length = Math.hypot(dx, dz);
  if (!Number.isFinite(length) || length < 0.05) return [];
  const dirX = dx / length;
  const dirZ = dz / length;

  let origin: { token: Token; space: Space } | null = null;
  if (measurement.shape === "emanation") {
    let best = Infinity;
    for (const token of tokens) {
      const space = tokenSpace(token);
      const d = Math.hypot(space.x - ox, space.z - oz);
      if (d <= space.r && d < best) {
        best = d;
        origin = { token, space };
      }
    }
  }

  const affected: string[] = [];
  for (const token of tokens) {
    const s = tokenSpace(token);
    const rx = s.x - ox;
    const rz = s.z - oz;
    // Local coordinates: u along the pointing direction, v sideways.
    const u = rx * dirX + rz * dirZ;
    const v = -rx * dirZ + rz * dirX;
    let hit = false;
    switch (measurement.shape) {
      case "sphere":
        hit = Math.hypot(Math.max(0, Math.hypot(rx, rz) - s.r), s.y0) <= length;
        break;
      case "cylinder":
        hit = Math.hypot(rx, rz) <= length + s.r && s.y0 <= measurement.cylinderHeightFt;
        break;
      case "cube":
        hit = s.y0 <= length && circleHitsRect(u, v, s.r, 0, length, -length / 2, length / 2);
        break;
      case "line":
        hit = s.y0 <= LINE_HEIGHT_FT
          && circleHitsRect(u, v, s.r, 0, length, -LINE_WIDTH_FT / 2, LINE_WIDTH_FT / 2);
        break;
      case "cone": {
        const half = length / 2;
        const inside = u >= 0 && u <= length && Math.abs(v) <= u / 2;
        const touches = inside
          || segmentDistance(u, v, 0, 0, length, half) <= s.r
          || segmentDistance(u, v, 0, 0, length, -half) <= s.r
          || segmentDistance(u, v, length, -half, length, half) <= s.r;
        // At distance d the cone is d high, so the reachable height is the farthest overlapped distance.
        hit = touches && s.y0 <= Math.min(length, u + s.r);
        break;
      }
      case "emanation": {
        if (origin && origin.token.id === token.id) {
          hit = options.includeOrigin === true;
          break;
        }
        const o = origin?.space ?? { x: ox, z: oz, r: 0, y0: 0, y1: 0 };
        const gapH = Math.max(0, Math.hypot(s.x - o.x, s.z - o.z) - o.r - s.r);
        const gapV = Math.max(0, s.y0 - o.y1, o.y0 - s.y1);
        hit = Math.hypot(gapH, gapV) <= length;
        break;
      }
    }
    if (hit) affected.push(token.id);
  }
  return affected;
}
