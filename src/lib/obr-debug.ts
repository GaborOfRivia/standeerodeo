// Read-only Owlbear inspection: only get* calls (via readObrScene), never add/update/delete.
import { readObrScene } from "@/lib/scene-data";

export type DebugItem = { id: string; type: string; layer: string; zIndex: number; points?: number; metadataKeys: string[] };
export type DebugGroup = { type: string; layer: string; count: number };
export type DebugData =
  | { available: false }
  | { available: true; role: string; dpi: number; scale: string; gridType: string; total: number; groups: DebugGroup[]; relevant: DebugItem[] };

export async function loadDebugData(): Promise<DebugData> {
  const s = await readObrScene();
  if (!s.available) return { available: false };
  const map = new Map<string, DebugGroup>();
  const relevant: DebugItem[] = [];
  for (const i of s.items) {
    const k = `${i.type}|${i.layer}`;
    const g = map.get(k) ?? { type: i.type, layer: i.layer, count: 0 };
    g.count++;
    map.set(k, g);
    if (i.type === "WALL" || i.layer === "FOG") {
      const pts = (i as { points?: unknown }).points;
      const d: DebugItem = { id: i.id, type: i.type, layer: i.layer, zIndex: i.zIndex, metadataKeys: Object.keys(i.metadata ?? {}) };
      if (Array.isArray(pts)) d.points = pts.length;
      relevant.push(d);
    }
  }
  const groups = [...map.values()].sort((a, b) => b.count - a.count);
  return { available: true, role: s.role, dpi: s.dpi, scale: s.scale, gridType: s.gridType, total: s.items.length, groups, relevant };
}
