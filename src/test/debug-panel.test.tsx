import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import DebugPanel from "@/components/DebugPanel";
import { loadDebugData } from "@/lib/obr-debug";
import { getTextureStatus, loadSceneTexture } from "@/lib/texture-loader";
import type { Image, Item } from "@owlbear-rodeo/sdk";

const obr = vi.hoisted(() => ({
  isAvailable: true,
  isReady: true,
  sceneReady: true,
  items: [] as Item[],
  getItemsImpl: null as (() => Promise<Item[]>) | null,
}));

vi.mock("@owlbear-rodeo/sdk", () => ({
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
});
