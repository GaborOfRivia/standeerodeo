import { describe, expect, it } from "vitest";
import { buildRulerLayout, type RulerMeasurement } from "@/lib/ruler-geometry";

function measurement(shape: RulerMeasurement["shape"]): RulerMeasurement {
  return {
    shape,
    start: { x: 0, z: 0 },
    end: { x: 3, z: 4 },
    cylinderHeightFt: 10,
  };
}

describe("buildRulerLayout", () => {
  it("builds a 53-degree cone and a 5-foot wide line from the drag vector", () => {
    const cone = buildRulerLayout(measurement("cone"));
    const line = buildRulerLayout(measurement("line"));

    expect(cone?.footprint[0]).toEqual([0, 0]);
    expect(cone?.footprint).toHaveLength(26);
    expect(cone?.label).toBe("Cone · 25 ft");
    expect(line?.footprint).toHaveLength(4);
    expect(line?.label).toBe("Line · 25 ft × 5 ft");
  });

  it("uses the drag length for every cube edge and sets cylinder height separately", () => {
    const cube = buildRulerLayout(measurement("cube"));
    const cylinder = buildRulerLayout(measurement("cylinder"));

    expect(cube?.footprint).toHaveLength(4);
    expect(cube?.heightCells).toBe(5);
    expect(cube?.label).toBe("Cube · 25 ft side");
    expect(cube?.labelPosition[1]).toBe(5.2);
    expect(cylinder?.radiusCells).toBe(5);
    expect(cylinder?.heightCells).toBe(2);
    expect(cylinder?.label).toBe("Cylinder · radius 25 ft · height 10 ft");
  });

  it("creates distinct labels and 3D extent for emanation and sphere", () => {
    const emanation = buildRulerLayout(measurement("emanation"));
    const sphere = buildRulerLayout(measurement("sphere"));

    expect(emanation?.label).toBe("Emanation · radius 25 ft");
    expect(sphere?.label).toBe("Sphere · radius 25 ft");
    expect(emanation?.label).not.toBe(sphere?.label);
    expect(emanation?.labelPosition[1]).toBe(10.2);
    expect(sphere?.labelPosition[1]).toBe(10.2);
  });

  it("does not render a measurement before a non-zero drag", () => {
    const current = measurement("sphere");
    current.end = current.start;

    expect(buildRulerLayout(current)).toBeNull();
  });
});
