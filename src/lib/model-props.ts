export const MODEL_KEY = "standee/model";
export const MODEL_TRIANGLE_LIMIT = 30_000;
export const MODEL_FILE_LIMIT = 5 * 1024 * 1024;
export type ModelConfig = { file: string; rotationDeg: number; sizeFt: number; heightFt: number };
export type ModelIndexEntry = { name: string; file: string; defaultSizeFt: number };

export function isModelFile(file: unknown): file is string {
  return typeof file === "string" && /^\/models\/.+\.(?:glb|gltf|obj)$/i.test(file)
    && !file.includes("..") && !/[\\?#]/.test(file);
}

export function parseModelConfig(value: unknown): ModelConfig | undefined {
  if (!value || typeof value !== "object") return undefined;
  const v = value as Record<string, unknown>;
  if (!isModelFile(v["file"])) return undefined;
  const number = (key: string, fallback: number) => typeof v[key] === "number" && Number.isFinite(v[key]) ? Number(v[key]) : fallback;
  const rotation = number("rotationDeg", 0);
  return {
    file: v["file"],
    rotationDeg: ((rotation % 360) + 360) % 360,
    sizeFt: Math.max(0.01, number("sizeFt", 5)),
    heightFt: number("heightFt", 0),
  };
}

export function validateModelConfig(config: ModelConfig): void {
  if (!isModelFile(config.file)) throw new Error("Choose a GLB, GLTF or OBJ file from /models/.");
  if (!Number.isFinite(config.rotationDeg) || config.rotationDeg < 0 || config.rotationDeg > 359) throw new Error("Rotation must be between 0 and 359 degrees.");
  if (!Number.isFinite(config.sizeFt) || config.sizeFt <= 0) throw new Error("Size must be a positive number of feet.");
  if (!Number.isFinite(config.heightFt)) throw new Error("Height offset must be a number of feet.");
}

export function modelWarnings(triangles: number, fileSize: number): string[] {
  const warnings: string[] = [];
  if (triangles > MODEL_TRIANGLE_LIMIT) warnings.push("More than 30,000 triangles — may be slow on phones.");
  if (fileSize > MODEL_FILE_LIMIT) warnings.push("File exceeds 5 MB — may load slowly on phones.");
  return warnings;
}

export async function loadModelIndex(signal?: AbortSignal): Promise<ModelIndexEntry[]> {
  const response = await fetch("/models/index.json", signal ? { signal } : {});
  if (!response.ok) throw new Error(`Model list failed to load (HTTP ${response.status}).`);
  const entries: unknown = await response.json();
  if (!Array.isArray(entries)) throw new Error("Invalid model list.");
  return entries.flatMap((entry: unknown) => {
    if (!entry || typeof entry !== "object") return [];
    const v = entry as Record<string, unknown>;
    if (!isModelFile(v["file"]) || typeof v["name"] !== "string") return [];
    const size = v["defaultSizeFt"];
    return [{ name: v["name"], file: v["file"], defaultSizeFt: typeof size === "number" && Number.isFinite(size) && size > 0 ? size : 5 }];
  });
}