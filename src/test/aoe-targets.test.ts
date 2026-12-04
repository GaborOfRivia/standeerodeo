import { describe, expect, it } from "vitest";
import { findAffectedTokens } from "@/lib/aoe-targets";
import type { RulerMeasurement } from "@/lib/ruler-geometry";
import type { Token } from "@/lib/scene-data";

const tok = (id: string, x: number, z: number, height = 0, sizeCells = 1): Token => ({
  id, name: id, x, z, height, sizeCells, color: "#000", portraitStatus: "placeholder",
});
// Points in cells; 1 cell = 5 ft. Drag of 4 cells along +x = 20 ft.
const m = (shape: RulerMeasurement["shape"], cylinderHeightFt = 10): RulerMeasurement => ({
  shape, start: { x: 0, z: 0 }, end: { x: 4, z: 0 }, cylinderHeightFt,
});

describe("findAffectedTokens", () => {
  it("sphere: counts a token whose edge is inside the radius, and respects height", () => {
    const ids = findAffectedTokens(m("sphere"), [tok("edge", 4.4, 0), tok("out", 4.6, 0), tok("high", 0, 0, 25)]);
    expect(ids).toEqual(["edge"]);
  });

  it("cylinder: tokens above its height are missed", () => {
    const ids = findAffectedTokens(m("cylinder", 10), [tok("low", 1, 0, 10), tok("flying", 1, 0, 15)]);
    expect(ids).toEqual(["low"]);
  });

  it("cube: origin is a face centre, extends S forward and S/2 sideways", () => {
    const ids = findAffectedTokens(m("cube"), [tok("side", 2, 2.4), tok("far", 2, 2.6), tok("behind", -0.6, 0)]);
    expect(ids).toEqual(["side"]);
  });

  it("cone: d wide and d high at distance d", () => {
    const ids = findAffectedTokens(m("cone"), [
      tok("axis", 3, 0), tok("wide", 2, 1.7), tok("edge", 2, 1.4), tok("tooHigh", 1, 0, 10),
    ]);
    expect(ids).toEqual(["axis", "edge"]);
  });

  it("line: 5 ft wide and 5 ft high", () => {
    const ids = findAffectedTokens(m("line"), [tok("in", 3, 0.9), tok("out", 3, 1.1), tok("up", 3, 0, 6)]);
    expect(ids).toEqual(["in"]);
  });

  it("emanation: measured from the origin token's edge, origin excluded unless included", () => {
    const tokens = [tok("caster", 0, 0, 0, 2), tok("near", 5.4, 0), tok("far", 5.6, 0)];
    expect(findAffectedTokens(m("emanation"), tokens)).toEqual(["near"]);
    expect(findAffectedTokens(m("emanation"), tokens, { includeOrigin: true })).toEqual(["caster", "near"]);
  });
});
