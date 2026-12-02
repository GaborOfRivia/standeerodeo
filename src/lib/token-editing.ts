import type { Image } from "@owlbear-rodeo/sdk";
import OBR, { obrReady } from "./obr-sdk";
import { HEIGHT_KEY, PORTRAIT_KEY } from "./scene-data";

async function requireGm(): Promise<void> {
  if (!OBR.isAvailable) throw new Error("Token editing is only available inside Owlbear Rodeo.");
  await obrReady();
  if (await OBR.player.getRole() !== "GM") throw new Error("Only the GM can edit tokens.");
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
  if (!Number.isFinite(height) || height < 0) throw new Error("Height must be a non-negative number of feet.");
  await updateToken(tokenId, (item) => {
    item.metadata[HEIGHT_KEY] = height;
  });
}
