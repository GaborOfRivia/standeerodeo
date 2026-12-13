export const MODEL_KEY = "standee/model";
export const MODEL_TRIANGLE_LIMIT = 30_000;
export const MODEL_FILE_LIMIT = 5 * 1024 * 1024;
export type ModelConfig = { url: string; rotationDeg: number; sizeFt: number; heightFt: number };
export type ModelIndexEntry = {
  name: string;
  url: string;
  defaultSizeFt: number;
  source?: "builtin" | "room";
  storagePaths?: string[];
};

const MODEL_EXT_RE = /\.(?:glb|gltf|obj)$/i;

export function isModelUrl(url: unknown): url is string {
  if (typeof url !== "string" || !url.trim()) return false;
  if (url.startsWith("/models/")) {
    return MODEL_EXT_RE.test(url) && !url.includes("..") && !/[\\?#]/.test(url);
  }
  try {
    const parsed = new URL(url);
    return (parsed.protocol === "https:" || parsed.protocol === "http:") && MODEL_EXT_RE.test(parsed.pathname);
  } catch {
    return false;
  }
}

export function parseModelConfig(value: unknown): ModelConfig | undefined {
  if (!value || typeof value !== "object") return undefined;
  const v = value as Record<string, unknown>;
  const rawUrl = v["url"] ?? v["file"];
  if (!isModelUrl(rawUrl)) return undefined;
  const number = (key: string, fallback: number) =>
    typeof v[key] === "number" && Number.isFinite(v[key]) ? Number(v[key]) : fallback;
  const rotation = number("rotationDeg", 0);
  return {
    url: rawUrl,
    rotationDeg: ((rotation % 360) + 360) % 360,
    sizeFt: Math.max(0.01, number("sizeFt", 5)),
    heightFt: number("heightFt", 0),
  };
}

export function validateModelConfig(config: ModelConfig): void {
  if (!isModelUrl(config.url)) throw new Error("Choose a GLB, GLTF or OBJ model URL.");
  if (!Number.isFinite(config.rotationDeg) || config.rotationDeg < 0 || config.rotationDeg > 359) {
    throw new Error("Rotation must be between 0 and 359 degrees.");
  }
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
    const url = v["url"] ?? v["file"];
    if (!isModelUrl(url) || typeof v["name"] !== "string") return [];
    const size = v["defaultSizeFt"];
    return [
      {
        name: v["name"],
        url,
        defaultSizeFt: typeof size === "number" && Number.isFinite(size) && size > 0 ? size : 5,
        source: "builtin" as const,
      },
    ];
  });
}
