import type { Item } from "@owlbear-rodeo/sdk";
import OBR, { obrReady } from "@/lib/obr";

export type Token = { id: string; name: string; x: number; z: number; height: number; color: string; image?: string };
export type GridInfo = { size: number; divisions: number };

export const MOCK_GRID: GridInfo = { size: 20, divisions: 20 };
export const MOCK_TOKENS: Token[] = [
  { id: "1", name: "Knight", x: -3, z: 2, height: 0, color: "#c0392b" },
  { id: "2", name: "Wizard", x: 1, z: -2, height: 2, color: "#2e5aa8" },
  { id: "3", name: "Rogue", x: 4, z: 3, height: 1, color: "#3a7d44" },
  { id: "4", name: "Dragon", x: -1, z: -5, height: 5, color: "#8e44ad" },
  { id: "5", name: "Cleric", x: 2, z: 5, height: 0.5, color: "#d68910" },
];

const PALETTE = ["#c0392b", "#2e5aa8", "#3a7d44", "#8e44ad", "#d68910"];
export const HEIGHT_KEY = "standee3d/height";

export type ObrScene =
  | { available: false }
  | { available: true; role: string; dpi: number; scale: string; gridType: string; items: Item[] };

/** Single read path for Owlbear scene data, shared by the 3D and Debug tabs. Read-only. Throws on failure. */
export async function readObrScene(): Promise<ObrScene> {
  if (!(await obrReady())) return { available: false };
  const [role, dpi, scale, gridType, items] = await Promise.all([
    OBR.player.getRole(),
    OBR.scene.grid.getDpi(),
    OBR.scene.grid.getScale(),
    OBR.scene.grid.getType(),
    OBR.scene.items.getItems(),
  ]);
  return { available: true, role, dpi, scale: scale.raw, gridType, items };
}

/** Tokens and grid for the 3D view; mock data only when not inside Owlbear. Errors propagate. */
export async function loadSceneData(): Promise<{ tokens: Token[]; grid: GridInfo; source: "owlbear" | "mock" }> {
  const s = await readObrScene();
  if (!s.available) return { tokens: MOCK_TOKENS, grid: MOCK_GRID, source: "mock" };
  const tokens: Token[] = s.items
    .filter((i) => i.layer === "CHARACTER" || i.layer === "MOUNT")
    .map((i, idx) => {
      const img = (i as { image?: { url?: string } }).image;
      const h = Number(i.metadata[HEIGHT_KEY] ?? 0);
      const t: Token = {
        id: i.id,
        name: i.name,
        x: i.position.x / s.dpi,
        z: i.position.y / s.dpi,
        height: Number.isFinite(h) ? h : 0,
        color: PALETTE[idx % PALETTE.length] ?? "#888",
      };
      if (img?.url) t.image = img.url;
      return t;
    });
  return { tokens, grid: { size: 40, divisions: 40 }, source: "owlbear" };
}
