import { describe, expect, it } from "vitest";
import { buildSceneFromItems } from "@/lib/scene-data";
import { isModelFile, modelWarnings, parseModelConfig, validateModelConfig } from "@/lib/model-props";
import type { Item } from "@owlbear-rodeo/sdk";

describe("model prop rules", () => {
  it("defaults an unknown size to 5 feet", () => {
    expect(parseModelConfig({ file: "/models/barrel.glb" })).toEqual({ file: "/models/barrel.glb", rotationDeg: 0, sizeFt: 5, heightFt: 0 });
  });
  it("accepts only local GLB GLTF and OBJ files", () => {
    expect(isModelFile("/models/barrel.obj")).toBe(true);
    expect(isModelFile("/models/room/model.gltf")).toBe(true);
    expect(isModelFile("/models/barrel.glb")).toBe(true);
    expect(isModelFile("/models/../secret.glb")).toBe(false);
    expect(isModelFile("https://host/model.glb")).toBe(false);
  });
  it("limits editable rotation to 0–359 degrees", () => {
    const model = { file: "/models/barrel.glb", rotationDeg: 359, sizeFt: 5, heightFt: 0 };
    expect(() => validateModelConfig(model)).not.toThrow();
    expect(() => validateModelConfig({ ...model, rotationDeg: 360 })).toThrow("359");
    expect(() => validateModelConfig({ ...model, rotationDeg: -1 })).toThrow("359");
  });
  it("requires positive size and permits finite height offsets", () => {
    const model = { file: "/models/barrel.glb", rotationDeg: 0, sizeFt: 5, heightFt: -2 };
    expect(() => validateModelConfig(model)).not.toThrow();
    expect(() => validateModelConfig({ ...model, sizeFt: 0 })).toThrow("positive");
    expect(() => validateModelConfig({ ...model, heightFt: NaN })).toThrow("Height");
  });
  it("warns only above 30,000 triangles", () => {
    expect(modelWarnings(30_000, 0)).toHaveLength(0);
    expect(modelWarnings(30_001, 0)).toHaveLength(1);
  });
  it("warns only above 5 MB", () => {
    expect(modelWarnings(0, 5 * 1024 * 1024)).toHaveLength(0);
    expect(modelWarnings(0, 5 * 1024 * 1024 + 1)).toHaveLength(1);
  });
  it("uses model metadata only for PROP anchors, including non-image items", () => {
    const prop = { id: "prop", type: "SHAPE", layer: "PROP", name: "Barrel", position: { x: 300, y: 150 }, metadata: { "standee/model": { file: "/models/barrel.obj", rotationDeg: 90, sizeFt: 10, heightFt: 2 } } } as unknown as Item;
    const scene = buildSceneFromItems([prop, { ...prop, id: "character", type: "IMAGE", layer: "CHARACTER" }], 150);
    expect(scene.tokens[0]).toMatchObject({ x: 2, z: 1, sizeCells: 2, model: { file: "/models/barrel.obj", heightFt: 2 } });
    expect(scene.tokens[1]?.model).toBeUndefined();
  });
});