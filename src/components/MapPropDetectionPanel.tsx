import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { MapFloor } from "@/lib/scene-data";
import {
  appendMapProps,
  detectMapProps,
  getDefaultMapPropHeight,
  isMapPropKind,
  MAP_PROP_KINDS,
  removeMapProp,
  updateMapProp,
  type MapProp,
  type MapPropKind,
  type MapPropPlacementConfig,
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
  placement,
  placementMessage,
  placementError,
  onPlacementChange,
}: {
  maps: MapFloor[];
  onClose: () => void;
  placement: MapPropPlacementConfig | null;
  placementMessage: string;
  placementError: string;
  onPlacementChange: (config: MapPropPlacementConfig | null) => void;
}) {
  const [mapId, setMapId] = useState(maps[0]?.id ?? "");
  const [candidates, setCandidates] = useState<MapPropCandidate[]>([]);
  const [busy, setBusy] = useState<"scan" | "save" | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [manualKind, setManualKind] = useState<MapPropKind>("tree");
  const [manualHeightFt, setManualHeightFt] = useState(20);
  const [manualWidthCells, setManualWidthCells] = useState(1);
  const [manualDepthCells, setManualDepthCells] = useState(1);
  const [heightDrafts, setHeightDrafts] = useState<Record<string, string>>({});
  const selectedMap = maps.find((map) => map.id === mapId);

  const scan = async () => {
    if (!selectedMap) return;
    setBusy("scan");
    setError("");
    setCandidates([]);
    setStatus("Preparing local detector; the first scan downloads its model weights.");
    try {
      const results = await detectMapProps(selectedMap, (completed, total) => {
        setStatus(`Scanning high-resolution tiles: ${completed}/${total}`);
      });
      setCandidates(results);
      setStatus(
        results.length > 0
          ? `${results.length} possible object${results.length === 1 ? "" : "s"} found. Select only correct detections.`
          : "No supported objects were detected. Use manual placement below.",
      );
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
      await appendMapProps(selectedMap.id, approved);
      setCandidates([]);
      setStatus(
        `${approved.length} 3D object${approved.length === 1 ? "" : "s"} added to the map.`,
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

  const changeManualConfig = (changes: Partial<Omit<MapPropPlacementConfig, "mapId">>) => {
    if (placement?.mapId === mapId) onPlacementChange({ ...placement, ...changes });
  };

  const togglePlacement = () => {
    if (!selectedMap) return;
    if (placement?.mapId === selectedMap.id) {
      onPlacementChange(null);
      return;
    }
    onPlacementChange({
      mapId: selectedMap.id,
      kind: manualKind,
      widthCells: manualWidthCells,
      depthCells: manualDepthCells,
      heightFt: manualHeightFt,
    });
  };

  const persistSavedProp = async (
    propId: string,
    changes: Partial<Pick<MapProp, "kind" | "heightFt">>,
  ) => {
    if (!selectedMap) return;
    setBusy("save");
    setError("");
    setStatus("");
    try {
      await updateMapProp(selectedMap.id, propId, changes);
      setStatus("3D object updated.");
      setHeightDrafts((current) => {
        const next = { ...current };
        delete next[propId];
        return next;
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(null);
    }
  };

  const deleteSavedProp = async (propId: string) => {
    if (!selectedMap) return;
    setBusy("save");
    setError("");
    setStatus("");
    try {
      await removeMapProp(selectedMap.id, propId);
      setStatus("3D object removed.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(null);
    }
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
            setHeightDrafts({});
            setStatus("");
            setError("");
            onPlacementChange(null);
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
      {selectedMap && selectedMap.props.length > 0 && (
        <div className="max-h-36 space-y-2 overflow-y-auto border-y py-2">
          <h3 className="text-xs font-semibold">Saved objects · edit or remove</h3>
          {selectedMap.props.map((prop) => (
            <div
              key={prop.id}
              className="grid grid-cols-[minmax(0,1fr)_5rem_auto] items-center gap-1"
            >
              <select
                aria-label={`Saved object type for ${prop.label}`}
                value={prop.kind}
                disabled={busy !== null}
                onChange={(event) => {
                  const kind = event.currentTarget.value;
                  if (isMapPropKind(kind)) void persistSavedProp(prop.id, { kind });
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
                aria-label={`Saved object height for ${prop.label}`}
                type="number"
                min="0.25"
                max="100"
                step="0.25"
                value={heightDrafts[prop.id] ?? String(prop.heightFt)}
                disabled={busy !== null}
                onChange={(event) =>
                  setHeightDrafts((current) => ({
                    ...current,
                    [prop.id]: event.currentTarget.value,
                  }))
                }
                onBlur={() => {
                  const heightFt = Number(heightDrafts[prop.id] ?? prop.heightFt);
                  if (Number.isFinite(heightFt) && heightFt > 0 && heightFt <= 100)
                    void persistSavedProp(prop.id, { heightFt });
                  else setError("Height must be between 0.25 and 100 feet.");
                }}
                className="h-8 min-w-0 rounded-md border bg-background px-1 text-xs"
              />
              <button
                type="button"
                aria-label={`Remove ${prop.label}`}
                disabled={busy !== null}
                onClick={() => void deleteSavedProp(prop.id)}
                className="rounded px-2 py-1 text-xs text-destructive hover:bg-muted"
              >
                Remove
              </button>
            </div>
          ))}
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        Detection runs locally on overlapping high-resolution tiles. The model weights download
        once; the map image is never uploaded. Fantasy map symbols may still be missed or
        mislabeled.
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
      {selectedMap && (
        <div className="space-y-2 rounded-md border bg-background/70 p-2">
          <h3 className="text-xs font-semibold">Place an object manually</h3>
          <div className="grid grid-cols-2 gap-2">
            <label className="grid gap-1 text-xs">
              Type
              <select
                value={manualKind}
                disabled={busy !== null}
                onChange={(event) => {
                  const kind = event.currentTarget.value;
                  if (!isMapPropKind(kind)) return;
                  const heightFt = getDefaultMapPropHeight(kind);
                  setManualKind(kind);
                  setManualHeightFt(heightFt);
                  changeManualConfig({ kind, heightFt });
                }}
                className="h-8 rounded-md border bg-background px-1 text-xs"
              >
                {MAP_PROP_KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {KIND_LABELS[kind]}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1 text-xs">
              Height (ft)
              <input
                type="number"
                min="0.25"
                max="100"
                step="0.25"
                value={manualHeightFt}
                onChange={(event) => {
                  const heightFt = Number(event.currentTarget.value);
                  if (Number.isFinite(heightFt) && heightFt > 0 && heightFt <= 100) {
                    setManualHeightFt(heightFt);
                    changeManualConfig({ heightFt });
                  }
                }}
                className="h-8 rounded-md border bg-background px-2 text-xs"
              />
            </label>
            <label className="grid gap-1 text-xs">
              Width (squares)
              <input
                type="number"
                min="0.25"
                max="20"
                step="0.25"
                value={manualWidthCells}
                onChange={(event) => {
                  const widthCells = Number(event.currentTarget.value);
                  if (Number.isFinite(widthCells) && widthCells >= 0.25 && widthCells <= 20) {
                    setManualWidthCells(widthCells);
                    changeManualConfig({ widthCells });
                  }
                }}
                className="h-8 rounded-md border bg-background px-2 text-xs"
              />
            </label>
            <label className="grid gap-1 text-xs">
              Depth (squares)
              <input
                type="number"
                min="0.25"
                max="20"
                step="0.25"
                value={manualDepthCells}
                onChange={(event) => {
                  const depthCells = Number(event.currentTarget.value);
                  if (Number.isFinite(depthCells) && depthCells >= 0.25 && depthCells <= 20) {
                    setManualDepthCells(depthCells);
                    changeManualConfig({ depthCells });
                  }
                }}
                className="h-8 rounded-md border bg-background px-2 text-xs"
              />
            </label>
          </div>
          <Button
            type="button"
            size="sm"
            variant={placement?.mapId === selectedMap.id ? "default" : "secondary"}
            aria-pressed={placement?.mapId === selectedMap.id}
            onClick={togglePlacement}
            disabled={busy !== null}
          >
            {placement?.mapId === selectedMap.id ? "Stop placing" : "Click map to place"}
          </Button>
          {placement?.mapId === selectedMap.id && (
            <p className="text-xs text-primary">
              Click the map to place the object. Each click saves it immediately.
            </p>
          )}
          {placementMessage && (
            <p role="status" className="text-xs text-muted-foreground">
              {placementMessage}
            </p>
          )}
          {placementError && (
            <p role="alert" className="text-xs text-destructive">
              {placementError}
            </p>
          )}
        </div>
      )}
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
