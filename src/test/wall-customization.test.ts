import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Path } from "@owlbear-rodeo/sdk";
import {
  chooseWallTexture,
  DEFAULT_WALL_APPEARANCE,
  parseWallAppearance,
  parseWallAppearanceOverrides,
  resolveWallAppearance,
  saveDefaultWallAppearance,
  saveWallAppearanceOverride,
  WALL_APPEARANCE_KEY,
  WALL_DEFAULTS_KEY,
} from "@/lib/wall-customization";

const api = vi.hoisted(() => ({
  role: "GM" as "GM" | "PLAYER",
  setMetadata: vi.fn(),
  updateItems: vi.fn(),
  downloadImages: vi.fn(),
}));

vi.mock("@owlbear-rodeo/sdk", () => ({
  default: {
    isAvailable: true,
    isReady: true,
    player: { getRole: () => Promise.resolve(api.role) },
    assets: { downloadImages: api.downloadImages },
    scene: {
      setMetadata: api.setMetadata,
      items: { updateItems: api.updateItems },
    },
  },
}));

beforeEach(() => {
  api.role = "GM";
  api.setMetadata.mockReset().mockResolvedValue(undefined);
  api.updateItems.mockReset().mockResolvedValue(undefined);
  api.downloadImages
    .mockReset()
    .mockResolvedValue([{ image: { url: "https://example.com/stone.webp" } }]);
});

describe("wall customization", () => {
  it("uses safe defaults for missing or invalid scene settings", () => {
    expect(parseWallAppearance(null)).toEqual(DEFAULT_WALL_APPEARANCE);
    expect(parseWallAppearance({ profile: "unknown", heightFt: -1, thickness: 0 })).toEqual(
      DEFAULT_WALL_APPEARANCE,
    );
  });

  it("keeps valid per-wall overrides and falls back to global appearance", () => {
    const defaults = parseWallAppearance({
      profile: "solid",
      heightFt: 10,
      thickness: 0.1,
      textureUrl: "stone.png",
    });
    const overrides = parseWallAppearanceOverrides({ profile: "palisade", heightFt: 6 });

    expect(resolveWallAppearance(defaults, overrides)).toEqual({
      profile: "palisade",
      heightFt: 6,
      thickness: 0.1,
      textureUrl: "stone.png",
    });
  });

  it("allows a per-wall override to clear the inherited texture", () => {
    const defaults = { ...DEFAULT_WALL_APPEARANCE, textureUrl: "stone.png" };
    const overrides = parseWallAppearanceOverrides({ textureUrl: null });

    expect(resolveWallAppearance(defaults, overrides).textureUrl).toBe("");
  });

  it("saves scene defaults and per-path overrides without replacing other metadata", async () => {
    await saveDefaultWallAppearance({ ...DEFAULT_WALL_APPEARANCE, profile: "palisade" });
    expect(api.setMetadata).toHaveBeenCalledWith({
      [WALL_DEFAULTS_KEY]: { ...DEFAULT_WALL_APPEARANCE, profile: "palisade" },
    });

    await saveWallAppearanceOverride("wall-1", { heightFt: 6 });
    const update = api.updateItems.mock.calls[0]?.[1] as ((items: Path[]) => void) | undefined;
    const item = { metadata: { unrelated: true } } as unknown as Path;
    update?.([item]);
    expect(item.metadata).toEqual({ unrelated: true, [WALL_APPEARANCE_KEY]: { heightFt: 6 } });
  });

  it("restricts customizations to GMs and uses Owlbear's image picker", async () => {
    api.role = "PLAYER";
    await expect(saveDefaultWallAppearance(DEFAULT_WALL_APPEARANCE)).rejects.toThrow(
      "Only the GM can customize walls.",
    );
    expect(api.setMetadata).not.toHaveBeenCalled();

    api.role = "GM";
    await expect(chooseWallTexture()).resolves.toBe("https://example.com/stone.webp");
    expect(api.downloadImages).toHaveBeenCalledWith(false);
  });
});
