import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { loadModelIndex, type ModelConfig, type ModelIndexEntry } from "@/lib/model-props";
import { removeTokenModel, setTokenModel } from "@/lib/token-editing";

export default function ModelEditor({ tokenId, model, canEdit }: { tokenId: string; model: ModelConfig | undefined; canEdit: boolean }) {
  const [entries, setEntries] = useState<ModelIndexEntry[]>([]);
  const [choosing, setChoosing] = useState(false);
  const [rotation, setRotation] = useState(String(model?.rotationDeg ?? 0));
  const [size, setSize] = useState(String(model?.sizeFt ?? 5));
  const [height, setHeight] = useState(String(model?.heightFt ?? 0));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    setRotation(String(model?.rotationDeg ?? 0));
    setSize(String(model?.sizeFt ?? 5));
    setHeight(String(model?.heightFt ?? 0));
  }, [tokenId, model?.rotationDeg, model?.sizeFt, model?.heightFt]);
  useEffect(() => {
    if (!choosing) return;
    const controller = new AbortController();
    setLoading(true);
    void loadModelIndex(controller.signal).then(setEntries).catch((cause: unknown) => {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : String(cause));
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [choosing]);
  const perform = async (task: () => Promise<void>, success: string) => {
    setBusy(true); setMessage(""); setError("");
    try { await task(); setMessage(success); setChoosing(false); }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setBusy(false); }
  };
  const disabled = !canEdit || busy;
  const inputClass = "h-9 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm disabled:opacity-50";
  return <div className="mt-4 border-t border-border pt-3">
    <h3 className="mb-2 text-xs font-semibold">3D model</h3>
    {model && <p className="mb-2 break-all text-xs text-muted-foreground">{model.file}</p>}
    <div className="flex flex-wrap gap-2">
      <Button size="sm" disabled={disabled} aria-expanded={choosing} onClick={() => { setChoosing((value) => !value); setError(""); }}>Choose model</Button>
      <Button size="sm" variant="outline" disabled={disabled || !model} onClick={() => void perform(() => removeTokenModel(tokenId), "Model removed.")}>Remove model</Button>
    </div>
    {choosing && <div className="mt-2 max-h-36 overflow-auto">
      {loading ? <p role="status" className="text-xs text-muted-foreground">Loading models…</p> : entries.length ? entries.map((entry) => <Button key={entry.file} variant="ghost" size="sm" className="h-auto w-full justify-start whitespace-normal break-words text-left" disabled={disabled} onClick={() => void perform(() => setTokenModel(tokenId, { file: entry.file, rotationDeg: 0, sizeFt: entry.defaultSizeFt, heightFt: 0 }), "Model saved.")}>{entry.name}</Button>) : <p className="text-xs text-muted-foreground">No model files available.</p>}
    </div>}
    {model && <form className="mt-3 space-y-2" onSubmit={(event) => {
      event.preventDefault();
      if (!rotation.trim() || !size.trim() || !height.trim()) { setError("Enter rotation, size and height offset."); return; }
      void perform(() => setTokenModel(tokenId, { file: model.file, rotationDeg: Number(rotation), sizeFt: Number(size), heightFt: Number(height) }), "Model saved.");
    }}>
      <label className="block text-xs">Rotation (degrees)<input aria-label="Model rotation (degrees)" type="number" min="0" max="359" step="1" value={rotation} onChange={(event) => setRotation(event.target.value)} disabled={disabled} className={inputClass} /></label>
      <div className="grid grid-cols-2 gap-2">
        <label className="block text-xs">Size (feet)<input aria-label="Model size (feet)" type="number" min="0.01" step="any" inputMode="decimal" value={size} onChange={(event) => setSize(event.target.value)} disabled={disabled} className={inputClass} /></label>
        <label className="block text-xs">Height offset (feet)<input aria-label="Model height offset (feet)" type="number" step="any" inputMode="decimal" value={height} onChange={(event) => setHeight(event.target.value)} disabled={disabled} className={inputClass} /></label>
      </div>
      <Button size="sm" variant="secondary" type="submit" disabled={disabled}>{busy ? "Saving…" : "Save model"}</Button>
    </form>}
    {message && <p role="status" className="mt-2 text-xs text-muted-foreground">{message}</p>}
    {error && <p role="alert" className="mt-2 text-xs text-destructive">{error}</p>}
  </div>;
}