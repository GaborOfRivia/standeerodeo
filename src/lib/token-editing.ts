import type { Image } from "@owlbear-rodeo/sdk";
import OBR, { obrReady } from "./obr-sdk";
import {
  HEIGHT_KEY,
  MAX_STANDEE_SCALE,
  MIN_STANDEE_SCALE,
  PORTRAIT_KEY,
  STANDEE_SCALE_KEY,
} from "./scene-data";
import { MODEL_KEY, validateModelConfig, type ModelConfig } from "./model-props";

async function requireGm(): Promise<void> {
  if (!OBR.isAvailable) throw new Error("Token editing is only available inside Owlbear Rodeo.");
  await obrReady();
  if ((await OBR.player.getRole()) !== "GM") throw new Error("Only the GM can edit tokens.");
}

async function updateToken(tokenId: string, update: (item: Image) => void): Promise<void> {
  await requireGm();
  await OBR.scene.items.updateItems<Image>([tokenId], (items) => {
    for (const item of items) update(item);
  });
}

/** Opens Owlbear's image picker and saves the selected image as the token portrait. */
export async function chooseTokenPortrait(tokenId: string): Promise<boolean> {
  await requireGm();
  const images = await OBR.assets.downloadImages(false, undefined, "CHARACTER");
  const url = images[0]?.image.url;
  if (!url) return false;
  await updateToken(tokenId, (item) => {
    item.metadata[PORTRAIT_KEY] = url;
  });
  return true;
}

export async function removeTokenPortrait(tokenId: string): Promise<void> {
  await updateToken(tokenId, (item) => {
    delete item.metadata[PORTRAIT_KEY];
  });
}

export async function setTokenHeight(tokenId: string, height: number): Promise<void> {
  if (!Number.isFinite(height) || height < 0)
    throw new Error("Height must be a non-negative number of feet.");
  await updateToken(tokenId, (item) => {
    item.metadata[HEIGHT_KEY] = height;
  });
}

export async function setTokenStandeeScale(tokenId: string, scale: number): Promise<void> {
  if (!Number.isFinite(scale) || scale < MIN_STANDEE_SCALE || scale > MAX_STANDEE_SCALE) {
    throw new Error(
      `Standee size must be between ${MIN_STANDEE_SCALE * 100}% and ${MAX_STANDEE_SCALE * 100}%.`,
    );
  }
  await requireGm();
  await OBR.scene.items.updateItems([tokenId], (items) => {
    for (const item of items) {
      if (!["CHARACTER", "MOUNT", "PROP"].includes(item.layer)) {
        throw new Error("Standee size can only be changed for CHARACTER, MOUNT, or PROP items.");
      }
      item.metadata[STANDEE_SCALE_KEY] = scale;
    }
  });
}

export async function setTokenModel(tokenId: string, config: ModelConfig): Promise<void> {
  validateModelConfig(config);
  await requireGm();
  await OBR.scene.items.updateItems([tokenId], (items) => {
    for (const item of items) {
      if (item.layer !== "PROP") throw new Error("Models can only be assigned to PROP items.");
      item.metadata[MODEL_KEY] = { ...config };
    }
  });
}

export async function removeTokenModel(tokenId: string): Promise<void> {
  await requireGm();
  await OBR.scene.items.updateItems([tokenId], (items) => {
    for (const item of items) {
      if (item.layer !== "PROP") throw new Error("Models can only be assigned to PROP items.");
      delete item.metadata[MODEL_KEY];
    }
  });
}
