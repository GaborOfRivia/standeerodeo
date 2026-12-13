import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import OBR, { obrReady } from "./obr-sdk";
import type { ModelIndexEntry } from "./model-props";

export const MODEL_BUCKET = "models";
export const MAX_MODEL_UPLOAD_BYTES = 20 * 1024 * 1024;

const ALLOWED_EXTENSIONS = new Set([".glb", ".gltf", ".obj", ".mtl", ".png", ".jpg", ".jpeg"]);
const PRIMARY_MODEL_EXT = /\.(?:glb|gltf|obj)$/i;

let cachedClient: SupabaseClient | null = null;

export function isSupabaseConfigured(): boolean {
  return Boolean(import.meta.env["VITE_SUPABASE_URL"] && import.meta.env["VITE_SUPABASE_ANON_KEY"]);
}

function getSupabase(): SupabaseClient {
  const url = import.meta.env["VITE_SUPABASE_URL"];
  const key = import.meta.env["VITE_SUPABASE_ANON_KEY"];
  if (!url || !key) {
    throw new Error("Supabase Storage is not configured (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY missing).");
  }
  if (!cachedClient) cachedClient = createClient(url, key);
  return cachedClient;
}

export async function getOwlbearRoomFolder(): Promise<string> {
  if (!OBR.isAvailable) throw new Error("Room storage is only available inside Owlbear Rodeo.");
  await obrReady();
  const roomId = OBR.room?.id;
  if (!roomId || typeof roomId !== "string") throw new Error("Owlbear room ID is not available.");
  return roomId.replace(/[^a-zA-Z0-9_-]/g, "_");
}

function fileExtension(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot >= 0 ? name.slice(dot).toLowerCase() : "";
}

function sanitizeFileName(name: string): string {
  const base = name.split(/[/\\]/).pop() ?? "";
  if (!base || base === "." || base === ".." || base.includes("..")) {
    throw new Error(`Invalid file name: ${name}`);
  }
  return base;
}

function randomPrefix(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID().slice(0, 8);
  }
  return Math.random().toString(36).slice(2, 10);
}

export function validateUploadFiles(files: File[]): { primaryFile: File; safeNames: string[] } {
  if (files.length === 0) throw new Error("Select at least one model file.");

  const safeNames: string[] = [];
  let primaryFile: File | undefined;

  for (const file of files) {
    const safeName = sanitizeFileName(file.name);
    const ext = fileExtension(safeName);
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      throw new Error(`Unsupported file type "${safeName}". Allowed: .glb, .gltf, .obj, .mtl, .png, .jpg.`);
    }
    if (file.size > MAX_MODEL_UPLOAD_BYTES) {
      throw new Error(`"${safeName}" is ${(file.size / 1024 / 1024).toFixed(1)} MB (max 20 MB).`);
    }
    safeNames.push(safeName);
    if (!primaryFile && PRIMARY_MODEL_EXT.test(safeName)) primaryFile = file;
  }

  if (!primaryFile) {
    throw new Error("Include at least one .glb, .gltf, or .obj file.");
  }

  return { primaryFile, safeNames };
}

export type UploadProgress = {
  completed: number;
  total: number;
  currentFile: string;
};

export async function uploadRoomModel(
  files: File[],
  onProgress?: (progress: UploadProgress) => void,
): Promise<{ url: string; name: string; storagePaths: string[] }> {
  const { primaryFile, safeNames } = validateUploadFiles(files);
  const supabase = getSupabase();
  const roomFolder = await getOwlbearRoomFolder();
  const folder = `${roomFolder}/${randomPrefix()}`;

  const uploadedPaths: string[] = [];
  let primaryPath = "";

  try {
    for (let i = 0; i < files.length; i++) {
      const file = files[i]!;
      const safeName = safeNames[i]!;
      const storagePath = `${folder}/${safeName}`;
      onProgress?.({ completed: i, total: files.length, currentFile: safeName });

      const { error } = await supabase.storage.from(MODEL_BUCKET).upload(storagePath, file, {
        upsert: false,
        ...(file.type ? { contentType: file.type } : {}),
      });
      if (error) throw new Error(`Upload failed for "${safeName}": ${error.message}`);
      uploadedPaths.push(storagePath);
      if (file === primaryFile) primaryPath = storagePath;
    }
    onProgress?.({ completed: files.length, total: files.length, currentFile: "" });
  } catch (error) {
    if (uploadedPaths.length > 0) {
      await supabase.storage.from(MODEL_BUCKET).remove(uploadedPaths).catch(() => {});
    }
    throw error;
  }

  const { data } = supabase.storage.from(MODEL_BUCKET).getPublicUrl(primaryPath);
  if (!data?.publicUrl) throw new Error("Could not resolve public URL for uploaded model.");

  return {
    url: data.publicUrl,
    name: sanitizeFileName(primaryFile.name),
    storagePaths: uploadedPaths,
  };
}

export async function listRoomModels(): Promise<ModelIndexEntry[]> {
  if (!isSupabaseConfigured() || !OBR.isAvailable) return [];
  const supabase = getSupabase();
  const roomFolder = await getOwlbearRoomFolder();

  const { data: topEntries, error } = await supabase.storage.from(MODEL_BUCKET).list(roomFolder, {
    limit: 100,
    sortBy: { column: "created_at", order: "desc" },
  });
  if (error) throw new Error(`Failed to list room models: ${error.message}`);
  if (!topEntries?.length) return [];

  const results: ModelIndexEntry[] = [];
  const subfolders = topEntries.filter((entry) => entry.id === null);
  const directFiles = topEntries.filter((entry) => entry.id !== null && PRIMARY_MODEL_EXT.test(entry.name));

  for (const file of directFiles) {
    const path = `${roomFolder}/${file.name}`;
    const { data } = supabase.storage.from(MODEL_BUCKET).getPublicUrl(path);
    if (data?.publicUrl) {
      results.push({
        name: file.name,
        url: data.publicUrl,
        defaultSizeFt: 5,
        source: "room",
        storagePaths: [path],
      });
    }
  }

  const folderLists = await Promise.all(
    subfolders.map(async (sub) => {
      const prefix = `${roomFolder}/${sub.name}`;
      const { data: files, error: subErr } = await supabase.storage.from(MODEL_BUCKET).list(prefix, { limit: 100 });
      if (subErr || !files) return null;
      return { prefix, files };
    }),
  );

  for (const folder of folderLists) {
    if (!folder) continue;
    const allPaths = folder.files.filter((f) => f.id !== null).map((f) => `${folder.prefix}/${f.name}`);
    const modelFiles = folder.files.filter((f) => f.id !== null && PRIMARY_MODEL_EXT.test(f.name));
    for (const modelFile of modelFiles) {
      const modelPath = `${folder.prefix}/${modelFile.name}`;
      const { data } = supabase.storage.from(MODEL_BUCKET).getPublicUrl(modelPath);
      if (data?.publicUrl) {
        results.push({
          name: modelFile.name,
          url: data.publicUrl,
          defaultSizeFt: 5,
          source: "room",
          storagePaths: allPaths,
        });
      }
    }
  }

  return results;
}

export async function deleteRoomModel(storagePaths: string[]): Promise<void> {
  if (storagePaths.length === 0) return;
  const supabase = getSupabase();
  const { error } = await supabase.storage.from(MODEL_BUCKET).remove(storagePaths);
  if (error) throw new Error(`Delete failed: ${error.message}`);
}
