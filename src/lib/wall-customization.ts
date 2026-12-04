import type { Path } from "@owlbear-rodeo/sdk";
import OBR, { obrReady } from "./obr-sdk";

export const WALL_APPEARANCE_KEY = "standee/wall-appearance";
export const WALL_DEFAULTS_KEY = "standee/wall-defaults";
export const PHYSICAL_WALL_HEIGHT_KEY = "standee/physical-wall-height";
export const DEFAULT_PHYSICAL_WALL_HEIGHT_FT = 10;

export type WallProfile = "solid" | "low" | "palisade";

export type WallAppearance = {
  profile: WallProfile;
  heightFt: number;
  thickness: number;
  textureUrl: string;
};

export type WallAppearanceOverrides = {
  profile?: WallProfile;
  heightFt?: number;
  thickness?: number;
  textureUrl?: string | null;
};

export const DEFAULT_WALL_APPEARANCE: WallAppearance = {
  profile: "solid",
  heightFt: 10,
  thickness: 0.1,
  textureUrl: "",
};

export function parsePhysicalWallHeight(value: unknown): number {
  const height = Number(value);
  return Number.isFinite(height) && height >= 0 && height <= 30
    ? height
    : DEFAULT_PHYSICAL_WALL_HEIGHT_FT;
}

export function isWallProfile(value: unknown): value is WallProfile {
  return value === "solid" || value === "low" || value === "palisade";
}

function parseHeight(value: unknown): number | undefined {
  const height = Number(value);
  return Number.isFinite(height) && height >= 0 && height <= 30 ? height : undefined;
}

function parseThickness(value: unknown): number | undefined {
  const thickness = Number(value);
  return Number.isFinite(thickness) && thickness >= 0.05 && thickness <= 2 ? thickness : undefined;
}

export function parseWallAppearance(value: unknown): WallAppearance {
  if (!value || typeof value !== "object") return { ...DEFAULT_WALL_APPEARANCE };
  const record = value as Record<string, unknown>;
  return {
    profile: isWallProfile(record["profile"]) ? record["profile"] : DEFAULT_WALL_APPEARANCE.profile,
    heightFt: parseHeight(record["heightFt"]) ?? DEFAULT_WALL_APPEARANCE.heightFt,
    thickness: parseThickness(record["thickness"]) ?? DEFAULT_WALL_APPEARANCE.thickness,
    textureUrl: typeof record["textureUrl"] === "string" ? record["textureUrl"].trim() : "",
  };
}

export function parseWallAppearanceOverrides(value: unknown): WallAppearanceOverrides {
  if (!value || typeof value !== "object") return {};
  const record = value as Record<string, unknown>;
  const overrides: WallAppearanceOverrides = {};
  if (isWallProfile(record["profile"])) overrides.profile = record["profile"];
  const heightFt = parseHeight(record["heightFt"]);
  if (heightFt !== undefined) overrides.heightFt = heightFt;
  const thickness = parseThickness(record["thickness"]);
  if (thickness !== undefined) overrides.thickness = thickness;
  if (record["textureUrl"] === null) overrides.textureUrl = null;
  else if (typeof record["textureUrl"] === "string")
    overrides.textureUrl = record["textureUrl"].trim();
  return overrides;
}

export function resolveWallAppearance(
  defaults: WallAppearance,
  overrides: WallAppearanceOverrides,
): WallAppearance {
  return {
    profile: overrides.profile ?? defaults.profile,
    heightFt: overrides.heightFt ?? defaults.heightFt,
    thickness: overrides.thickness ?? defaults.thickness,
    textureUrl: overrides.textureUrl === null ? "" : (overrides.textureUrl ?? defaults.textureUrl),
  };
}

async function requireGm(): Promise<void> {
  if (!OBR.isAvailable)
    throw new Error("Wall customization is only available inside Owlbear Rodeo.");
  await obrReady();
  if ((await OBR.player.getRole()) !== "GM") throw new Error("Only the GM can customize walls.");
}

export async function saveDefaultWallAppearance(appearance: WallAppearance): Promise<void> {
  await requireGm();
  await OBR.scene.setMetadata({ [WALL_DEFAULTS_KEY]: parseWallAppearance(appearance) });
}

export async function savePhysicalWallHeight(heightFt: number): Promise<void> {
  await requireGm();
  await OBR.scene.setMetadata({ [PHYSICAL_WALL_HEIGHT_KEY]: parsePhysicalWallHeight(heightFt) });
}

export async function saveWallAppearanceOverride(
  pathId: string,
  overrides: WallAppearanceOverrides | null,
): Promise<void> {
  await requireGm();
  await OBR.scene.items.updateItems<Path>([pathId], (items) => {
    for (const item of items) {
      if (overrides) item.metadata[WALL_APPEARANCE_KEY] = parseWallAppearanceOverrides(overrides);
      else delete item.metadata[WALL_APPEARANCE_KEY];
    }
  });
}

export async function chooseWallTexture(): Promise<string | null> {
  await requireGm();
  const images = await OBR.assets.downloadImages(false);
  return images[0]?.image.url || null;
}
