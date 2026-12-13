import * as THREE from "three";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { isModelUrl, modelWarnings } from "./model-props";

export type ModelDiagnostic = {
  file: string;
  status: "loading" | "loaded" | "failed" | "unloaded";
  triangles: number;
  fileSize: number;
  instances: number;
  error: string;
  warnings: string[];
};
let diagnostics: Record<string, ModelDiagnostic> = {};
const listeners = new Set<() => void>();
export const getModelDiagnostics = () => diagnostics;
export const subscribeModelDiagnostics = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
function report(file: string, patch: Partial<ModelDiagnostic>) {
  const previous = diagnostics[file] ?? { file, status: "loading", triangles: 0, fileSize: 0, instances: 0, error: "", warnings: [] };
  diagnostics = { ...diagnostics, [file]: { ...previous, ...patch } };
  for (const listener of listeners) listener();
}

export function disposeModel(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    geometries.add(node.geometry);
    for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
      materials.add(material);
      for (const value of Object.values(material)) if (value instanceof THREE.Texture) textures.add(value);
    }
    if (node instanceof THREE.SkinnedMesh) node.skeleton.dispose();
  });
  for (const geometry of geometries) geometry.dispose();
  for (const texture of textures) {
    texture.dispose();
    const image: unknown = texture.image;
    if (typeof ImageBitmap !== "undefined" && image instanceof ImageBitmap) image.close();
  }
  for (const material of materials) material.dispose();
}

/** Wrap rather than mutate the shared source; normalize in cells before anchor rotation. */
export function createModelInstance(source: THREE.Object3D, sizeFt: number): THREE.Group {
  const object = clone(source);
  const bounds = new THREE.Box3().setFromObject(object);
  const size = bounds.getSize(new THREE.Vector3());
  const longest = Math.max(size.x, size.z);
  if (bounds.isEmpty() || !Number.isFinite(longest) || longest <= 0) throw new Error("Model has no horizontal extent.");
  const scale = sizeFt / 5 / longest;
  const center = bounds.getCenter(new THREE.Vector3());
  const normalized = new THREE.Group();
  normalized.add(object);
  normalized.scale.setScalar(scale);
  normalized.position.set(-center.x * scale, -bounds.min.y * scale, -center.z * scale);
  const root = new THREE.Group();
  root.add(normalized);
  return root;
}

function modelExtension(url: string): string {
  try {
    return new URL(url, "http://placeholder.invalid").pathname;
  } catch {
    return url;
  }
}

async function loadModel(url: string): Promise<THREE.Object3D> {
  if (!isModelUrl(url)) throw new Error("Unsupported model URL.");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30_000);
  let data: ArrayBuffer;
  try {
    const response = await fetch(url, { signal: controller.signal, mode: "cors" });
    if (!response.ok) throw new Error(`HTTP ${response.status}: ${url}`);
    data = await response.arrayBuffer();
  } finally { clearTimeout(timer); }
  report(url, { fileSize: data.byteLength, warnings: modelWarnings(0, data.byteLength) });
  const base = url.slice(0, url.lastIndexOf("/") + 1);
  const manager = new THREE.LoadingManager();
  let dependencyError = "";
  manager.onError = (resourceUrl) => { dependencyError = `Failed to load model resource: ${resourceUrl}`; };
  let root: THREE.Object3D | undefined;
  try {
    if (/\.obj$/i.test(modelExtension(url))) {
      const [{ OBJLoader }, { MTLLoader }] = await Promise.all([
        import("three/examples/jsm/loaders/OBJLoader.js"),
        import("three/examples/jsm/loaders/MTLLoader.js"),
      ]);
      const text = new TextDecoder().decode(data);
      const loader = new OBJLoader(manager);
      const libraries = Array.from(text.matchAll(/^\s*mtllib\s+(.+)$/gm), (match) => match[1]?.trim()).filter((name): name is string => Boolean(name));
      if (libraries.length) {
        const mtlLoader = new MTLLoader(manager).setPath(base).setResourcePath(base).setCrossOrigin("anonymous");
        const creators = await Promise.all(libraries.map((name) => mtlLoader.loadAsync(name)));
        const combined = creators[0];
        if (combined) {
          for (const creator of creators.slice(1)) Object.assign(combined.materialsInfo, creator.materialsInfo);
          let pending = false;
          const complete = new Promise<void>((resolve) => {
            manager.onStart = () => { pending = true; };
            manager.onLoad = () => resolve();
          });
          combined.preload();
          loader.setMaterials(combined);
          root = loader.parse(text);
          if (pending) await complete;
        }
      }
      root ??= loader.parse(text);
    } else {
      const { GLTFLoader } = await import("three/examples/jsm/loaders/GLTFLoader.js");
      const gltf = await new GLTFLoader(manager).setCrossOrigin("anonymous").parseAsync(data, base);
      root = gltf.scene;
    }
    if (dependencyError) throw new Error(dependencyError);
    let triangles = 0;
    root.traverse((node) => {
      if (!(node instanceof THREE.Mesh)) return;
      triangles += (node.geometry.index?.count ?? node.geometry.getAttribute("position")?.count ?? 0) / 3;
      for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
        material.side = THREE.DoubleSide;
        material.needsUpdate = true;
      }
    });
    // Validate before publishing a source into the cache.
    createModelInstance(root, 5);
    report(url, { status: "loaded", triangles, error: "", warnings: modelWarnings(triangles, data.byteLength) });
    return root;
  } catch (error) {
    if (root) disposeModel(root);
    throw error;
  }
}

type CacheEntry = { refs: number; promise: Promise<THREE.Object3D>; source?: THREE.Object3D };
const cache = new Map<string, CacheEntry>();

/** Instances share immutable GPU resources until the final anchor releases them. */
export function acquireModel(url: string): { promise: Promise<THREE.Object3D>; release: () => void } {
  let entry = cache.get(url);
  if (!entry) {
    report(url, { status: "loading", triangles: 0, fileSize: 0, error: "", warnings: [] });
    const created: CacheEntry = { refs: 0, promise: Promise.resolve(new THREE.Group()) };
    cache.set(url, created);
    created.promise = loadModel(url).then((source) => {
      created.source = source;
      if (created.refs === 0) {
        disposeModel(source);
        report(url, { status: "unloaded", instances: 0 });
      }
      return source;
    }).catch((error: unknown) => {
      report(url, { status: "failed", error: error instanceof Error ? error.message : String(error) });
      throw error;
    });
    entry = created;
  }
  const owned = entry;
  owned.refs++;
  report(url, { instances: owned.refs });
  let released = false;
  return {
    promise: owned.promise,
    release: () => {
      if (released) return;
      released = true;
      owned.refs--;
      report(url, { instances: owned.refs });
      if (owned.refs === 0) {
        if (cache.get(url) === owned) cache.delete(url);
        if (owned.source) disposeModel(owned.source);
        if (diagnostics[url]?.status !== "failed") report(url, { status: "unloaded" });
      }
    },
  };
}
