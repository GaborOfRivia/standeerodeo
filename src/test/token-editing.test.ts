import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Image } from "@owlbear-rodeo/sdk";
import { chooseTokenPortrait, removeTokenPortrait, setTokenHeight, setTokenModel, removeTokenModel } from "@/lib/token-editing";

const api = vi.hoisted(() => ({
  role: "GM" as "GM" | "PLAYER",
  getRole: vi.fn(),
  downloadImages: vi.fn(),
  updateItems: vi.fn(),
}));

vi.mock("@owlbear-rodeo/sdk", () => ({
  default: {
    isAvailable: true,
    isReady: true,
    player: { getRole: api.getRole },
    assets: { downloadImages: api.downloadImages },
    scene: { items: { updateItems: api.updateItems } },
  },
}));

function applyLastUpdate(item: Image): void {
  const update = api.updateItems.mock.calls.at(-1)?.[1] as ((items: Image[]) => void) | undefined;
  expect(update).toBeDefined();
  update?.([item]);
}

beforeEach(() => {
  api.role = "GM";
  api.getRole.mockReset().mockImplementation(async () => api.role);
  api.downloadImages.mockReset().mockResolvedValue([{ image: { url: "https://example.com/portrait.webp" } }]);
  api.updateItems.mockReset().mockResolvedValue(undefined);
});

describe("token editing", () => {
  it("opens Owlbear's picker and stores the chosen portrait URL for the GM", async () => {
    await expect(chooseTokenPortrait("token-1")).resolves.toBe(true);
    expect(api.downloadImages).toHaveBeenCalledWith(false, undefined, "CHARACTER");
    expect(api.updateItems.mock.calls[0]?.[0]).toEqual(["token-1"]);
    const item = { metadata: {} } as Image;
    applyLastUpdate(item);
    expect(item.metadata["standee/portrait"]).toBe("https://example.com/portrait.webp");
  });

  it("rejects portrait editing for players before opening the picker", async () => {
    api.role = "PLAYER";
    await expect(chooseTokenPortrait("token-1")).rejects.toThrow("Only the GM can edit tokens.");
    expect(api.downloadImages).not.toHaveBeenCalled();
    expect(api.updateItems).not.toHaveBeenCalled();
  });

  it("removes only the custom portrait metadata", async () => {
    await removeTokenPortrait("token-1");
    const item = { metadata: { "standee/portrait": "https://example.com/portrait.webp", "standee/height": 10 } } as unknown as Image;
    applyLastUpdate(item);
    expect(item.metadata).toEqual({ "standee/height": 10 });
  });

  it("stores the entered height in feet under standee/height", async () => {
    await setTokenHeight("token-1", 12.5);
    const item = { metadata: {} } as Image;
    applyLastUpdate(item);
    expect(item.metadata["standee/height"]).toBe(12.5);
  });

  it("rejects invalid negative heights without updating the token", async () => {
    await expect(setTokenHeight("token-1", -1)).rejects.toThrow("Height must be a non-negative number of feet.");
    expect(api.updateItems).not.toHaveBeenCalled();
  });

  it("stores the model rotation, size and height in standee/model for a GM PROP anchor", async () => {
    const model = { file: "/models/barrel.glb", rotationDeg: 359, sizeFt: 10, heightFt: 2.5 };
    await setTokenModel("prop-1", model);
    const item = { layer: "PROP", metadata: { "standee/portrait": "portrait.png" } } as unknown as Image;
    applyLastUpdate(item);
    expect(item.metadata["standee/model"]).toEqual(model);
    expect(item.metadata["standee/portrait"]).toBe("portrait.png");
  });

  it("prevents players from assigning or removing models", async () => {
    api.role = "PLAYER";
    await expect(setTokenModel("prop", { file: "/models/barrel.obj", rotationDeg: 0, sizeFt: 5, heightFt: 0 })).rejects.toThrow("Only the GM");
    await expect(removeTokenModel("prop")).rejects.toThrow("Only the GM");
    expect(api.updateItems).not.toHaveBeenCalled();
  });

  it("removes model metadata without changing portrait or token height", async () => {
    await removeTokenModel("prop");
    const item = { layer: "PROP", metadata: { "standee/model": {}, "standee/height": 10, "standee/portrait": "portrait.png" } } as unknown as Image;
    applyLastUpdate(item);
    expect(item.metadata).toEqual({ "standee/height": 10, "standee/portrait": "portrait.png" });
  });

  it("rejects non-PROP anchors", async () => {
    await setTokenModel("character", { file: "/models/barrel.obj", rotationDeg: 0, sizeFt: 5, heightFt: 0 });
    const item = { layer: "CHARACTER", metadata: {} } as Image;
    expect(() => applyLastUpdate(item)).toThrow("PROP");
    expect(item.metadata).toEqual({});
  });
});
