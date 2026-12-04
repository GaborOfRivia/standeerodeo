import { describe, expect, it } from "vitest";
import { buildVisibleRulerOutlineCommands, parseRulerSyncMessage } from "@/lib/ruler-sync";
import { Command } from "@/lib/obr-sdk";
import type { RulerMeasurement } from "@/lib/ruler-geometry";
import type { VisionPolygon } from "@/lib/player-vision";

const measurement: RulerMeasurement = {
  shape: "cube",
  start: { x: 0, z: 0 },
  end: { x: 2, z: 0 },
  cylinderHeightFt: 10,
};

describe("ruler-sync", () => {
  it("accepts valid state and request messages and rejects malformed payloads", () => {
    expect(parseRulerSyncMessage({ type: "request" })).toEqual({ type: "request" });
    expect(parseRulerSyncMessage({ type: "state", sequence: 3, measurement })).toEqual({
      type: "state",
      sequence: 3,
      measurement,
    });
    expect(parseRulerSyncMessage({ type: "state", sequence: -1, measurement })).toBeNull();
    expect(
      parseRulerSyncMessage({ type: "state", sequence: 3, measurement: { shape: "unknown" } }),
    ).toBeNull();
  });

  it("clips 2D ruler outline commands to the player's visible polygons", () => {
    const visibleHalf: VisionPolygon[] = [
      [
        [-1, -1],
        [1, -1],
        [1, 3],
        [-1, 3],
      ],
    ];
    const commands = buildVisibleRulerOutlineCommands(measurement, 100, visibleHalf);

    expect(commands.length).toBeGreaterThan(0);
    expect(commands.length % 2).toBe(0);
    expect(commands.every((command) => command[1]! <= 100)).toBe(true);
    expect(
      commands
        .filter((_, index) => index % 2 === 0)
        .every((command) => command[0] === Command.MOVE),
    ).toBe(true);
    expect(
      commands
        .filter((_, index) => index % 2 === 1)
        .every((command) => command[0] === Command.LINE),
    ).toBe(true);
  });

  it("does not produce map geometry without a visible area or valid DPI", () => {
    expect(buildVisibleRulerOutlineCommands(measurement, 100, [])).toEqual([]);
    expect(
      buildVisibleRulerOutlineCommands(measurement, 0, [
        [
          [0, 0],
          [1, 0],
          [1, 1],
        ],
      ]),
    ).toEqual([]);
  });
});
