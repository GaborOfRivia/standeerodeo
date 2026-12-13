import { copyFile, mkdir } from "node:fs/promises";
import { resolve } from "node:path";

const publicDir = resolve("public");
const outputPublicDir = resolve(".output/public");
const corsAssets = ["manifest.json", "extension-icon-v1.png"];

await mkdir(outputPublicDir, { recursive: true });
for (const asset of corsAssets) {
  await copyFile(resolve(publicDir, asset), resolve(outputPublicDir, asset));
}
