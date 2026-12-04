import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createMapPropCandidate,
  createManualMapProp,
  deduplicateMapPropDetections,
  getMapPropTileRegions,
  getMapPropPosition,
  getDefaultMapPropHeight,
  addMapProp,
  MAP_PROPS_KEY,
  parseMapProps,
  removeMapProp,
  saveMapProps,
  updateMapProp,
  type MapProp,
} from "@/lib/map-props";
import type { MapFloor } from "@/lib/scene-data";

const obr = vi.hoisted(() => ({
  available: true,
  role: "GM",
  image: null as {
    id: string;
    type: "IMAGE";
    layer: "MAP";
    metadata: Record<string, unknown>;
  } | null,
}));

vi.mock("@/lib/obr-sdk", () => ({
  default: {
    get isAvailable() {
      return obr.available;
    },
    player: { getRole: async () => obr.role },
    scene: {
      items: {
        updateItems: async (
          ids: string[],
          update: (items: NonNullable<typeof obr.image>[]) => void,
        ) => {
          const item = obr.image && ids.includes(obr.image.id) ? obr.image : null;
          update(item ? [item] : []);
        },
      },
    },
  },
  obrReady: async () => {},
}));

const map: MapFloor = {
  id: "map-1",
  name: "Test map",
  url: "",
  imageWidth: 1000,
  imageHeight: 800,
  x: 10,
  z: 20,
  width: 10,
  height: 8,
  offsetX: 1,
  offsetZ: -1,
  scaleX: 2,
  scaleY: 0.5,
  rotationDeg: 90,
  props: [],
};

beforeEach(() => {
  obr.available = true;
  obr.role = "GM";
  obr.image = {
    id: "map-1",
    type: "IMAGE",
    layer: "MAP",
    metadata: {},
  };
});

describe("map object placement", () => {
  it("transforms normalized image coordinates through map offset, scale, and rotation", () => {
    expect(
      getMapPropPosition(map, {
        id: "tree-1",
        label: "tree",
        kind: "tree",
        u: 1,
        v: 0,
        widthFraction: 0.2,
        depthFraction: 0.25,
        heightFt: 20,
      }),
    ).toEqual({
      x: 12.5,
      z: 32,
      width: 4,
      depth: 1,
      rotationDeg: 90,
    });
  });

  it("maps supported detector results to normalized, reviewable candidates", () => {
    expect(
      createMapPropCandidate(
        {
          bbox: [10, 20, 40, 20],
          class: "potted plant",
          score: 0.72,
        },
        100,
        200,
        "candidate-1",
      ),
    ).toEqual({
      id: "candidate-1",
      label: "potted plant",
      sourceClass: "potted plant",
      kind: "plant",
      u: 0.3,
      v: 0.15,
      widthFraction: 0.4,
      depthFraction: 0.1,
      heightFt: 5,
      confidence: 0.72,
      selected: false,
    });
    expect(
      createMapPropCandidate(
        {
          bbox: [0, 0, 10, 10],
          class: "person",
          score: 0.9,
        },
        100,
        100,
        "candidate-2",
      ),
    ).toBeNull();
  });

  it("rejects malformed or out-of-range saved placements", () => {
    expect(
      parseMapProps([
        {
          id: "valid",
          label: "chair",
          kind: "chair",
          u: 0.5,
          v: 0.5,
          widthFraction: 0.1,
          depthFraction: 0.1,
          heightFt: 3,
        },
        {
          id: "outside",
          label: "tree",
          kind: "tree",
          u: 1.1,
          v: 0.5,
          widthFraction: 0.1,
          depthFraction: 0.1,
          heightFt: 20,
        },
        null,
      ]),
    ).toEqual([
      {
        id: "valid",
        label: "chair",
        kind: "chair",
        u: 0.5,
        v: 0.5,
        widthFraction: 0.1,
        depthFraction: 0.1,
        heightFt: 3,
      },
    ]);
  });

  it("creates manual placements using the inverse map transform", () => {
    const config = {
      mapId: map.id,
      kind: "tree" as const,
      widthCells: 2,
      depthCells: 1,
      heightFt: getDefaultMapPropHeight("tree"),
    };
    expect(createManualMapProp(map, 12.5, 32, config, "manual-1")).toMatchObject({
      id: "manual-1",
      kind: "tree",
      u: 1,
      v: 0,
      widthFraction: 0.1,
      depthFraction: 0.25,
    });
    expect(createManualMapProp(map, 100, 100, config, "outside")).toBeNull();
  });

  it("merges overlapping tile results and keeps the higher-confidence detection", () => {
    expect(
      deduplicateMapPropDetections(
        [
          { bbox: [10, 10, 30, 30], class: "chair", score: 0.7 },
          { bbox: [12, 12, 30, 30], class: "chair", score: 0.9 },
          { bbox: [70, 70, 20, 20], class: "chair", score: 0.6 },
        ],
        100,
        100,
      ),
    ).toHaveLength(2);
    expect(
      deduplicateMapPropDetections(
        [
          { bbox: [10, 10, 30, 30], class: "chair", score: 0.7 },
          { bbox: [12, 12, 30, 30], class: "chair", score: 0.9 },
        ],
        100,
        100,
      )[0]?.confidence,
    ).toBe(0.9);
  });

  it("tiles large images with overlap and covers the final image edge", () => {
    const tiles = getMapPropTileRegions(1500, 1000, 768);
    expect(tiles).toHaveLength(6);
    expect(Math.max(...tiles.map((tile) => tile.x + tile.width))).toBe(1500);
    expect(Math.max(...tiles.map((tile) => tile.y + tile.height))).toBe(1000);
    expect(tiles.some((tile) => tile.x === 366 && tile.y === 232)).toBe(true);
  });

  it("persists approved props on the selected Owlbear map item", async () => {
    const prop: MapProp = {
      id: "chair-1",
      label: "chair",
      kind: "chair",
      u: 0.4,
      v: 0.6,
      widthFraction: 0.12,
      depthFraction: 0.1,
      heightFt: 3,
    };

    await saveMapProps("map-1", [prop]);

    expect(obr.image?.metadata[MAP_PROPS_KEY]).toEqual([prop]);
  });

  it("adds, edits, and removes manually placed props without replacing siblings", async () => {
    const first: MapProp = {
      id: "tree-1",
      label: "tree",
      kind: "tree",
      u: 0.4,
      v: 0.6,
      widthFraction: 0.12,
      depthFraction: 0.1,
      heightFt: 20,
    };
    const second: MapProp = { ...first, id: "chair-1", kind: "chair", label: "chair" };

    await addMapProp("map-1", first);
    await addMapProp("map-1", second);
    await updateMapProp("map-1", "tree-1", { heightFt: 25 });
    expect(obr.image?.metadata[MAP_PROPS_KEY]).toEqual([{ ...first, heightFt: 25 }, second]);

    await removeMapProp("map-1", "tree-1");
    expect(obr.image?.metadata[MAP_PROPS_KEY]).toEqual([second]);
  });
});
