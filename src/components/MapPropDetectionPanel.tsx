import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { MapFloor } from "@/lib/scene-data";
import {
  detectMapProps,
  isMapPropKind,
  MAP_PROP_KINDS,
  saveMapProps,
  type MapProp,
  type MapPropCandidate,
} from "@/lib/map-props";

const KIND_LABELS: Record<(typeof MAP_PROP_KINDS)[number], string> = {
  tree: "Tree",
  plant: "Plant",
  chair: "Chair",
  table: "Table",
  couch: "Couch",
  bed: "Bed",
  bench: "Bench",
  cabinet: "Cabinet",
  decoration: "Decoration",
};

export default function MapPropDetectionPanel({
  maps,
  onClose,
}: {
  maps: MapFloor[];
  onClose: () => void;
}) {
  const [mapId, setMapId] = useState(maps[0]?.id ?? "");
  const [candidates, setCandidates] = useState<MapPropCandidate[]>([]);
  const [busy, setBusy] = useState<"scan" | "save" | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const selectedMap = maps.find((map) => map.id === mapId);

  const scan = async () => {
    if (!selectedMap) return;
    setBusy("scan");
    setError("");
    setStatus("");
    try {
      setCandidates(await detectMapProps(selectedMap));
      setStatus("Scan complete. Review the suggestions before saving.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(null);
    }
  };

  const save = async () => {
    if (!selectedMap) return;
    setBusy("save");
    setError("");
    setStatus("");
    try {
      const approved: MapProp[] = candidates
        .filter((candidate) => candidate.selected)
        .map(
          ({ confidence: _confidence, sourceClass: _sourceClass, selected: _selected, ...prop }) =>
            prop,
        );
      await saveMapProps(selectedMap.id, approved);
      setStatus(
        `${approved.length} 3D object${approved.length === 1 ? "" : "s"} saved to the map.`,
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(null);
    }
  };

  const updateCandidate = (id: string, update: Partial<MapPropCandidate>) => {
    setCandidates((current) =>
      current.map((candidate) => (candidate.id === id ? { ...candidate, ...update } : candidate)),
    );
  };

  return (
    <section
      aria-label="Extract 3D map objects"
      className="absolute right-3 top-14 z-30 flex max-h-[calc(100dvh-5rem)] w-[min(24rem,calc(100vw-1.5rem))] flex-col gap-3 overflow-hidden rounded-lg border bg-card/95 p-3 text-card-foreground shadow-lg backdrop-blur"
    >
      <header className="flex items-center justify-between gap-2">
        <h2 className="font-semibold">Extract 3D objects</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close object extraction"
          className="rounded px-2 py-1 hover:bg-muted"
        >
          ×
        </button>
      </header>
      <label className="grid gap-1 text-xs">
        Map artwork
        <select
          value={mapId}
          onChange={(event) => {
            setMapId(event.currentTarget.value);
            setCandidates([]);
            setStatus("");
            setError("");
          }}
          disabled={maps.length === 0 || busy !== null}
          className="h-9 rounded-md border bg-background px-2 text-sm"
        >
          {maps.map((map) => (
            <option key={map.id} value={map.id}>
              {map.name || "Untitled map"}
            </option>
          ))}
        </select>
      </label>
      {selectedMap && (
        <p className="text-xs text-muted-foreground">
          Existing saved 3D objects: {selectedMap.props.length}
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        Detection runs in this browser. The first scan downloads the model; your map image is not
        uploaded. Stylized artwork may not be recognized.
      </p>
      <div className="flex gap-2">
        <Button
          type="button"
          size="sm"
          onClick={() => void scan()}
          disabled={!selectedMap || busy !== null}
        >
          {busy === "scan" ? "Scanning…" : "Scan map"}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={() => void save()}
          disabled={!selectedMap || busy !== null}
        >
          {busy === "save"
            ? "Saving…"
            : `Save selected (${candidates.filter((candidate) => candidate.selected).length})`}
        </Button>
      </div>
      {candidates.length > 0 && (
        <ul className="min-h-0 space-y-2 overflow-y-auto border-t pt-2">
          {candidates.map((candidate) => (
            <li key={candidate.id} className="rounded-md border bg-background/70 p-2">
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={candidate.selected}
                  onChange={(event) =>
                    updateCandidate(candidate.id, { selected: event.currentTarget.checked })
                  }
                  className="mt-1"
                />
                <span className="min-w-0 flex-1">
                  <span className="flex justify-between gap-2">
                    <span className="truncate capitalize">{candidate.sourceClass}</span>
                    <span className="shrink-0 text-muted-foreground">
                      {Math.round(candidate.confidence * 100)}%
                    </span>
                  </span>
                  <span className="mt-1 grid grid-cols-2 gap-2">
                    <select
                      aria-label={`3D type for ${candidate.sourceClass}`}
                      value={candidate.kind}
                      onChange={(event) => {
                        const kind = event.currentTarget.value;
                        if (isMapPropKind(kind)) updateCandidate(candidate.id, { kind });
                      }}
                      className="h-8 min-w-0 rounded-md border bg-background px-1 text-xs"
                    >
                      {MAP_PROP_KINDS.map((kind) => (
                        <option key={kind} value={kind}>
                          {KIND_LABELS[kind]}
                        </option>
                      ))}
                    </select>
                    <input
                      aria-label={`Height in feet for ${candidate.sourceClass}`}
                      type="number"
                      min="0.25"
                      max="100"
                      step="0.25"
                      value={candidate.heightFt}
                      onChange={(event) => {
                        const heightFt = Number(event.currentTarget.value);
                        if (Number.isFinite(heightFt) && heightFt > 0 && heightFt <= 100)
                          updateCandidate(candidate.id, { heightFt });
                      }}
                      className="h-8 min-w-0 rounded-md border bg-background px-2 text-xs"
                    />
                  </span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {status && (
        <p role="status" className="text-xs text-muted-foreground">
          {status}
        </p>
      )}
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}
