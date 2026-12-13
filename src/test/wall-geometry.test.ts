import { describe, expect, it } from "vitest";
import type { Item } from "@owlbear-rodeo/sdk";
import { buildFogBlockingSegments, buildFogPathSegments } from "@/lib/wall-geometry";

function pathItem(
  commands: unknown[],
  overrides: Partial<Item> = {},
): Item {
  return {
    id: "fog-path-1",
    type: "PATH",
    name: "Fog wall",
    visible: true,
    locked: false,
    createdUserId: "gm",
    zIndex: 0,
    lastModified: "",
    lastModifiedUserId: "gm",
    position: { x: 150, y: 300 },
    rotation: 0,
    scale: { x: 1, y: 1 },
    metadata: {},
    layer: "FOG",
    commands,
    ...overrides,
  } as unknown as Item;
}

describe("buildFogPathSegments", () => {
  it("applies item position, scale, rotation, and scene DPI to MOVE/LINE commands", () => {
    const item = pathItem(
      [[0, 0, 0], [1, 150, 0]],
      { scale: { x: 2, y: 1 }, rotation: 90 },
    );

    const segments = buildFogPathSegments([item], 150);

    expect(segments).toHaveLength(1);
    expect(segments[0]).toMatchObject({ id: "fog-path-1", name: "Fog wall" });
    expect(segments[0]?.start[0]).toBeCloseTo(1);
    expect(segments[0]?.start[1]).toBeCloseTo(2);
    expect(segments[0]?.end[0]).toBeCloseTo(1);
    expect(segments[0]?.end[1]).toBeCloseTo(4);
  });

  it("closes subpaths and approximates quadratic, conic, and cubic curves", () => {
    const item = pathItem([
      [0, 0, 0],
      [2, 75, 0, 150, 0],
      [3, 225, 75, 300, 0, 0.8],
      [4, 375, 0, 450, 75, 525, 0],
      [5],
    ]);

    const segments = buildFogPathSegments([item], 150);

    expect(segments.length).toBe(25);
    expect(segments[0]?.start).toEqual([1, 2]);
    expect(segments.at(-1)?.end).toEqual([1, 2]);
    expect(segments.every((segment) => segment.start.every(Number.isFinite) && segment.end.every(Number.isFinite))).toBe(true);
  });

  it("ignores non-FOG paths, non-PATH items, and invisible paths", () => {
    const commands = [[0, 0, 0], [1, 150, 0]];
    const visible = pathItem(commands);
    const wrongLayer = pathItem(commands, { layer: "DRAWING" });
    const invisible = pathItem(commands, { visible: false });
    const wrongType = pathItem(commands, { type: "WALL" });

    expect(buildFogPathSegments([visible, wrongLayer, invisible, wrongType], 150)).toHaveLength(1);
  });


  it("renders a closed Dynamic Fog door in its wall opening", () => {
    const item = pathItem(
      [[0, 0, 0], [1, 300, 0]],
      {
        metadata: {
          "rodeo.owlbear.dynamic-fog/doors": [
            {
              open: false,
              start: { index: 0, distance: 75 },
              end: { index: 0, distance: 225 },
            },
          ],
        },
      },
    );

    const segments = buildFogPathSegments([item], 150);

    expect(segments).toHaveLength(3);
    expect(segments[0]).toMatchObject({ start: [1, 2], end: [1.5, 2] });
    expect(segments[1]).toMatchObject({
      start: [1.5, 2],
      end: [2.5, 2],
      isDoor: true,
    });
    expect(segments[2]).toMatchObject({ start: [2.5, 2], end: [3, 2] });
  });

  it("shows an open Dynamic Fog door leaf while leaving its opening clear", () => {
    const item = pathItem(
      [[0, 0, 0], [1, 300, 0]],
      {
        metadata: {
          "rodeo.owlbear.dynamic-fog/doors": [
            {
              open: true,
              start: { index: 0, distance: 75 },
              end: { index: 0, distance: 225 },
            },
          ],
        },
      },
    );

    const segments = buildFogPathSegments([item], 150);

    expect(segments).toHaveLength(3);
    expect(segments[1]).toMatchObject({
      start: [1.5, 2],
      end: [2.5, 2],
      isDoor: true,
      doorOpen: true,
    });
  });

  it("keeps closed doors solid for line of sight and leaves open doors unblocked", () => {
    const makeDoor = (open: boolean) =>
      pathItem(
        [[0, 0, 0], [1, 300, 0]],
        {
          metadata: {
            "rodeo.owlbear.dynamic-fog/doors": [
              {
                open,
                start: { index: 0, distance: 75 },
                end: { index: 0, distance: 225 },
              },
            ],
          },
        },
      );

    const closedDoor = buildFogBlockingSegments([makeDoor(false)], 150);
    const openDoor = buildFogBlockingSegments([makeDoor(true)], 150);

    expect(closedDoor).toHaveLength(3);
    expect(closedDoor[1]).toMatchObject({ start: [1.5, 2], end: [2.5, 2] });
    expect(openDoor).toHaveLength(2);
  });

  it("handles an empty path and falls back to the default DPI", () => {
    const empty = pathItem([]);
    expect(buildFogPathSegments([empty], 0)).toEqual([]);
  });
});
