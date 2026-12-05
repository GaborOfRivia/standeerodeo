import type { Image } from "@owlbear-rodeo/sdk";
import OBR, { obrReady } from "./obr-sdk";
import { HEIGHT_KEY, MODEL_METADATA_KEY, PORTRAIT_KEY, type PropModel } from "./scene-data";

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

async function updatePropModel(
  tokenId: string,
  update: (metadata: Image["metadata"]) => void,
): Promise<void> {
  await requireGm();
  const item = (await OBR.scene.items.getItems()).find((candidate) => candidate.id === tokenId);
  if (!item || item.type !== "IMAGE" || item.layer !== "PROP") {
    throw new Error("3D models can only be assigned to image items on the PROP layer.");
  }
  await OBR.scene.items.updateItems<Image>([tokenId], (items) => {
    for (const prop of items) update(prop.metadata);
  });
}

export async function setPropModel(tokenId: string, model: PropModel): Promise<void> {
  if (!/^\/models\/[^/\\]+\.(?:glb|gltf|obj)$/i.test(model.file)) {
    throw new Error("Choose a model file from the model list.");
  }
  if (
    !Number.isFinite(model.rotationDeg) ||
    !Number.isFinite(model.sizeFt) ||
    model.sizeFt <= 0 ||
    !Number.isFinite(model.heightFt)
  ) {
    throw new Error(
      "Rotation, size, and height offset must be valid numbers; size must be greater than zero.",
    );
  }
  await updatePropModel(tokenId, (metadata) => {
    metadata[MODEL_METADATA_KEY] = {
      file: model.file,
      rotationDeg: ((model.rotationDeg % 360) + 360) % 360,
      sizeFt: model.sizeFt,
      heightFt: model.heightFt,
    };
  });
}

export async function removePropModel(tokenId: string): Promise<void> {
  await updatePropModel(tokenId, (metadata) => {
    delete metadata[MODEL_METADATA_KEY];
  });
}
