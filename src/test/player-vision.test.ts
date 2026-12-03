import { describe, expect, it } from "vitest";
import {
  buildVisibilityPolygons,
  clipSegmentsToVisibility,
  isPointVisible,
  type VisionPolygon,
  type VisionSegment,
} from "@/lib/player-vision";

describe("player vision", () => {
  it("fails closed when no character has an active light range", () => {
    const polygons = buildVisibilityPolygons([], []);

    expect(polygons).toEqual([]);
    expect(isPointVisible([0, 0], polygons)).toBe(false);
  });

  it("limits visibility by a character's light range and blocks it behind walls", () => {
    const wall: VisionSegment = { x1: 2, z1: -3, x2: 2, z2: 3 };
    const polygons = buildVisibilityPolygons([{ x: 0, z: 0, rangeCells: 5 }], [wall]);

    expect(isPointVisible([1, 0], polygons)).toBe(true);
    expect(isPointVisible([3, 0], polygons)).toBe(false);
    expect(isPointVisible([0, 4], polygons)).toBe(true);
    expect(isPointVisible([0, 6], polygons)).toBe(false);
  });

  it("shows wall sections only where they intersect a player's vision", () => {
    const wall: VisionSegment = { x1: -2, z1: 0, x2: 2, z2: 0 };
    const polygons: VisionPolygon[] = [
      [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ],
    ];

    expect(clipSegmentsToVisibility([wall], polygons)).toEqual([{ x1: -1, z1: 0, x2: 1, z2: 0 }]);
  });
});
