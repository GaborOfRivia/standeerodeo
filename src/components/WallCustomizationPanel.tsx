import { useEffect, useState } from "react";
import {
  chooseWallTexture,
  isWallProfile,
  saveDefaultWallAppearance,
  savePhysicalWallHeight,
  saveWallAppearanceOverride,
  type WallAppearance,
  type WallAppearanceOverrides,
  type WallProfile,
} from "@/lib/wall-customization";

type WallPathOption = {
  id: string;
  name: string;
  overrides: WallAppearanceOverrides;
};

type BusyAction = "defaults" | "override" | "default-texture" | "path-texture" | "physical-height" | null;

const PROFILE_LABELS: Record<WallProfile, string> = {
  solid: "Solid",
  low: "Low (half height)",
  palisade: "Palisade",
};

export default function WallCustomizationPanel({
  defaults,
  paths,
  onClose,
  gridStrength = 70,
  onGridStrengthChange = () => {},
  physicalWallHeightFt = 10,
}: {
  defaults: WallAppearance;
  paths: WallPathOption[];
  onClose: () => void;
  gridStrength?: number;
  onGridStrengthChange?: (strength: number) => void;
  physicalWallHeightFt?: number;
}) {
  const [defaultDraft, setDefaultDraft] = useState(defaults);
  const [physicalHeightDraft, setPhysicalHeightDraft] = useState(physicalWallHeightFt);
  const [selectedPathId, setSelectedPathId] = useState("");
  const [pathDraft, setPathDraft] = useState<WallAppearanceOverrides>({});
  const [busy, setBusy] = useState<BusyAction>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  const selectedPath = paths.find((path) => path.id === selectedPathId);

  useEffect(() => setDefaultDraft(defaults), [defaults]);
  useEffect(() => setPhysicalHeightDraft(physicalWallHeightFt), [physicalWallHeightFt]);
  useEffect(
    () => setPathDraft(selectedPath?.overrides ?? {}),
    [selectedPathId, selectedPath?.overrides],
  );

  const perform = async (
    action: Exclude<BusyAction, null>,
    task: () => Promise<string | void>,
    success: string,
  ) => {
    setBusy(action);
    setStatus("");
    setError("");
    try {
      setStatus((await task()) || success);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(null);
    }
  };

  const pickDefaultTexture = () =>
    void perform(
      "default-texture",
      async () => {
        const url = await chooseWallTexture();
        if (!url) return "No image selected.";
        setDefaultDraft((current) => ({ ...current, textureUrl: url }));
        return "Texture selected. Save the global default to apply it.";
      },
      "Default wall texture selected.",
    );

  const pickPathTexture = () =>
    void perform(
      "path-texture",
      async () => {
        const url = await chooseWallTexture();
        if (!url) return "No image selected.";
        setPathDraft((current) => ({ ...current, textureUrl: url }));
        return "Texture selected. Save the wall override to apply it.";
      },
      "Wall texture selected.",
    );

  const savePathDraft = () => {
    if (!selectedPath) return;
    if (
      pathDraft.heightFt !== undefined &&
      (!Number.isFinite(pathDraft.heightFt) || pathDraft.heightFt < 0 || pathDraft.heightFt > 30)
    ) {
      setError("Wall height must be between 0 and 30 feet.");
      return;
    }
    if (
      pathDraft.thickness !== undefined &&
      (!Number.isFinite(pathDraft.thickness) ||
        pathDraft.thickness < 0.05 ||
        pathDraft.thickness > 2)
    ) {
      setError("Wall thickness must be between 0.05 and 2 cells.");
      return;
    }
    const hasOverrides = Object.values(pathDraft).some((value) => value !== undefined);
    void perform(
      "override",
      () => saveWallAppearanceOverride(selectedPath.id, hasOverrides ? pathDraft : null),
      "Wall settings saved.",
    );
  };

  const actionClass = "h-8 rounded px-2.5 text-xs font-medium disabled:opacity-50";
  const selectClass = "h-8 w-full rounded border border-input bg-background px-2 text-xs";
  const numberClass = "h-8 w-24 rounded border border-input bg-background px-2 text-xs";

  return (
    <section
      aria-label="Wall appearance settings"
      className="absolute left-[max(0.75rem,env(safe-area-inset-left))] top-[max(7rem,calc(env(safe-area-inset-top)+6.25rem))] z-20 max-h-[min(70dvh,38rem)] w-[min(22rem,calc(100vw-1.5rem))] overflow-auto rounded-lg border border-border bg-card/95 p-3 text-card-foreground shadow-lg backdrop-blur"
    >
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-semibold">Wall appearance</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close wall appearance settings"
          className="flex h-8 w-8 items-center justify-center rounded hover:bg-accent"
        >
          ×
        </button>
      </div>

      <details className="mb-3 border-b border-border pb-3">
        <summary className="cursor-pointer list-none py-1 text-xs font-semibold text-muted-foreground [&::-webkit-details-marker]:hidden">
          Grid opacity <span className="ml-1 font-normal tabular-nums">({gridStrength}%)</span>
        </summary>
        <label className="mt-2 flex items-center gap-2 text-xs">
          <span className="shrink-0">Opacity</span>
          <input aria-label="Grid strength" type="range" min={0} max={100} step={5} value={gridStrength}
            onChange={(event) => onGridStrengthChange(Number(event.target.value))}
            className="min-w-0 flex-1 accent-primary"
          />
          <span className="w-9 text-right tabular-nums">{gridStrength}%</span>
        </label>
      </details>

      <fieldset disabled={busy !== null} className="mb-3 space-y-2 border-b border-border pb-3">
        <legend className="mb-2 text-xs font-semibold text-muted-foreground">Physical blocking height</legend>
        <label className="block text-xs">
          {physicalHeightDraft} ft
          <input
            aria-label="Physical wall height for line of effect"
            type="range"
            min="0"
            max="30"
            step="0.5"
            value={physicalHeightDraft}
            onChange={(event) => setPhysicalHeightDraft(Number(event.target.value))}
            className="w-full accent-primary"
          />
        </label>
        <p className="text-[11px] text-muted-foreground">Used for area-of-effect blocking only. Visual wall height and cutaway do not affect it.</p>
        <button
          type="button"
          disabled={busy !== null || physicalHeightDraft === physicalWallHeightFt}
          onClick={() => void perform(
            "physical-height",
            () => savePhysicalWallHeight(physicalHeightDraft),
            "Physical wall height saved.",
          )}
          className={actionClass + " bg-primary text-primary-foreground"}
        >
          {busy === "physical-height" ? "Saving…" : "Save physical height"}
        </button>
      </fieldset>

      <fieldset disabled={busy !== null} className="space-y-2 border-b border-border pb-3">
        <legend className="mb-2 text-xs font-semibold text-muted-foreground">Global default</legend>
        <label className="block text-xs">
          Shape
          <select
            aria-label="Default wall shape"
            className={selectClass}
            value={defaultDraft.profile}
            onChange={(event) => {
              const profile = event.target.value;
              if (isWallProfile(profile)) {
                setDefaultDraft((current) => ({ ...current, profile }));
              }
            }}
          >
            {Object.entries(PROFILE_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-xs">
          Height: {defaultDraft.heightFt} ft
          <input
            aria-label="Default wall height"
            type="range"
            min="0"
            max="30"
            step="0.5"
            value={defaultDraft.heightFt}
            onChange={(event) =>
              setDefaultDraft((current) => ({ ...current, heightFt: Number(event.target.value) }))
            }
            className="w-full accent-primary"
          />
        </label>
        <label className="block text-xs">
          Thickness: {defaultDraft.thickness.toFixed(2)} cells
          <input
            aria-label="Default wall thickness"
            type="range"
            min="0.05"
            max="1"
            step="0.05"
            value={defaultDraft.thickness}
            onChange={(event) =>
              setDefaultDraft((current) => ({ ...current, thickness: Number(event.target.value) }))
            }
            className="w-full accent-primary"
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={pickDefaultTexture}
            className={`${actionClass} bg-secondary text-secondary-foreground`}
          >
            Choose default texture
          </button>
          {defaultDraft.textureUrl && (
            <button
              type="button"
              onClick={() => setDefaultDraft((current) => ({ ...current, textureUrl: "" }))}
              className={`${actionClass} border border-input bg-background`}
            >
              Remove texture
            </button>
          )}
        </div>
        <p className="truncate text-[11px] text-muted-foreground">
          {defaultDraft.textureUrl || "No texture — use the default stone color"}
        </p>
        <button
          type="button"
          disabled={busy !== null || JSON.stringify(defaultDraft) === JSON.stringify(defaults)}
          onClick={() =>
            void perform(
              "defaults",
              () => saveDefaultWallAppearance(defaultDraft),
              "Global wall settings saved.",
            )
          }
          className={`${actionClass} bg-primary text-primary-foreground`}
        >
          {busy === "defaults" ? "Saving…" : "Save global default"}
        </button>
      </fieldset>

      <fieldset disabled={busy !== null} className="mt-3 space-y-2">
        <legend className="mb-2 text-xs font-semibold text-muted-foreground">
          Per-wall override
        </legend>
        <label className="block text-xs">
          Wall
          <select
            aria-label="Select wall to customize"
            className={selectClass}
            value={selectedPathId}
            onChange={(event) => setSelectedPathId(event.target.value)}
          >
            <option value="">Select a wall…</option>
            {paths.map((path) => (
              <option key={path.id} value={path.id}>
                {path.name}
              </option>
            ))}
          </select>
        </label>

        {selectedPath && (
          <>
            <label className="block text-xs">
              Shape
              <select
                aria-label="Wall shape override"
                className={selectClass}
                value={pathDraft.profile ?? ""}
                onChange={(event) => {
                  const profile = event.target.value;
                  setPathDraft((current) => {
                    const next = { ...current };
                    delete next.profile;
                    if (isWallProfile(profile)) next.profile = profile;
                    return next;
                  });
                }}
              >
                <option value="">Use global ({PROFILE_LABELS[defaults.profile]})</option>
                {Object.entries(PROFILE_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex flex-wrap items-end gap-2">
              <label className="text-xs">
                Height (ft)
                <input
                  aria-label="Wall height override"
                  className={numberClass}
                  type="number"
                  min="0"
                  max="30"
                  step="0.5"
                  placeholder={String(defaults.heightFt)}
                  value={pathDraft.heightFt ?? ""}
                  onChange={(event) => {
                    const heightFt =
                      event.target.value === "" ? undefined : Number(event.target.value);
                    setPathDraft((current) => {
                      const next = { ...current };
                      if (heightFt === undefined) delete next.heightFt;
                      else next.heightFt = heightFt;
                      return next;
                    });
                  }}
                />
              </label>
              <label className="text-xs">
                Thickness (cells)
                <input
                  aria-label="Wall thickness override"
                  className={numberClass}
                  type="number"
                  min="0.05"
                  max="2"
                  step="0.05"
                  placeholder={String(defaults.thickness)}
                  value={pathDraft.thickness ?? ""}
                  onChange={(event) => {
                    const thickness =
                      event.target.value === "" ? undefined : Number(event.target.value);
                    setPathDraft((current) => {
                      const next = { ...current };
                      if (thickness === undefined) delete next.thickness;
                      else next.thickness = thickness;
                      return next;
                    });
                  }}
                />
              </label>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={pickPathTexture}
                className={`${actionClass} bg-secondary text-secondary-foreground`}
              >
                Choose wall texture
              </button>
              <button
                type="button"
                onClick={() => setPathDraft((current) => ({ ...current, textureUrl: null }))}
                className={`${actionClass} border border-input bg-background`}
              >
                Use global texture
              </button>
            </div>
            <p className="truncate text-[11px] text-muted-foreground">
              {pathDraft.textureUrl === null
                ? "Using global texture"
                : pathDraft.textureUrl
                  ? pathDraft.textureUrl
                  : defaults.textureUrl || "Using the default wall color"}
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={savePathDraft}
                className={`${actionClass} bg-primary text-primary-foreground`}
              >
                {busy === "override" ? "Saving…" : "Save wall override"}
              </button>
              <button
                type="button"
                onClick={() =>
                  void perform(
                    "override",
                    () => saveWallAppearanceOverride(selectedPath.id, null),
                    "Wall overrides removed.",
                  )
                }
                className={`${actionClass} border border-input bg-background`}
              >
                Reset to global
              </button>
            </div>
          </>
        )}
      </fieldset>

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
