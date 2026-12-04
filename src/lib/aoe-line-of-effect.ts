import { FEET_PER_CELL, type Token, type WallSegment } from "./scene-data";
import type { RulerMeasurement } from "./ruler-geometry";

export type LineOfEffectStatus = "clear" | "cover" | "blocked";
export type TokenLineOfEffect = { status: LineOfEffectStatus; blockedRays: number };

function tokenSize(token: Token): number {
  return token.sizeCells && token.sizeCells > 0 ? token.sizeCells : 1;
}

function originHeightFt(measurement: RulerMeasurement, tokens: readonly Token[]): number {
  const candidates = tokens
    .map((token) => ({
      token,
      distance: Math.hypot(token.x - measurement.start.x, token.z - measurement.start.z),
    }))
    .filter(({ token, distance }) => distance <= tokenSize(token) / 2)
    .sort((a, b) => a.distance - b.distance);
  const source = candidates[0]?.token;
  return source
    ? Math.max(0, source.height) + (FEET_PER_CELL * tokenSize(source)) / 2
    : 3;
}

/** Returns the ray parameter where a 2D ray crosses a wall segment. */
function intersectionParameter(
  ax: number, az: number, bx: number, bz: number,
  cx: number, cz: number, dx: number, dz: number,
): { rayT: number; wallT: number } | null {
  const rx = bx - ax;
  const rz = bz - az;
  const sx = dx - cx;
  const sz = dz - cz;
  const denominator = rx * sz - rz * sx;
  if (Math.abs(denominator) < 1e-9) return null;
  const qx = cx - ax;
  const qz = cz - az;
  const rayT = (qx * sz - qz * sx) / denominator;
  const wallT = (qx * rz - qz * rx) / denominator;
  if (rayT < 0 || rayT > 1 || wallT < 0 || wallT > 1) return null;
  return { rayT, wallT };
}

function rayIsBlocked(
  start: { x: number; z: number; y: number },
  end: { x: number; z: number; y: number },
  walls: readonly WallSegment[],
  physicalWallHeightFt: number,
): boolean {
  const rayLengthCells = Math.hypot(end.x - start.x, end.z - start.z);
  if (rayLengthCells < 1e-8) return false;

  for (const wall of walls) {
    const crossing = intersectionParameter(
      start.x, start.z, end.x, end.z,
      wall.x1, wall.z1, wall.x2, wall.z2,
    );
    if (!crossing || crossing.rayT * rayLengthCells < 0.1) continue;
    const rayHeight = start.y + (end.y - start.y) * crossing.rayT;
    const wallTop = physicalWallHeightFt * (wall.blockHeightRatio ?? 1);
    if (rayHeight >= 0 && rayHeight <= wallTop) return true;
  }
  return false;
}

/** Casts centre + N/E/S/W rays at the target's mid-height against physical wall geometry. */
export function getTokenLineOfEffect(
  measurement: RulerMeasurement,
  token: Token,
  tokens: readonly Token[],
  walls: readonly WallSegment[],
  physicalWallHeightFt: number,
): TokenLineOfEffect {
  const originY = originHeightFt(measurement, tokens);
  const size = tokenSize(token);
  const radius = size / 2;
  const targetY = Math.max(0, token.height) + (FEET_PER_CELL * size) / 2;
  const targets = [
    { x: token.x, z: token.z },
    { x: token.x, z: token.z - radius },
    { x: token.x + radius, z: token.z },
    { x: token.x, z: token.z + radius },
    { x: token.x - radius, z: token.z },
  ];
  let blockedRays = 0;
  for (const target of targets) {
    if (rayIsBlocked(
      { x: measurement.start.x, z: measurement.start.z, y: originY },
      { ...target, y: targetY },
      walls,
      physicalWallHeightFt,
    )) blockedRays++;
  }

  return {
    blockedRays,
    status: blockedRays === 5 ? "blocked" : blockedRays > 0 ? "cover" : "clear",
  };
}

/** Computes cover only for tokens already found inside the selected area-of-effect shape. */
export function getLineOfEffectStatuses(
  measurement: RulerMeasurement,
  affectedTokens: readonly Token[],
  allTokens: readonly Token[],
  walls: readonly WallSegment[],
  physicalWallHeightFt: number,
): Map<string, TokenLineOfEffect> {
  const result = new Map<string, TokenLineOfEffect>();
  for (const token of affectedTokens) {
    result.set(token.id, getTokenLineOfEffect(
      measurement, token, allTokens, walls, physicalWallHeightFt,
    ));
  }
  return result;
}
