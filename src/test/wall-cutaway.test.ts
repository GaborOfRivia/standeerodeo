import { describe, expect, it } from "vitest";
import { cutawayBlend, cutawayHeight, WALL_CUTAWAY, wallCutawayWeight } from "@/lib/wall-cutaway";

describe("wall cutaway", () => {
  it("starts enabled", () => {
    expect(WALL_CUTAWAY.defaultEnabled).toBe(true);
  });

  it("lowers camera-side walls to 2.5 ft without raising shorter walls", () => {
    expect(cutawayHeight(10, wallCutawayWeight(1, 6, 0.7))).toBe(2.5);
    expect(cutawayHeight(2, wallCutawayWeight(1, 6, 0.7))).toBe(2);
  });

  it("keeps far-side walls at the slider height", () => {
    expect(cutawayHeight(8, wallCutawayWeight(-1, 6, 0.7))).toBe(8);
  });

  it("starts blending above a horizontal dot product of 0.2", () => {
    expect(wallCutawayWeight(0.2, 6, 0.7)).toBe(0);
    expect(wallCutawayWeight(0.275, 6, 0.7)).toBeCloseTo(0.5);
  });

  it("fades out the cutaway by 12 cells from the orbit target", () => {
    expect(wallCutawayWeight(1, 11.5, 0.7)).toBeCloseTo(0.5);
    expect(wallCutawayWeight(1, 12, 0.7)).toBe(0);
    expect(wallCutawayWeight(1, 20, 0.7)).toBe(0);
  });

  it("disables the effect almost straight down and blends back when tilted", () => {
    expect(wallCutawayWeight(1, 6, 0.01)).toBe(0);
    expect(wallCutawayWeight(1, 6, 0.14)).toBeCloseTo(0.5);
  });

  it("smoothly restores full height when disabled", () => {
    expect(cutawayHeight(10, 0)).toBe(10);
    const blend = cutawayBlend(1 / 60);
    expect(blend).toBeGreaterThan(0);
    expect(blend).toBeLessThan(1);
    expect(cutawayHeight(10, 1 - blend)).toBeGreaterThan(2.5);
    expect(cutawayHeight(10, 1 - blend)).toBeLessThan(10);
    expect(cutawayBlend(1)).toBe(cutawayBlend(0.05));
  });
});