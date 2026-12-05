import { describe, expect, it } from "vitest";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

describe("model catalogue scanner", () => {
  it("finds GLB GLTF OBJ recursively, uses size 5 when unknown and preserves configured sizes", async () => {
    const folder = await mkdtemp(join(tmpdir(), "model-index-"));
    try {
      await mkdir(join(folder, "room"));
      await Promise.all(["barrel.glb", "crate.obj", "crate.mtl", "texture.png", "room/table.gltf"].map((name) => writeFile(join(folder, name), "")));
      await writeFile(join(folder, "index.json"), JSON.stringify([{ name: "Custom barrel", file: "/models/barrel.glb", defaultSizeFt: 3 }]));
      const script = "../../scripts/generate-model-index.mjs";
      const { generateModelIndex } = await import(script);
      await generateModelIndex(folder);
      expect(JSON.parse(await readFile(join(folder, "index.json"), "utf8"))).toEqual([
        { name: "Custom barrel", file: "/models/barrel.glb", defaultSizeFt: 3 },
        { name: "crate", file: "/models/crate.obj", defaultSizeFt: 5 },
        { name: "table", file: "/models/room/table.gltf", defaultSizeFt: 5 },
      ]);
    } finally { await rm(folder, { recursive: true, force: true }); }
  });
});