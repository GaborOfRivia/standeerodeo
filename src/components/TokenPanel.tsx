import { useEffect, useState } from "react";
import { PORTRAIT_STATUS_LABELS, type Token } from "@/lib/scene-data";
import {
  chooseTokenPortrait,
  removeTokenPortrait,
  setTokenHeight,
  setTokenStandeeScale,
} from "@/lib/token-editing";
import ModelEditor from "@/components/ModelEditor";

type BusyAction = "portrait" | "remove" | "height" | "scale" | null;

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
  const [standeeScale, setStandeeScale] = useState(String(token.standeeScale ?? 1));
  const [busy, setBusy] = useState<BusyAction>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const canEdit = role === "GM";

  useEffect(() => {
    setHeight(String(token.height));
    setStandeeScale(String(token.standeeScale ?? 1));
    setStatus("");
    setError("");
  }, [token.id, token.height, token.standeeScale]);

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

  const saveStandeeScale = () => {
    void perform("scale", async () => {
      await setTokenStandeeScale(token.id, Number(standeeScale));
      return "Standee size saved.";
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
      {token.layer === "PROP" && (
        <ModelEditor
          key={token.id}
          tokenId={token.id}
          model={token.model}
          canEdit={canEdit && busy === null}
          isGm={canEdit}
        />
      )}
      {!token.model && (
        <form
          className="mt-4 border-t border-border pt-3"
          onSubmit={(event) => {
            event.preventDefault();
            saveStandeeScale();
          }}
        >
          <label
            htmlFor={`token-scale-${token.id}`}
            className="mb-2 flex justify-between text-xs font-medium"
          >
            <span>Standee size</span>
            <span>{Math.round(Number(standeeScale) * 100)}%</span>
          </label>
          <input
            id={`token-scale-${token.id}`}
            aria-label="Standee size"
            type="range"
            min="0.5"
            max="2"
            step="0.05"
            value={standeeScale}
            disabled={!canEdit || busy !== null}
            onChange={(event) => setStandeeScale(event.target.value)}
            className="w-full accent-primary disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={!canEdit || busy !== null}
            className={`${button} mt-2 bg-secondary text-secondary-foreground`}
          >
            {busy === "scale" ? "Saving…" : "Save size"}
          </button>
        </form>
      )}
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
