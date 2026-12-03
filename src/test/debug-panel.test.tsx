import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import DebugPanel from "@/components/DebugPanel";
import { loadDebugData } from "@/lib/obr-debug";
import { DOORS_METADATA_KEY } from "@/lib/scene-data";
import { getTextureStatus, loadSceneTexture } from "@/lib/texture-loader";
import type { Image, Item, Path } from "@owlbear-rodeo/sdk";

const obr = vi.hoisted(() => ({
  isAvailable: true,
  isReady: true,
  sceneReady: true,
  items: [] as Item[],
  getItemsImpl: null as (() => Promise<Item[]>) | null,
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
    player: { getRole: () => Promise.resolve("GM") },
    scene: {
      isReady: () => Promise.resolve(obr.sceneReady),
      onReadyChange: () => () => {},
      items: {
        getItems: () => (obr.getItemsImpl ? obr.getItemsImpl() : Promise.resolve(obr.items)),
      },
      grid: {
        getDpi: () => Promise.resolve(150),
        getScale: () => Promise.resolve({ raw: "5ft" }),
        getType: () => Promise.resolve("SQUARE"),
      },
    },
  },
}));

function makeItem(overrides: Partial<Image>): Image {
  return {
    id: "item-1",
    type: "IMAGE",
    name: "Battlemap",
    visible: true,
    locked: false,
    createdUserId: "u1",
    zIndex: 0,
    lastModified: "",
    lastModifiedUserId: "u1",
    position: { x: 0, y: 0 },
    rotation: 0,
    scale: { x: 1, y: 1 },
    metadata: {},
    layer: "MAP",
    image: { width: 3000, height: 2000, mime: "", url: "" },
    grid: { dpi: 150, offset: { x: 0, y: 0 } },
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

function makePathItem(overrides: Partial<Path> & { id: string }): Path {
  const { id, ...rest } = overrides;
  return {
    id,
    type: "PATH",
    name: "Fog wall",
    visible: true,
    locked: false,
    createdUserId: "u1",
    zIndex: 0,
    lastModified: "",
    lastModifiedUserId: "u1",
    position: { x: 0, y: 0 },
    rotation: 0,
    scale: { x: 1, y: 1 },
    metadata: {},
    layer: "FOG",
    commands: [],
    style: { fillColor: "#000", fillOpacity: 1, strokeColor: "#000", strokeOpacity: 1, strokeWidth: 1, strokeDash: [] },
    fillRule: "NONZERO",
    ...rest,
  };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  obr.isAvailable = true;
  obr.isReady = true;
  obr.sceneReady = true;
  obr.items = [];
  obr.getItemsImpl = null;
});

describe("DebugPanel & texture fallback", () => {
  it("lists MAP IMAGE item with no extra filter and renders Items by type and layer table", async () => {
    obr.items = [
      makeItem({ id: "map-1", name: "Cave Map", layer: "MAP", image: { width: 3000, height: 2000, mime: "", url: "" } }),
      makeItem({ id: "tok-1", name: "Goblin", layer: "CHARACTER", image: { width: 150, height: 150, mime: "image/png", url: "" } }),
    ];

    render(<DebugPanel />);

    expect(await screen.findByText("Items by type and layer")).toBeInTheDocument();
    expect(screen.getByText("Map floor (1)")).toBeInTheDocument();
    expect(screen.getByText(/Cave Map/)).toBeInTheDocument();
    expect(screen.getByText(/3000×2000 px/)).toBeInTheDocument();
    expect(screen.getByText("Tokens (1)")).toBeInTheDocument();
    expect(screen.getByText(/Goblin/)).toBeInTheDocument();
  });

  it("turns Loading into an error message after timeout and records the failing step", async () => {
    obr.getItemsImpl = () => new Promise<Item[]>(() => {});
    const onProgress = vi.fn();
    await expect(loadDebugData({ timeoutMs: 20, onProgress })).rejects.toThrow(/Timed out.*items read/);
    const lastSteps = onProgress.mock.calls.at(-1)?.[0] as Array<{ id: string; status: string }> | undefined;
    expect(lastSteps?.find((s) => s.id === "items_read")?.status).toBe("failed");
  });

  it("falls back to original image texture when canvas downscale fails (e.g. tainted canvas)", () => {
    const fakeTexture = new THREE.Texture({ width: 4096, height: 4096 } as HTMLImageElement);
    const loadSpy = vi
      .spyOn(THREE.TextureLoader.prototype, "load")
      .mockImplementation((_url, onLoad) => {
        onLoad?.(fakeTexture);
        return fakeTexture;
      });
    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tagName: string) => {
      if (tagName === "canvas") {
        return {
          width: 0,
          height: 0,
          getContext: () => ({
            drawImage: () => {
              throw new DOMException("Tainted canvas", "SecurityError");
            },
          }),
        } as unknown as HTMLCanvasElement;
      }
      return origCreateElement(tagName);
    });

    const onSuccess = vi.fn();
    const onFailure = vi.fn();
    loadSceneTexture("https://example.com/huge-map.png", onSuccess, onFailure);

    expect(loadSpy).toHaveBeenCalledOnce();
    expect(onFailure).not.toHaveBeenCalled();
    expect(onSuccess).toHaveBeenCalledWith(
      expect.objectContaining({
        texture: fakeTexture,
        width: 4096,
        height: 4096,
        downscaled: false,
      }),
    );
    const status = getTextureStatus("https://example.com/huge-map.png");
    expect(status.state).toBe("ok");
    expect(status.steps.downscaled.state).toBe("fallback");
  });

  it("shows pretty-printed doors, commands and position for the first three FOG PATH items with the doors key", async () => {
    const doors = [{ id: "door-a", position: { x: 10, y: 20 }, rotation: 90, width: 2, state: "OPEN" }];
    obr.items = [
      makePathItem({
        id: "fog-1",
        commands: [[0, 0, 0], [1, 100, 0]] as unknown as Path["commands"],
        metadata: { [DOORS_METADATA_KEY]: doors, "rodeo.owlbear.forecast-item": { id: "f1", type: "IMAGE" } },
      }),
      makePathItem({ id: "fog-2", position: { x: 300, y: 450 }, commands: [[0, 5, 5]] as unknown as Path["commands"], metadata: { [DOORS_METADATA_KEY]: [] } }),
      makePathItem({ id: "fog-3", metadata: { [DOORS_METADATA_KEY]: null } }),
      makePathItem({ id: "fog-4", metadata: { [DOORS_METADATA_KEY]: [] } }),
      makeItem({ id: "img-1", layer: "FOG", metadata: { [DOORS_METADATA_KEY]: [] } }),
    ];

    render(<DebugPanel />);

    expect(await screen.findByText("Fog door details (3)")).toBeInTheDocument();
    expect(screen.getByText(/items with "rodeo\.owlbear\.dynamic-fog\/doors": 5/)).toBeInTheDocument();
    expect(screen.getByText(/FOG PATH items with the key: 4/)).toBeInTheDocument();

    const heading = screen.getByText("Fog door details (3)");
    const section = heading.nextElementSibling as HTMLElement;
    expect(section).toBeTruthy();
    expect(section.querySelectorAll("li")).toHaveLength(3);

    const pres = () => Array.from(section.querySelectorAll("pre")).map((p) => p.textContent ?? "");
    const doorsBlock = pres().find((t) => t.includes("door-a"));
    expect(doorsBlock).toBeDefined();
    expect(doorsBlock).toContain('"state": "OPEN"');
    expect(doorsBlock).toContain("\n");
    expect(pres().some((t) => t.includes('"x": 300'))).toBe(true);
    expect(pres().some((t) => t.includes('"id": "f1"'))).toBe(true);
    expect(section.textContent).not.toContain("fog-4");
  });
});
