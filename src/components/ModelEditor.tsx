import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { loadModelIndex, type ModelConfig, type ModelIndexEntry } from "@/lib/model-props";
import { deleteRoomModel, listRoomModels, uploadRoomModel, type UploadProgress } from "@/lib/model-storage";
import { removeTokenModel, setTokenModel } from "@/lib/token-editing";

export default function ModelEditor({
  tokenId,
  model,
  canEdit,
  isGm = canEdit,
}: {
  tokenId: string;
  model: ModelConfig | undefined;
  canEdit: boolean;
  isGm?: boolean;
}) {
  const [entries, setEntries] = useState<ModelIndexEntry[]>([]);
  const [choosing, setChoosing] = useState(false);
  const [rotation, setRotation] = useState(String(model?.rotationDeg ?? 0));
  const [size, setSize] = useState(String(model?.sizeFt ?? 5));
  const [height, setHeight] = useState(String(model?.heightFt ?? 0));
  const [busy, setBusy] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<UploadProgress | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<ModelIndexEntry | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setRotation(String(model?.rotationDeg ?? 0));
    setSize(String(model?.sizeFt ?? 5));
    setHeight(String(model?.heightFt ?? 0));
  }, [tokenId, model?.rotationDeg, model?.sizeFt, model?.heightFt]);

  const refreshModels = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    try {
      const [roomRes, builtinRes] = await Promise.allSettled([listRoomModels(), loadModelIndex(signal)]);
      if (signal?.aborted) return;
      const roomEntries = roomRes.status === "fulfilled" ? roomRes.value : [];
      const builtinEntries = builtinRes.status === "fulfilled" ? builtinRes.value : [];
      setEntries([...roomEntries, ...builtinEntries]);
      if (roomRes.status === "rejected") {
        setError(roomRes.reason instanceof Error ? roomRes.reason.message : String(roomRes.reason));
      } else if (builtinRes.status === "rejected") {
        setError(builtinRes.reason instanceof Error ? builtinRes.reason.message : String(builtinRes.reason));
      }
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!choosing) return;
    const controller = new AbortController();
    void refreshModels(controller.signal);
    return () => controller.abort();
  }, [choosing, refreshModels]);

  const perform = async (task: () => Promise<void>, success: string) => {
    setBusy(true);
    setMessage("");
    setError("");
    try {
      await task();
      setMessage(success);
      setChoosing(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };

  const handleUpload = async (fileList: FileList | null) => {
    const files = fileList ? Array.from(fileList) : [];
    if (fileInputRef.current) fileInputRef.current.value = "";
    if (files.length === 0) return;

    setBusy(true);
    setMessage("");
    setError("");
    setUploadProgress({ completed: 0, total: files.length, currentFile: files[0]?.name ?? "" });
    try {
      const uploaded = await uploadRoomModel(files, setUploadProgress);
      await setTokenModel(tokenId, { url: uploaded.url, rotationDeg: 0, sizeFt: 5, heightFt: 0 });
      setMessage(`Uploaded ${uploaded.name}.`);
      if (choosing) await refreshModels();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setUploadProgress(null);
      setBusy(false);
    }
  };

  const handleDelete = async (entry: ModelIndexEntry) => {
    if (!entry.storagePaths?.length) return;
    setBusy(true);
    setMessage("");
    setError("");
    try {
      await deleteRoomModel(entry.storagePaths);
      if (model?.url === entry.url) {
        await removeTokenModel(tokenId);
      }
      setConfirmDelete(null);
      setMessage(`Deleted ${entry.name}.`);
      await refreshModels();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };

  const disabled = !canEdit || busy;
  const inputClass = "h-9 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm disabled:opacity-50";
  return (
    <div className="mt-4 border-t border-border pt-3">
      <h3 className="mb-2 text-xs font-semibold">3D model</h3>
      {model && <p className="mb-2 break-all text-xs text-muted-foreground">{model.url}</p>}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          disabled={disabled}
          aria-expanded={choosing}
          onClick={() => {
            setChoosing((value) => !value);
            setConfirmDelete(null);
            setError("");
          }}
        >
          Choose model
        </Button>
        {isGm && (
          <>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".glb,.gltf,.obj,.mtl,.png,.jpg,.jpeg"
              aria-label="Upload model files"
              className="sr-only"
              onChange={(event) => void handleUpload(event.target.files)}
            />
            <Button
              size="sm"
              variant="secondary"
              disabled={disabled}
              onClick={() => fileInputRef.current?.click()}
            >
              Upload model
            </Button>
          </>
        )}
        <Button
          size="sm"
          variant="outline"
          disabled={disabled || !model}
          onClick={() => void perform(() => removeTokenModel(tokenId), "Model removed.")}
        >
          Remove model
        </Button>
      </div>
      {uploadProgress && (
        <p role="status" className="mt-2 text-xs text-muted-foreground">
          Uploading {Math.min(uploadProgress.completed + 1, uploadProgress.total)}/{uploadProgress.total}: {uploadProgress.currentFile}…
        </p>
      )}
      {confirmDelete && (
        <div role="region" aria-label="Confirm model deletion" className="mt-2 rounded-md border border-destructive/40 bg-destructive/10 p-2 text-xs">
          <p className="mb-2 font-medium">Delete &quot;{confirmDelete.name}&quot; from room storage?</p>
          <div className="flex gap-2">
            <Button size="sm" variant="destructive" disabled={disabled} onClick={() => void handleDelete(confirmDelete)}>
              Confirm delete
            </Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => setConfirmDelete(null)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
      {choosing && (
        <div className="mt-2 max-h-44 space-y-1 overflow-auto">
          {loading ? (
            <p role="status" className="text-xs text-muted-foreground">Loading models…</p>
          ) : entries.length ? (
            entries.map((entry) => (
              <div key={entry.url} className="flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-auto min-w-0 flex-1 justify-start whitespace-normal break-words text-left"
                  disabled={disabled}
                  onClick={() =>
                    void perform(
                      () => setTokenModel(tokenId, { url: entry.url, rotationDeg: 0, sizeFt: entry.defaultSizeFt, heightFt: 0 }),
                      "Model saved.",
                    )
                  }
                >
                  <span>
                    {entry.name}
                    {entry.source === "room" ? " (Room)" : ""}
                  </span>
                </Button>
                {isGm && entry.source === "room" && entry.storagePaths?.length ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 shrink-0 px-2 text-xs text-destructive hover:text-destructive"
                    disabled={disabled}
                    onClick={() => setConfirmDelete(entry)}
                  >
                    Delete model
                  </Button>
                ) : null}
              </div>
            ))
          ) : (
            <p className="text-xs text-muted-foreground">No model files available.</p>
          )}
        </div>
      )}
      {model && (
        <form
          className="mt-3 space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!rotation.trim() || !size.trim() || !height.trim()) {
              setError("Enter rotation, size and height offset.");
              return;
            }
            void perform(
              () => setTokenModel(tokenId, { url: model.url, rotationDeg: Number(rotation), sizeFt: Number(size), heightFt: Number(height) }),
              "Model saved.",
            );
          }}
        >
          <label className="block text-xs">
            Rotation (degrees)
            <input
              aria-label="Model rotation (degrees)"
              type="number"
              min="0"
              max="359"
              step="1"
              value={rotation}
              onChange={(event) => setRotation(event.target.value)}
              disabled={disabled}
              className={inputClass}
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-xs">
              Size (feet)
              <input
                aria-label="Model size (feet)"
                type="number"
                min="0.01"
                step="any"
                inputMode="decimal"
                value={size}
                onChange={(event) => setSize(event.target.value)}
                disabled={disabled}
                className={inputClass}
              />
            </label>
            <label className="block text-xs">
              Height offset (feet)
              <input
                aria-label="Model height offset (feet)"
                type="number"
                step="any"
                inputMode="decimal"
                value={height}
                onChange={(event) => setHeight(event.target.value)}
                disabled={disabled}
                className={inputClass}
              />
            </label>
          </div>
          <Button size="sm" variant="secondary" type="submit" disabled={disabled}>
            {busy ? "Saving…" : "Save model"}
          </Button>
        </form>
      )}
      {message && <p role="status" className="mt-2 text-xs text-muted-foreground">{message}</p>}
      {error && <p role="alert" className="mt-2 text-xs text-destructive">{error}</p>}
    </div>
  );
}
