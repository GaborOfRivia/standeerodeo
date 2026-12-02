export type MapDiagnostic = {
  id: string;
  url: string;
  naturalSize: string;
  textureSize: string;
  maxTextureSize: number | null;
  loaded: boolean;
  material: string;
  error: string;
};

let entries: Record<string, MapDiagnostic> = {};
const listeners = new Set<() => void>();

export function setMapDiagnostic(id: string, patch: Partial<MapDiagnostic>) {
  const prev = entries[id] ?? { id, url: "", naturalSize: "—", textureSize: "—", maxTextureSize: null, loaded: false, material: "—", error: "" };
  entries = { ...entries, [id]: { ...prev, ...patch } };
  listeners.forEach((l) => l());
}

export function removeMapDiagnostic(id: string) {
  const { [id]: _removed, ...rest } = entries;
  entries = rest;
  listeners.forEach((l) => l());
}

export function getMapDiagnostics() { return entries; }
export function subscribeMapDiagnostics(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; }
