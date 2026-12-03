import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import WallCustomizationPanel from "@/components/WallCustomizationPanel";

const api = vi.hoisted(() => ({
  chooseWallTexture: vi.fn(),
  saveDefaultWallAppearance: vi.fn(),
  saveWallAppearanceOverride: vi.fn(),
}));

vi.mock("@/lib/wall-customization", () => ({
  DEFAULT_WALL_APPEARANCE: {
    profile: "solid",
    heightFt: 10,
    thickness: 0.1,
    textureUrl: "",
  },
  isWallProfile: (value: unknown) => value === "solid" || value === "low" || value === "palisade",
  chooseWallTexture: api.chooseWallTexture,
  saveDefaultWallAppearance: api.saveDefaultWallAppearance,
  saveWallAppearanceOverride: api.saveWallAppearanceOverride,
}));

beforeEach(() => {
  api.chooseWallTexture.mockReset().mockResolvedValue(null);
  api.saveDefaultWallAppearance.mockReset().mockResolvedValue(undefined);
  api.saveWallAppearanceOverride.mockReset().mockResolvedValue(undefined);
});

describe("WallCustomizationPanel", () => {
  it("saves a global profile selection", async () => {
    render(
      <WallCustomizationPanel
        defaults={{ profile: "solid", heightFt: 10, thickness: 0.1, textureUrl: "" }}
        paths={[]}
        onClose={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByLabelText("Default wall shape"), {
      target: { value: "palisade" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save global default" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Global wall settings saved.");
    expect(api.saveDefaultWallAppearance).toHaveBeenCalledWith({
      profile: "palisade",
      heightFt: 10,
      thickness: 0.1,
      textureUrl: "",
    });
  });

  it("saves a per-wall override", async () => {
    render(
      <WallCustomizationPanel
        defaults={{ profile: "solid", heightFt: 10, thickness: 0.1, textureUrl: "" }}
        paths={[{ id: "wall-1", name: "Stone wall", overrides: {} }]}
        onClose={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByLabelText("Select wall to customize"), {
      target: { value: "wall-1" },
    });
    fireEvent.change(screen.getByLabelText("Wall height override"), { target: { value: "6" } });
    fireEvent.click(screen.getByRole("button", { name: "Save wall override" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Wall settings saved.");
    expect(api.saveWallAppearanceOverride).toHaveBeenCalledWith("wall-1", { heightFt: 6 });
  });
});
