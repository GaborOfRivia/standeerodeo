// Read-only Owlbear inspection: only get* calls, never add/update/delete.
import OBR, { obrReady } from "./obr-sdk";
import { getTokenArt, getTokenLabel, isTokenItem, type PortraitStatus } from "./scene-data";
import { buildFogPathSegments } from "./wall-geometry";

export type DebugItem = { id: string; type: string; layer: string; zIndex: number; points?: number; metadataKeys: string[]; doorsMetadata?: string };
export type DebugGroup = { type: string; layer: string; count: number };
export type DebugToken = { id: string; name: string; portraitStatus: PortraitStatus };
export type DebugData =
  | { available: false }
  | { available: true; role: string; dpi: number; scale: string; gridType: string; total: number; groups: DebugGroup[]; relevant: DebugItem[]; tokens: DebugToken[]; wallItems: number; wallSegments: number };

export async function loadDebugData(): Promise<DebugData> {
  try {
  if (!OBR.isAvailable) return { available: false };
  await obrReady();
  const [role, dpi, scale, gridType, items] = await Promise.all([
    OBR.player.getRole(),
    OBR.scene.grid.getDpi(),
    OBR.scene.grid.getScale(),
    OBR.scene.grid.getType(),
    OBR.scene.items.getItems(),
  ]);
  const map = new Map<string, DebugGroup>();
  const relevant: DebugItem[] = [];
  let doorsShown = 0;
  for (const i of items) {
    const k = `${i.type}|${i.layer}`;
    const g = map.get(k) ?? { type: i.type, layer: i.layer, count: 0 };
    g.count++;
    map.set(k, g);
    if (i.type === "WALL" || i.layer === "FOG") {
      const pts = (i as { points?: unknown }).points;
      const d: DebugItem = { id: i.id, type: i.type, layer: i.layer, zIndex: i.zIndex, metadataKeys: Object.keys(i.metadata ?? {}) };
      if (Array.isArray(pts)) d.points = pts.length;
      const doors = i.metadata?.["rodeo.owlbear.dynamic-fog/doors"];
      if (doors !== undefined && doorsShown < 3) {
        const serializedDoors = JSON.stringify(doors, null, 2);
        if (serializedDoors !== undefined) {
          d.doorsMetadata = serializedDoors;
          doorsShown++;
        }
      }
      relevant.push(d);
    }
  }
  const groups = [...map.values()].sort((a, b) => b.count - a.count);
  const tokens = items.filter(isTokenItem).map((item) => ({
    id: item.id,
    name: getTokenLabel(item),
    portraitStatus: getTokenArt(item).portraitStatus,
  }));
  const fogPaths = items.filter((item) => item.type === "PATH" && item.layer === "FOG");
  return { available: true, role, dpi, scale: scale.raw, gridType, total: items.length, groups, relevant, tokens, wallItems: fogPaths.length, wallSegments: buildFogPathSegments(fogPaths, dpi).length };
  } catch (error) {
    throw new Error(`Owlbear initialization failed: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
}
