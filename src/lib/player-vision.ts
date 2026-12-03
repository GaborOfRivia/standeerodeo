export type VisionSource = { x: number; z: number; rangeCells: number };
export type VisionPoint = [number, number];
export type VisionPolygon = VisionPoint[];
export type VisionSegment = { x1: number; z1: number; x2: number; z2: number };

const BASE_RAY_COUNT = 144;
const ANGLE_EPSILON = 1e-5;
const TAU = Math.PI * 2;

function cross(ax: number, az: number, bx: number, bz: number): number {
  return ax * bz - az * bx;
}

function distanceToSegmentSquared(x: number, z: number, segment: VisionSegment): number {
  const dx = segment.x2 - segment.x1;
  const dz = segment.z2 - segment.z1;
  const lengthSquared = dx * dx + dz * dz;
  const t =
    lengthSquared === 0
      ? 0
      : Math.max(0, Math.min(1, ((x - segment.x1) * dx + (z - segment.z1) * dz) / lengthSquared));
  const nearestX = segment.x1 + t * dx;
  const nearestZ = segment.z1 + t * dz;
  return (x - nearestX) ** 2 + (z - nearestZ) ** 2;
}

function raySegmentDistance(
  originX: number,
  originZ: number,
  directionX: number,
  directionZ: number,
  maxDistance: number,
  segment: VisionSegment,
): number | null {
  const edgeX = segment.x2 - segment.x1;
  const edgeZ = segment.z2 - segment.z1;
  const denominator = cross(directionX, directionZ, edgeX, edgeZ);
  if (Math.abs(denominator) < 1e-9) return null;

  const offsetX = segment.x1 - originX;
  const offsetZ = segment.z1 - originZ;
  const rayDistance = cross(offsetX, offsetZ, edgeX, edgeZ) / denominator;
  const segmentPosition = cross(offsetX, offsetZ, directionX, directionZ) / denominator;
  if (rayDistance < 0 || rayDistance > maxDistance || segmentPosition < 0 || segmentPosition > 1)
    return null;
  return rayDistance;
}

function normalizeAngle(angle: number): number {
  return ((angle % TAU) + TAU) % TAU;
}

export function buildVisibilityPolygon(
  source: VisionSource,
  walls: VisionSegment[],
): VisionPolygon | null {
  const { x, z, rangeCells } = source;
  if (![x, z, rangeCells].every(Number.isFinite) || rangeCells <= 0) return null;

  const rangeSquared = rangeCells * rangeCells;
  const nearbyWalls = walls.filter(
    (wall) =>
      [wall.x1, wall.z1, wall.x2, wall.z2].every(Number.isFinite) &&
      distanceToSegmentSquared(x, z, wall) <= rangeSquared,
  );
  const angles = Array.from(
    { length: BASE_RAY_COUNT },
    (_, index) => (index / BASE_RAY_COUNT) * TAU,
  );
  for (const wall of nearbyWalls) {
    for (const [pointX, pointZ] of [
      [wall.x1, wall.z1],
      [wall.x2, wall.z2],
    ] as const) {
      if ((pointX - x) ** 2 + (pointZ - z) ** 2 > rangeSquared) continue;
      const angle = Math.atan2(pointZ - z, pointX - x);
      angles.push(
        normalizeAngle(angle - ANGLE_EPSILON),
        normalizeAngle(angle),
        normalizeAngle(angle + ANGLE_EPSILON),
      );
    }
  }
  angles.sort((a, b) => a - b);

  const points: VisionPolygon = [];
  let previousAngle = Number.NEGATIVE_INFINITY;
  for (const angle of angles) {
    if (angle - previousAngle < 1e-8) continue;
    previousAngle = angle;
    const directionX = Math.cos(angle);
    const directionZ = Math.sin(angle);
    let distance = rangeCells;
    for (const wall of nearbyWalls) {
      const intersection = raySegmentDistance(x, z, directionX, directionZ, distance, wall);
      if (intersection !== null) distance = intersection;
    }
    points.push([x + directionX * distance, z + directionZ * distance]);
  }
  return points.length >= 3 ? points : null;
}

export function buildVisibilityPolygons(
  sources: VisionSource[],
  walls: VisionSegment[],
): VisionPolygon[] {
  return sources.flatMap((source) => {
    const polygon = buildVisibilityPolygon(source, walls);
    return polygon ? [polygon] : [];
  });
}

function isPointOnSegment(x: number, z: number, a: VisionPoint, b: VisionPoint): boolean {
  const crossProduct = cross(x - a[0], z - a[1], b[0] - a[0], b[1] - a[1]);
  if (Math.abs(crossProduct) > 1e-8) return false;
  return (
    x >= Math.min(a[0], b[0]) - 1e-8 &&
    x <= Math.max(a[0], b[0]) + 1e-8 &&
    z >= Math.min(a[1], b[1]) - 1e-8 &&
    z <= Math.max(a[1], b[1]) + 1e-8
  );
}

function isPointInPolygon(x: number, z: number, polygon: VisionPolygon): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i++) {
    const a = polygon[i]!;
    const b = polygon[j]!;
    if (isPointOnSegment(x, z, a, b)) return true;
    if (a[1] > z !== b[1] > z && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) {
      inside = !inside;
    }
  }
  return inside;
}

export function isPointVisible(point: VisionPoint, polygons: VisionPolygon[]): boolean {
  return polygons.some((polygon) => isPointInPolygon(point[0], point[1], polygon));
}

function segmentIntersectionPosition(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cx: number,
  cz: number,
  dx: number,
  dz: number,
): number | null {
  const lineX = bx - ax;
  const lineZ = bz - az;
  const edgeX = dx - cx;
  const edgeZ = dz - cz;
  const denominator = cross(lineX, lineZ, edgeX, edgeZ);
  if (Math.abs(denominator) < 1e-9) return null;

  const offsetX = cx - ax;
  const offsetZ = cz - az;
  const linePosition = cross(offsetX, offsetZ, edgeX, edgeZ) / denominator;
  const edgePosition = cross(offsetX, offsetZ, lineX, lineZ) / denominator;
  return linePosition > 0 && linePosition < 1 && edgePosition >= 0 && edgePosition <= 1
    ? linePosition
    : null;
}

export function clipSegmentsToVisibility<T extends VisionSegment>(
  segments: T[],
  polygons: VisionPolygon[],
): T[] {
  if (polygons.length === 0) return [];
  const visibleSegments: T[] = [];

  for (const segment of segments) {
    const cuts = [0, 1];
    for (const polygon of polygons) {
      for (let i = 0; i < polygon.length; i++) {
        const a = polygon[i]!;
        const b = polygon[(i + 1) % polygon.length]!;
        const intersection = segmentIntersectionPosition(
          segment.x1,
          segment.z1,
          segment.x2,
          segment.z2,
          a[0],
          a[1],
          b[0],
          b[1],
        );
        if (intersection !== null) cuts.push(intersection);
      }
    }

    cuts.sort((a, b) => a - b);
    const uniqueCuts = cuts.filter(
      (value, index) => index === 0 || value - cuts[index - 1]! > 1e-8,
    );
    for (let i = 1; i < uniqueCuts.length; i++) {
      const start = uniqueCuts[i - 1]!;
      const end = uniqueCuts[i]!;
      if (end - start < 1e-8) continue;
      const midpoint = (start + end) / 2;
      if (
        !isPointVisible(
          [
            segment.x1 + (segment.x2 - segment.x1) * midpoint,
            segment.z1 + (segment.z2 - segment.z1) * midpoint,
          ],
          polygons,
        )
      )
        continue;

      visibleSegments.push({
        ...segment,
        x1: segment.x1 + (segment.x2 - segment.x1) * start,
        z1: segment.z1 + (segment.z2 - segment.z1) * start,
        x2: segment.x1 + (segment.x2 - segment.x1) * end,
        z2: segment.z1 + (segment.z2 - segment.z1) * end,
      });
    }
  }
  return visibleSegments;
}
