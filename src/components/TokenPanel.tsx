import { useEffect, useState } from "react";
import { PORTRAIT_STATUS_LABELS, type Token } from "@/lib/scene-data";
import {
  chooseTokenPortrait,
  removePropModel,
  removeTokenPortrait,
  setPropModel,
  setTokenHeight,
} from "@/lib/token-editing";
import { loadModelCatalog, type ModelCatalogEntry } from "@/lib/model-loader";

type BusyAction =
  "portrait" | "remove" | "height" | "model" | "model-remove" | "model-settings" | null;

export default function TokenPanel({
  token,
  role,
  onClose,
  onFocus,
}: {
  token: Token;
  role: "GM" | "PLAYER" | undefined;
  onClose: () => void;
  onFocus: () => void;
}) {
  const [height, setHeight] = useState(String(token.height));
  const [busy, setBusy] = useState<BusyAction>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [models, setModels] = useState<ModelCatalogEntry[]>([]);
  const [selectedModel, setSelectedModel] = useState("");
  const [rotationDeg, setRotationDeg] = useState(String(token.model?.rotationDeg ?? 0));
  const [sizeFt, setSizeFt] = useState(String(token.model?.sizeFt ?? 5));
  const [heightFt, setHeightFt] = useState(String(token.model?.heightFt ?? 0));
  const canEdit = role === "GM";

  useEffect(() => {
    setHeight(String(token.height));
    setSelectedModel(token.model?.file ?? "");
    setRotationDeg(String(token.model?.rotationDeg ?? 0));
    setSizeFt(String(token.model?.sizeFt ?? 5));
    setHeightFt(String(token.model?.heightFt ?? 0));
    setStatus("");
    setError("");
  }, [
    token.id,
    token.height,
    token.model?.file,
    token.model?.rotationDeg,
    token.model?.sizeFt,
    token.model?.heightFt,
  ]);

  useEffect(() => {
    let active = true;
    void loadModelCatalog()
      .then((catalog) => {
        if (active) setModels(catalog);
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : String(cause));
      });
    return () => {
      active = false;
    };
  }, []);

  const perform = async (action: Exclude<BusyAction, null>, task: () => Promise<string>) => {
    setBusy(action);
    setStatus("");
    setError("");
    try {
      setStatus(await task());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(null);
    }
  };

  const saveHeight = () => {
    if (!height.trim()) {
      setError("Enter a height in feet.");
      return;
    }
    void perform("height", async () => {
      await setTokenHeight(token.id, Number(height));
      return "Height saved.";
    });
  };

  const readModelValues = (file: string) => {
    const rotation = Number(rotationDeg);
    const size = Number(sizeFt);
    const heightOffset = Number(heightFt);
    if (
      !Number.isFinite(rotation) ||
      !Number.isFinite(size) ||
      size <= 0 ||
      !Number.isFinite(heightOffset)
    ) {
      throw new Error(
        "Enter a valid rotation, a size greater than zero, and a valid height offset.",
      );
    }
    return { file, rotationDeg: rotation, sizeFt: size, heightFt: heightOffset };
  };

  const chooseModel = () => {
    const model = models.find((entry) => entry.file === selectedModel);
    if (!model) {
      setError("Choose a model from the list.");
      return;
    }
    void perform("model", async () => {
      await setPropModel(token.id, readModelValues(model.file));
      return `${model.name} assigned.`;
    });
  };

  const saveModelSettings = () => {
    const model = token.model;
    if (!model) return;
    void perform("model-settings", async () => {
      await setPropModel(token.id, readModelValues(model.file));
      return "Model settings saved.";
    });
  };

  const button =
    "h-9 rounded-md px-3 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-50";
  return (
    <section
      aria-label={`Edit ${token.name}`}
      className="absolute inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-20 max-h-[70dvh] overflow-auto rounded-lg border border-border bg-card/95 p-4 text-card-foreground shadow-lg backdrop-blur sm:left-auto sm:w-80"
    >
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">{token.name}</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {PORTRAIT_STATUS_LABELS[token.portraitStatus]}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={onFocus}
            className={`${button} border border-input bg-background`}
          >
            Focus view
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close token panel"
            className="flex h-9 w-9 items-center justify-center rounded-md hover:bg-accent"
          >
            ×
          </button>
        </div>
      </div>

      {!canEdit && (
        <p className="mb-3 text-xs text-muted-foreground">
          Only the GM can edit tokens inside Owlbear Rodeo.
        </p>
      )}
      {canEdit && token.layer === "PROP" && (
        <section className="mt-4 border-t border-border pt-3" aria-label="3D model">
          <h3 className="mb-2 text-sm font-semibold">3D model</h3>
          <div className="flex gap-2">
            <select
              aria-label="Choose model"
              value={selectedModel}
              disabled={!canEdit || busy !== null || models.length === 0}
              onChange={(event) => {
                const file = event.target.value;
                setSelectedModel(file);
                const model = models.find((entry) => entry.file === file);
                if (model) setSizeFt(String(model.defaultSizeFt));
              }}
              className="h-9 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-xs disabled:opacity-50"
            >
              <option value="">Select a model…</option>
              {models.map((model) => (
                <option key={model.file} value={model.file}>
                  {model.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!canEdit || busy !== null || !selectedModel}
              onClick={chooseModel}
              className={`${button} bg-primary text-primary-foreground`}
            >
              {busy === "model" ? "Choosing…" : "Choose model"}
            </button>
          </div>
          {models.length === 0 && (
            <p className="mt-2 text-xs text-muted-foreground">No models found in public/models/.</p>
          )}
          {token.model && (
            <>
              <div className="mt-3 grid grid-cols-3 gap-2">
                <label className="text-xs">
                  Rotation °
                  <input
                    aria-label="Model rotation in degrees"
                    type="number"
                    min="0"
                    max="359"
                    step="1"
                    value={rotationDeg}
                    disabled={busy !== null}
                    onChange={(event) => setRotationDeg(event.target.value)}
                    className="mt-1 h-9 w-full rounded-md border border-input bg-background px-2 text-sm disabled:opacity-50"
                  />
                </label>
                <label className="text-xs">
                  Size (ft)
                  <input
                    aria-label="Model size in feet"
                    type="number"
                    min="0.1"
                    step="0.5"
                    value={sizeFt}
                    disabled={busy !== null}
                    onChange={(event) => setSizeFt(event.target.value)}
                    className="mt-1 h-9 w-full rounded-md border border-input bg-background px-2 text-sm disabled:opacity-50"
                  />
                </label>
                <label className="text-xs">
                  Height offset (ft)
                  <input
                    aria-label="Model height offset in feet"
                    type="number"
                    step="0.5"
                    value={heightFt}
                    disabled={busy !== null}
                    onChange={(event) => setHeightFt(event.target.value)}
                    className="mt-1 h-9 w-full rounded-md border border-input bg-background px-2 text-sm disabled:opacity-50"
                  />
                </label>
              </div>
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={saveModelSettings}
                  className={`${button} bg-secondary text-secondary-foreground`}
                >
                  {busy === "model-settings" ? "Saving…" : "Save model settings"}
                </button>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() =>
                    void perform("model-remove", async () => {
                      await removePropModel(token.id);
                      return "Model removed.";
                    })
                  }
                  className={`${button} border border-input bg-background`}
                >
                  {busy === "model-remove" ? "Removing…" : "Remove model"}
                </button>
              </div>
            </>
          )}
        </section>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={!canEdit || busy !== null}
          onClick={() =>
            void perform("portrait", async () =>
              (await chooseTokenPortrait(token.id)) ? "Portrait saved." : "No image selected.",
            )
          }
          className={`${button} bg-primary text-primary-foreground`}
        >
          {busy === "portrait" ? "Choosing…" : "Choose portrait"}
        </button>
        <button
          type="button"
          disabled={!canEdit || busy !== null || token.portraitStatus !== "portrait"}
          onClick={() =>
            void perform("remove", async () => {
              await removeTokenPortrait(token.id);
              return "Portrait removed.";
            })
          }
          className={`${button} border border-input bg-background`}
        >
          {busy === "remove" ? "Removing…" : "Remove portrait"}
        </button>
      </div>

      <form
        className="mt-4"
        onSubmit={(event) => {
          event.preventDefault();
          saveHeight();
        }}
      >
        <label htmlFor={`token-height-${token.id}`} className="mb-1 block text-xs font-medium">
          Height (feet)
        </label>
        <div className="flex gap-2">
          <input
            id={`token-height-${token.id}`}
            type="number"
            min="0"
            step="0.5"
            inputMode="decimal"
            value={height}
            disabled={!canEdit || busy !== null}
            onChange={(event) => setHeight(event.target.value)}
            className="h-9 min-w-0 flex-1 rounded-md border border-input bg-background px-3 text-sm disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={!canEdit || busy !== null}
            className={`${button} bg-secondary text-secondary-foreground`}
          >
            {busy === "height" ? "Saving…" : "Save"}
          </button>
        </div>
      </form>
      {status && (
        <p role="status" className="mt-3 text-xs text-muted-foreground">
          {status}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-3 text-xs text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}
