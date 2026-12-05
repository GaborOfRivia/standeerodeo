import { afterEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { acquireModel, createModelInstance, getModelDiagnostics } from "@/lib/model-loader";

afterEach(() => vi.restoreAllMocks());
const obj = "v 0 0 0\nv 2 0 0\nv 0 3 1\nf 1 2 3\n";
describe("model normalization and cache", () => {
  it("normalizes longest horizontal side to feet / 5 and centres XZ with lowest point at zero", () => {
    const source = new THREE.Group();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(4, 8, 2), new THREE.MeshStandardMaterial());
    mesh.position.set(12, 6, -7);
    source.add(mesh);
    const instance = createModelInstance(source, 10);
    const box = new THREE.Box3().setFromObject(instance);
    const size = box.getSize(new THREE.Vector3());
    expect(Math.max(size.x, size.z)).toBeCloseTo(2);
    expect(box.min.y).toBeCloseTo(0);
    expect(box.getCenter(new THREE.Vector3()).x).toBeCloseTo(0);
    expect(box.getCenter(new THREE.Vector3()).z).toBeCloseTo(0);
    expect(mesh.position.toArray()).toEqual([12, 6, -7]);
    const anchored = new THREE.Group();
    anchored.position.set(3, 15 / 5, -2);
    anchored.rotation.y = Math.PI / 2;
    anchored.add(instance);
    expect(new THREE.Box3().setFromObject(anchored).min.y).toBeCloseTo(3);
  });
  it("loads OBJ once per file, clones repeats and disposes only on final removal", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(obj));
    const first = acquireModel("/models/cache-test.obj");
    const second = acquireModel("/models/cache-test.obj");
    try {
      const source = await first.promise;
      expect(await second.promise).toBe(source);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const a = createModelInstance(source, 5);
      const b = createModelInstance(source, 5);
      expect(a.children[0]?.children[0]).not.toBe(b.children[0]?.children[0]);
      const mesh = source.children.find((node): node is THREE.Mesh => node instanceof THREE.Mesh);
      if (!mesh) throw new Error("Missing parsed OBJ mesh");
      const disposed = vi.spyOn(mesh.geometry, "dispose");
      const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      expect(material?.side).toBe(THREE.DoubleSide);
      const texture = new THREE.Texture();
      if (material instanceof THREE.MeshPhongMaterial) material.map = texture;
      const textureDisposed = vi.spyOn(texture, "dispose");
      expect(getModelDiagnostics()["/models/cache-test.obj"]).toMatchObject({ status: "loaded", triangles: 1, fileSize: new TextEncoder().encode(obj).byteLength, instances: 2 });
      first.release();
      expect(disposed).not.toHaveBeenCalled();
      second.release();
      expect(disposed).toHaveBeenCalledOnce();
      expect(textureDisposed).toHaveBeenCalledOnce();
    } finally { first.release(); second.release(); }
  });
  it("reports a failed load without suppressing its reason", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("Not found", { status: 404 }));
    const resource = acquireModel("/models/missing.obj");
    await expect(resource.promise).rejects.toThrow("HTTP 404");
    expect(getModelDiagnostics()["/models/missing.obj"]).toMatchObject({ status: "failed", error: "HTTP 404: /models/missing.obj" });
    resource.release();
  });
});