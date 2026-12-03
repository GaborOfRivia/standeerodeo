export const WALL_CUTAWAY = {
  defaultEnabled: true,
  heightFt: 2.5,
  dotStart: 0.2,
  dotFull: 0.35,
  distanceFull: 11,
  distanceEnd: 12,
  horizontalStart: 0.08,
  horizontalFull: 0.2,
  damping: 8,
} as const;

export function smoothCutaway(edge0: number, edge1: number, value: number): number {
  const t = Math.max(0, Math.min(1, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** CPU reference for the shader's horizontal midpoint rule. */
export function wallCutawayWeight(dot: number, distance: number, horizontalRatio: number): number {
  return smoothCutaway(WALL_CUTAWAY.dotStart, WALL_CUTAWAY.dotFull, dot)
    * (1 - smoothCutaway(WALL_CUTAWAY.distanceFull, WALL_CUTAWAY.distanceEnd, distance))
    * smoothCutaway(WALL_CUTAWAY.horizontalStart, WALL_CUTAWAY.horizontalFull, horizontalRatio);
}

export function cutawayHeight(heightFt: number, weight: number): number {
  return heightFt + (Math.min(heightFt, WALL_CUTAWAY.heightFt) - heightFt) * weight;
}

export function cutawayBlend(delta: number): number {
  return 1 - Math.exp(-WALL_CUTAWAY.damping * Math.min(Math.max(delta, 0), 0.05));
}