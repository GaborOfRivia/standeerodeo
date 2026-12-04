import { FEET_PER_CELL } from "./scene-data";

export const RULER_SHAPES = ["cone", "line", "cube", "cylinder", "emanation", "sphere"] as const;
export type RulerShape = (typeof RULER_SHAPES)[number];
export type RulerPoint = { x: number; z: number };
export type RulerMeasurement = {
  shape: RulerShape;
  start: RulerPoint;
  end: RulerPoint;
  cylinderHeightFt: number;
};
export type RulerLayout = {
  shape: RulerShape;
  radiusCells: number;
  heightCells: number;
  footprint: Array<[number, number]>;
  label: string;
  labelPosition: [number, number, number];
};

const LINE_WIDTH_CELLS = 1;
const CONE_HALF_ANGLE = Math.atan(0.5);
const CIRCLE_STEPS = 48;

function formatFeet(cells: number): string {
  return `${Number((cells * FEET_PER_CELL).toFixed(1))} ft`;
}

function createCircle(radius: number): Array<[number, number]> {
  return Array.from({ length: CIRCLE_STEPS }, (_, index) => {
    const angle = (index / CIRCLE_STEPS) * Math.PI * 2;
    return [Math.cos(angle) * radius, Math.sin(angle) * radius];
  });
}

export function buildRulerLayout(measurement: RulerMeasurement): RulerLayout | null {
  const { shape, start, end, cylinderHeightFt } = measurement;
  const dx = end.x - start.x;
  const dz = end.z - start.z;
  const radiusCells = Math.hypot(dx, dz);
  if (!Number.isFinite(radiusCells) || radiusCells < 0.01) return null;

  const directionX = dx / radiusCells;
  const directionZ = dz / radiusCells;
  const normalX = -directionZ;
  const normalZ = directionX;
  const heightCells = shape === "cube" ? radiusCells : cylinderHeightFt / FEET_PER_CELL;
  let footprint: Array<[number, number]> = [];
  let label = "";
  let labelPosition: [number, number, number] = [dx / 2, 0.1, dz / 2];

  switch (shape) {
    case "cone": {
      const direction = Math.atan2(dz, dx);
      footprint = [[0, 0]];
      for (let index = 0; index <= CIRCLE_STEPS / 2; index++) {
        const angle =
          direction - CONE_HALF_ANGLE + (index / (CIRCLE_STEPS / 2)) * CONE_HALF_ANGLE * 2;
        footprint.push([Math.cos(angle) * radiusCells, Math.sin(angle) * radiusCells]);
      }
      label = `Cone · ${formatFeet(radiusCells)}`;
      break;
    }
    case "line": {
      const halfWidth = LINE_WIDTH_CELLS / 2;
      footprint = [
        [normalX * halfWidth, normalZ * halfWidth],
        [dx + normalX * halfWidth, dz + normalZ * halfWidth],
        [dx - normalX * halfWidth, dz - normalZ * halfWidth],
        [-normalX * halfWidth, -normalZ * halfWidth],
      ];
      label = `Line · ${formatFeet(radiusCells)} × ${formatFeet(LINE_WIDTH_CELLS)}`;
      break;
    }
    case "cube":
      {
        const half = radiusCells / 2;
        footprint = [
          [-normalX * half, -normalZ * half],
          [dx - normalX * half, dz - normalZ * half],
          [dx + normalX * half, dz + normalZ * half],
          [normalX * half, normalZ * half],
        ];
      }
      label = `Cube · ${formatFeet(radiusCells)} side`;
      labelPosition = [dx / 2, heightCells + 0.2, dz / 2];
      break;
    case "cylinder":
      label = `Cylinder · radius ${formatFeet(radiusCells)} · height ${formatFeet(heightCells)}`;
      labelPosition = [0, heightCells + 0.2, 0];
      break;
    case "emanation":
      label = `Emanation · radius ${formatFeet(radiusCells)}`;
      labelPosition = [0, radiusCells * 2 + 0.2, 0];
      break;
    case "sphere":
      label = `Sphere · radius ${formatFeet(radiusCells)}`;
      labelPosition = [0, radiusCells * 2 + 0.2, 0];
      break;
  }

  return { shape, radiusCells, heightCells, footprint, label, labelPosition };
}
