import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Image } from "@owlbear-rodeo/sdk";
import {
  chooseTokenPortrait,
  removePropModel,
  removeTokenPortrait,
  setPropModel,
  setTokenHeight,
} from "@/lib/token-editing";

const api = vi.hoisted(() => ({
  role: "GM" as "GM" | "PLAYER",
  getRole: vi.fn(),
  downloadImages: vi.fn(),
  getItems: vi.fn(),
  updateItems: vi.fn(),
}));

vi.mock("@owlbear-rodeo/sdk", () => ({
  default: {
    isAvailable: true,
    isReady: true,
    player: { getRole: api.getRole },
    assets: { downloadImages: api.downloadImages },
    scene: { items: { getItems: api.getItems, updateItems: api.updateItems } },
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
  api.downloadImages
    .mockReset()
    .mockResolvedValue([{ image: { url: "https://example.com/portrait.webp" } }]);
  api.getItems.mockReset().mockResolvedValue([{ id: "token-1", type: "IMAGE", layer: "PROP" }]);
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
    const item = {
      metadata: { "standee/portrait": "https://example.com/portrait.webp", "standee/height": 10 },
    } as unknown as Image;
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
    await expect(setTokenHeight("token-1", -1)).rejects.toThrow(
      "Height must be a non-negative number of feet.",
    );
    expect(api.updateItems).not.toHaveBeenCalled();
  });

  it("stores model transform metadata on a PROP image and normalizes rotation", async () => {
    await setPropModel("token-1", {
      file: "/models/barrel.glb",
      rotationDeg: 370,
      sizeFt: 7.5,
      heightFt: 2,
    });
    const item = { metadata: {}, layer: "PROP" } as unknown as Image;
    applyLastUpdate(item);
    expect(item.metadata["standee/model"]).toEqual({
      file: "/models/barrel.glb",
      rotationDeg: 10,
      sizeFt: 7.5,
      heightFt: 2,
    });
  });

  it("rejects model metadata changes for non-PROP items", async () => {
    api.getItems.mockResolvedValue([{ id: "token-1", type: "IMAGE", layer: "CHARACTER" }]);
    await expect(removePropModel("token-1")).rejects.toThrow(
      "only be assigned to image items on the PROP layer",
    );
    expect(api.updateItems).not.toHaveBeenCalled();
  });

  it("removes only the model metadata", async () => {
    await removePropModel("token-1");
    const item = {
      metadata: { "standee/model": { file: "/models/barrel.glb" }, "standee/height": 5 },
      layer: "PROP",
    } as unknown as Image;
    applyLastUpdate(item);
    expect(item.metadata).toEqual({ "standee/height": 5 });
  });
});
