import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { resolve, relative, extname, basename } from "node:path";
import { fileURLToPath } from "node:url";

export async function generateModelIndex(folder = fileURLToPath(new URL("../public/models/", import.meta.url))) {
  await mkdir(folder, { recursive: true });
  let previous = [];
  try { previous = JSON.parse(await readFile(resolve(folder, "index.json"), "utf8")); } catch { /* New catalogue. */ }
  if (!Array.isArray(previous)) previous = [];
  const walk = async (directory) => {
    const entries = await readdir(directory, { withFileTypes: true });
    const files = await Promise.all(entries.map(async (entry) => {
      const path = resolve(directory, entry.name);
      if (entry.isDirectory()) return walk(path);
      return entry.isFile() && /\.(glb|gltf|obj)$/i.test(entry.name) ? [path] : [];
    }));
    return files.flat();
  };
  const files = (await walk(folder)).sort();
  const index = files.map((path) => {
    const file = `/models/${relative(folder, path).split("\\").join("/")}`;
    const old = previous.find((entry) => entry?.file === file);
    return {
      name: typeof old?.name === "string" ? old.name : basename(path, extname(path)).replace(/[-_]/g, " "),
      file,
      defaultSizeFt: Number.isFinite(old?.defaultSizeFt) && old.defaultSizeFt > 0 ? old.defaultSizeFt : 5,
    };
  });
  await writeFile(resolve(folder, "index.json"), `${JSON.stringify(index, null, 2)}\n`);
  return index;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const index = await generateModelIndex();
  console.log(`Indexed ${index.length} model(s).`);
}