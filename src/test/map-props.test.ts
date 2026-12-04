import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createMapPropCandidate,
  getMapPropPosition,
  MAP_PROPS_KEY,
  parseMapProps,
  saveMapProps,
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
      selected: true,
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
});
