import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildSceneFromItems,
  DYNAMIC_FOG_LIGHT_KEY,
  loadSceneData,
  MOCK_TOKENS,
  subscribeSceneData,
  type SceneData,
} from "@/lib/scene-data";
import type { Image, Item } from "@owlbear-rodeo/sdk";

const obr = vi.hoisted(() => ({
  isAvailable: true,
  isReady: true,
  sceneReady: true,
  dpi: 150,
  items: [] as Item[],
  readyListeners: new Set<(ready: boolean) => void>(),
  itemsListeners: new Set<(items: Item[]) => void>(),
}));

vi.mock("@owlbear-rodeo/sdk", () => ({
  Command: { MOVE: 0, LINE: 1, QUAD: 2, CONIC: 3, CUBIC: 4, CLOSE: 5 },
  default: {
    get isAvailable() {
      return obr.isAvailable;
    },
    get isReady() {
      return obr.isReady;
    },
    onReady: (cb: () => void) => cb(),
    scene: {
      isReady: () => Promise.resolve(obr.sceneReady),
      onReadyChange: (cb: (ready: boolean) => void) => {
        obr.readyListeners.add(cb);
        return () => obr.readyListeners.delete(cb);
      },
      items: {
        getItems: () => Promise.resolve(obr.items),
        onChange: (cb: (items: Item[]) => void) => {
          obr.itemsListeners.add(cb);
          return () => obr.itemsListeners.delete(cb);
        },
      },
      grid: {
        getDpi: () => Promise.resolve(obr.dpi),
      },
    },
  },
}));

function makeImageItem(overrides: Partial<Image> = {}): Image {
  return {
    id: "img-1",
    type: "IMAGE",
    name: "Hero",
    visible: true,
    locked: false,
    createdUserId: "u1",
    zIndex: 0,
    lastModified: "",
    lastModifiedUserId: "u1",
    position: { x: 300, y: -150 },
    rotation: 0,
    scale: { x: 1, y: 1 },
    metadata: {},
    layer: "CHARACTER",
    image: { width: 150, height: 150, mime: "image/png", url: "https://example.com/hero.png" },
    grid: { dpi: 150, offset: { x: 75, y: 75 } },
    text: {
      plainText: "",
      richText: [],
      type: "PLAIN",
      width: "AUTO",
      height: "AUTO",
      style: {
        fillColor: "#000",
        fillOpacity: 1,
        strokeColor: "#000",
        strokeOpacity: 1,
        strokeWidth: 0,
        textAlign: "CENTER",
        textAlignVertical: "MIDDLE",
        fontFamily: "sans-serif",
        fontSize: 16,
        fontWeight: 400,
        lineHeight: 1.2,
        padding: 0,
      },
    },
    textItemType: "LABEL",
    ...overrides,
  };
}

afterEach(() => {
  obr.isAvailable = true;
  obr.isReady = true;
  obr.sceneReady = true;
  obr.dpi = 150;
  obr.items = [];
  obr.readyListeners.clear();
  obr.itemsListeners.clear();
});

describe("scene-data", () => {
  it("keeps wall names and per-path appearance overrides when building the scene", () => {
    const wall = {
      id: "wall-1",
      type: "PATH",
      name: "Stone arch",
      visible: true,
      layer: "FOG",
      commands: [
        [0, 0, 0],
        [1, 150, 0],
      ],
      position: { x: 0, y: 0 },
      rotation: 0,
      scale: { x: 1, y: 1 },
      metadata: {
        "standee/wall-appearance": { profile: "palisade", heightFt: 6 },
      },
    } as unknown as Item;

    expect(buildSceneFromItems([wall], 150).walls).toEqual([
      {
        id: "wall-1",
        name: "Stone arch",
        x1: 0,
        z1: 0,
        x2: 1,
        z2: 0,
        overrides: { profile: "palisade", heightFt: 6 },
      },
    ]);
  });

  it("converts manually drawn WALL items with their item transform", () => {
    const wall = {
      id: "manual-wall",
      type: "WALL",
      name: "Manual wall",
      visible: true,
      layer: "FOG",
      points: [{ x: 0, y: 0 }, { x: 150, y: 0 }],
      position: { x: 150, y: 300 },
      rotation: 90,
      scale: { x: 2, y: 1 },
      blocking: true,
      metadata: {},
    } as unknown as Item;

    const scene = buildSceneFromItems([wall], 150);

    expect(scene.walls).toHaveLength(1);
    expect(scene.walls[0]).toMatchObject({
      id: "manual-wall",
      name: "Manual wall",
      x1: 1,
      z1: 2,
      x2: 1,
      z2: 4,
    });
    expect(scene.visionWalls).toHaveLength(1);
    expect(scene.effectWalls).toHaveLength(1);
  });

  it("renders non-blocking WALL items without adding them to blockers", () => {
    const wall = {
      id: "decorative-wall",
      type: "WALL",
      name: "Decorative wall",
      visible: true,
      layer: "FOG",
      points: [{ x: 0, y: 0 }, { x: 150, y: 0 }],
      position: { x: 0, y: 0 },
      rotation: 0,
      scale: { x: 1, y: 1 },
      blocking: false,
      metadata: {},
    } as unknown as Item;

    const scene = buildSceneFromItems([wall], 150);

    expect(scene.walls).toHaveLength(1);
    expect(scene.visionWalls).toHaveLength(0);
    expect(scene.effectWalls).toHaveLength(0);
  });

  it("includes closed Dynamic Fog door spans in the player vision blockers", () => {
    const wall = {
      id: "wall-with-door",
      type: "PATH",
      visible: true,
      layer: "FOG",
      commands: [
        [0, 0, 0],
        [1, 300, 0],
      ],
      position: { x: 0, y: 0 },
      rotation: 0,
      scale: { x: 1, y: 1 },
      metadata: {
        "rodeo.owlbear.dynamic-fog/doors": [
          {
            open: false,
            start: { index: 0, distance: 75 },
            end: { index: 0, distance: 225 },
          },
        ],
      },
    } as unknown as Item;

    const scene = buildSceneFromItems([wall], 150);
    expect(scene.walls).toHaveLength(2);
    expect(scene.visionWalls).toHaveLength(3);
    expect(scene.visionWalls[1]).toMatchObject({ x1: 0.5, x2: 1.5 });
  });

  it("converts CHARACTER, MOUNT, and PROP IMAGE items and ignores other layers/types", () => {
    const items: Item[] = [
      makeImageItem({
        id: "char-1",
        layer: "CHARACTER",
        name: "Fighter",
        position: { x: 300, y: 150 },
        metadata: { "standee/height": 15, "standee/scale": 1.5 },
      }),
      makeImageItem({
        id: "mount-1",
        layer: "MOUNT",
        name: "",
        text: { ...makeImageItem().text, plainText: "Griffon" },
        position: { x: -150, y: 450 },
      }),
      makeImageItem({
        id: "prop-1",
        layer: "PROP",
        name: "Barrel",
        position: { x: 0, y: 0 },
      }),
      makeImageItem({
        id: "note-1",
        layer: "NOTE",
        name: "Ignored Note Image",
      }),
      {
        ...makeImageItem({ id: "shape-1", layer: "CHARACTER" }),
        type: "SHAPE",
      } as unknown as Item,
    ];

    const scene = buildSceneFromItems(items, 150);
    expect(scene.source).toBe("owlbear");
    expect(scene.tokens).toHaveLength(3);
    expect(scene.tokens[0]).toMatchObject({
      id: "char-1",
      name: "Fighter",
      x: 2,
      z: 1,
      height: 15,
      standeeScale: 1.5,
      sizeCells: 1,
      textureUrl: "https://example.com/hero.png",
      textureKind: "image",
      portraitStatus: "image",
    });
    expect(scene.tokens[1]).toMatchObject({
      id: "mount-1",
      name: "Griffon",
      x: -1,
      z: 3,
      height: 0,
    });
    expect(scene.tokens[2]).toMatchObject({
      id: "prop-1",
      name: "Barrel",
      x: 0,
      z: 0,
      height: 0,
    });
  });

  it("prefers standee/portrait metadata over the top-down token image", () => {
    const item = makeImageItem({
      metadata: { "standee/portrait": "https://example.com/portrait.jpg" },
      image: { width: 150, height: 150, mime: "video/mp4", url: "https://example.com/token.mp4" },
    });
    expect(buildSceneFromItems([item], 150).tokens[0]).toMatchObject({
      textureUrl: "https://example.com/portrait.jpg",
      textureKind: "image",
      portraitStatus: "portrait",
    });
  });

  it("uses a still item.image only when no custom portrait exists", () => {
    const item = makeImageItem({
      image: { width: 150, height: 150, mime: "image/webp", url: "https://example.com/token.webp" },
    });
    expect(buildSceneFromItems([item], 150).tokens[0]).toMatchObject({
      textureUrl: "https://example.com/token.webp",
      textureKind: "image",
      portraitStatus: "image",
    });
  });

  it("marks video token art for a one-frame canvas capture", () => {
    const item = makeImageItem({
      image: { width: 150, height: 150, mime: "video/mp4", url: "https://example.com/token.mp4" },
    });
    expect(buildSceneFromItems([item], 150).tokens[0]).toMatchObject({
      textureUrl: "https://example.com/token.mp4",
      textureKind: "video",
      portraitStatus: "video",
    });
  });

  it("keeps the letter placeholder for unsupported token art", () => {
    const item = makeImageItem({
      image: {
        width: 150,
        height: 150,
        mime: "application/octet-stream",
        url: "https://example.com/token.bin",
      },
    });
    const token = buildSceneFromItems([item], 150).tokens[0];
    expect(token).toMatchObject({ portraitStatus: "placeholder" });
    expect(token).not.toHaveProperty("textureUrl");
  });

  it("reads Dynamic Fog character light range in grid cells", () => {
    const character = makeImageItem({
      metadata: { [DYNAMIC_FOG_LIGHT_KEY]: { attenuationRadius: 450 } },
    });
    const prop = makeImageItem({
      id: "prop-light",
      layer: "PROP",
      metadata: { [DYNAMIC_FOG_LIGHT_KEY]: { attenuationRadius: 900 } },
    });
    const hiddenCharacter = makeImageItem({
      id: "hidden-character",
      visible: false,
      metadata: { [DYNAMIC_FOG_LIGHT_KEY]: { attenuationRadius: 900 } },
    });

    const tokens = buildSceneFromItems([character, prop, hiddenCharacter], 150).tokens;

    expect(tokens[0]).toMatchObject({ visionRangeCells: 3, visible: true });
    expect(tokens[1]?.visionRangeCells).toBeUndefined();
    expect(tokens[2]).toMatchObject({ visible: false, visionRangeCells: 6 });
  });

  it("extracts MAP IMAGE floor plane with position, scale, rotation, dimensions, and item.grid.dpi", () => {
    const mapItem = makeImageItem({
      id: "map-1",
      layer: "MAP",
      name: "Dungeon",
      position: { x: 300, y: 600 },
      scale: { x: 2, y: 1.5 },
      rotation: 90,
      image: { width: 1000, height: 800, mime: "image/webp", url: "https://example.com/map.webp" },
      grid: { dpi: 100, offset: { x: 500, y: 400 } },
    });

    const scene = buildSceneFromItems([mapItem], 150);
    expect(scene.tokens).toHaveLength(0);
    expect(scene.maps).toEqual([
      {
        id: "map-1",
        name: "Dungeon",
        url: "https://example.com/map.webp",
        visible: true,
        imageWidth: 1000,
        imageHeight: 800,
        x: 2,
        z: 4,
        width: 10,
        height: 8,
        offsetX: 0,
        offsetZ: 0,
        scaleX: 2,
        scaleY: 1.5,
        rotationDeg: 90,
        props: [],
      },
    ]);
  });

  it("includes MAP IMAGE items even if image.url is empty", () => {
    const mapWithoutUrl = makeImageItem({
      id: "map-empty",
      layer: "MAP",
      name: "Unloaded Map",
      image: { width: 0, height: 0, mime: "", url: "" },
    });
    const scene = buildSceneFromItems([mapWithoutUrl], 150);
    expect(scene.maps).toHaveLength(1);
    expect(scene.maps[0]).toMatchObject({ id: "map-empty", name: "Unloaded Map", url: "" });
  });

  it("waits for OBR.scene.isReady() and updates live on OBR.scene.items.onChange", async () => {
    obr.sceneReady = false;
    obr.items = [makeImageItem({ id: "t1", name: "Rogue", position: { x: 150, y: 150 } })];

    const updates: SceneData[] = [];
    const errors: unknown[] = [];
    const unsub = subscribeSceneData(
      (data) => updates.push(data),
      (err) => errors.push(err),
    );

    await vi.waitFor(() => {
      expect(updates.at(-1)?.reason).toBe("waiting for Owlbear scene");
    });
    expect(updates.at(-1)?.source).toBe("mock");

    obr.sceneReady = true;
    for (const cb of obr.readyListeners) cb(true);

    await vi.waitFor(() => {
      expect(updates.at(-1)?.source).toBe("owlbear");
    });
    expect(updates.at(-1)?.tokens.map((t) => t.name)).toEqual(["Rogue"]);

    const nextItems = [
      makeImageItem({ id: "t1", name: "Rogue", position: { x: 450, y: 300 } }),
      makeImageItem({ id: "t2", name: "Cleric", position: { x: 0, y: 0 } }),
    ];
    for (const cb of obr.itemsListeners) cb(nextItems);

    expect(updates.at(-1)?.tokens).toHaveLength(2);
    expect(updates.at(-1)?.tokens[0]).toMatchObject({ x: 3, z: 2 });
    expect(errors).toEqual([]);

    unsub();
    expect(obr.readyListeners.size).toBe(0);
    expect(obr.itemsListeners.size).toBe(0);
  });

  it("explains why demo data is used when OBR is unavailable", async () => {
    obr.isAvailable = false;
    const data = await loadSceneData();
    expect(data.source).toBe("mock");
    expect(data.tokens).toEqual(MOCK_TOKENS);
    expect(data.reason).toBe("Owlbear Rodeo not detected");
  });
});
