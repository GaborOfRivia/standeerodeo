import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { getMapDiagnostics, subscribeMapDiagnostics } from "@/components/map-diagnostics";
import {
  createInitialDebugSteps,
  loadDebugData,
  SceneReadyTimeoutError,
  type DebugData,
  type DebugStepStatus,
  type DebugTimelineStep,
} from "@/lib/obr-debug";
import OBR, { obrReady } from "@/lib/obr-sdk";
import { PORTRAIT_STATUS_LABELS } from "@/lib/scene-data";
import { getModelDiagnostics, subscribeModelDiagnostics } from "@/lib/model-loader";
import { ErrorDetails } from "@/components/AppErrorBoundary";
import {
  formatTextureStatus,
  getTextureStatus,
  hasTextureStatus,
  loadSceneTexture,
  subscribeTextureStatuses,
} from "@/lib/texture-loader";

function stepBadgeClass(status: DebugStepStatus): string {
  switch (status) {
    case "ok":
      return "bg-emerald-600/15 text-emerald-700 dark:text-emerald-400";
    case "fallback":
      return "bg-amber-600/15 text-amber-700 dark:text-amber-400";
    case "failed":
      return "bg-destructive/15 text-destructive";
    case "running":
      return "bg-primary/15 text-primary";
    default:
      return "bg-muted text-muted-foreground";
  }
}

function JsonBlock({ label, value }: { label: string; value: unknown }) {
  const text = value === undefined ? "—" : JSON.stringify(value, null, 2);
  return (
    <div className="mt-1">
      <div className="text-muted-foreground">{label}:</div>
      <pre className="whitespace-pre-wrap break-all select-text">{text}</pre>
    </div>
  );
}

export default function DebugPanel() {
  const [data, setData] = useState<DebugData | null>(null);
  const [steps, setSteps] = useState<DebugTimelineStep[]>(createInitialDebugSteps);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState("");
  const [, setTextureVersion] = useState(0);
  const requestIdRef = useRef(0);
  const mapDiagById = useSyncExternalStore(
    subscribeMapDiagnostics,
    getMapDiagnostics,
    getMapDiagnostics,
  );
  const modelDiagnostics = useSyncExternalStore(
    subscribeModelDiagnostics,
    getModelDiagnostics,
    getModelDiagnostics,
  );

  useEffect(() => subscribeTextureStatuses(() => setTextureVersion((v) => v + 1)), []);

  const refresh = useCallback(() => {
    const reqId = ++requestIdRef.current;
    setLoading(true);
    setError(null);
    setData(null);
    setSteps(createInitialDebugSteps());

    loadDebugData({
      onProgress: (nextSteps) => {
        if (requestIdRef.current === reqId) setSteps(nextSteps);
      },
    })
      .then((result) => {
        if (requestIdRef.current !== reqId) return;
        setData(result);
        if (result.available) setSteps(result.steps);
      })
      .catch((e: unknown) => {
        if (requestIdRef.current !== reqId) return;
        if (e instanceof SceneReadyTimeoutError) {
          setError(null);
          setSteps((current) =>
            current.map((step) =>
              step.id === "scene_ready"
                ? { ...step, status: "running", detail: "Waiting for the scene…" }
                : step,
            ),
          );
          return;
        }
        setError(e);
      })
      .finally(() => {
        if (requestIdRef.current === reqId) setLoading(false);
      });
  }, []);

  useEffect(refresh, [refresh]);

  // Keep the debug snapshot in sync when Owlbear signals a newly ready scene.
  // This effect is recreated whenever the Debug tab is reopened.
  useEffect(() => {
    let active = true;
    let stop: (() => void) | undefined;

    void (async () => {
      try {
        await obrReady();
        if (!active || typeof OBR.scene.onReadyChange !== "function") return;
        stop = OBR.scene.onReadyChange((ready) => {
          if (active && ready) refresh();
        });
      } catch {
        // The initial load reports SDK initialization errors in the timeline.
      }
    })();

    return () => {
      active = false;
      stop?.();
    };
  }, [refresh]);

  // If the Debug tab is opened directly or refreshed before StandeeScene fetched a URL, probe it once.
  useEffect(() => {
    if (!data?.available) return;
    const cancels: Array<() => void> = [];
    const urls = new Set<string>(
      [...data.maps.map((m) => m.url), ...data.tokens.map((t) => t.url)].filter(Boolean),
    );
    for (const url of urls) {
      if (!hasTextureStatus(url)) {
        cancels.push(
          loadSceneTexture(url, (res) => {
            res.texture.dispose();
          }),
        );
      }
    }
    return () => {
      for (const cancel of cancels) cancel();
    };
  }, [data]);

  const timelineSteps = useMemo<DebugTimelineStep[]>(() => {
    const base = steps.map((s) => ({ ...s }));
    if (!data?.available) return base;
    const primaryMap = data.maps[0];
    if (!primaryMap) {
      for (const id of ["image_fetched", "downscaled", "texture_created"] as const) {
        const s = base.find((item) => item.id === id);
        if (s && s.status === "pending") s.detail = "no MAP IMAGE item";
      }
      return base;
    }

    const texStatus = getTextureStatus(primaryMap.url);
    const apply = (
      id: DebugTimelineStep["id"],
      info: { state: DebugStepStatus; detail?: string },
    ) => {
      const target = base.find((s) => s.id === id);
      if (!target) return;
      target.status = info.state;
      if (info.detail !== undefined) target.detail = info.detail;
      else delete target.detail;
    };

    apply("image_fetched", texStatus.steps.imageFetched);
    apply("downscaled", texStatus.steps.downscaled);
    apply("texture_created", texStatus.steps.textureCreated);
    return base;
  }, [steps, data]);

  const copy = async () => {
    if (!data?.available) return;
    const summary = {
      role: data.role,
      grid: { dpi: data.dpi, scale: data.scale, type: data.gridType },
      totalItems: data.total,
      timeline: timelineSteps,
      groups: data.groups,
      maps: data.maps.map((m) => ({
        ...m,
        textureStatus: formatTextureStatus(getTextureStatus(m.url)),
        webgl: mapDiagById[m.id] ?? null,
      })),
      tokens: data.tokens.map((t) => ({
        ...t,
        portraitLabel: PORTRAIT_STATUS_LABELS[t.portraitStatus],
        textureStatus: formatTextureStatus(getTextureStatus(t.url)),
      })),
      walls: {
        items: data.wallItemCount,
        segments: data.wallSegmentCount,
        doorSamples: data.doorSamples,
      },
      models: modelDiagnostics,
      items: data.relevant.slice(0, 50),
    };
    try {
      await navigator.clipboard.writeText(JSON.stringify(summary, null, 2));
      setCopied("Copied");
    } catch {
      setCopied("Copy failed");
    }
    setTimeout(() => setCopied(""), 2000);
  };

  const btn = "h-9 rounded-md px-3 text-sm font-medium disabled:opacity-50";
  const waitingForScene = steps.some(
    (step) =>
      step.id === "scene_ready" &&
      step.status === "running" &&
      step.detail === "Waiting for the scene…",
  );
  return (
    <div className="h-full overflow-auto bg-background p-4 pt-16 text-sm text-foreground select-text">
      <div className="mb-4 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={refresh}
          disabled={loading}
          className={`${btn} bg-primary text-primary-foreground`}
        >
          {loading ? "Loading…" : "Refresh"}
        </button>
        <button
          type="button"
          onClick={copy}
          disabled={!data?.available}
          className={`${btn} border border-input bg-card`}
        >
          Copy JSON
        </button>
        {copied && (
          <span className="self-center text-muted-foreground" role="status">
            {copied}
          </span>
        )}
      </div>
      {waitingForScene && (
        <div
          className="mb-4 flex items-center justify-between gap-3 rounded-md border border-border bg-card px-3 py-2"
          role="status"
        >
          <span>Waiting for the scene…</span>
          <button
            type="button"
            onClick={refresh}
            className={`${btn} bg-primary text-primary-foreground`}
          >
            Retry
          </button>
        </div>
      )}
      <section className="mb-6">
        <h2 className="mb-2 font-semibold">Loading timeline</h2>
        <ol className="space-y-1 font-mono text-xs">
          {timelineSteps.map((step) => (
            <li
              key={step.id}
              className="flex flex-wrap items-baseline gap-2 rounded-md border border-border bg-card px-2 py-1"
            >
              <span
                className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${stepBadgeClass(step.status)}`}
              >
                {step.status}
              </span>
              <span className="font-semibold">{step.label}</span>
              {step.detail && (
                <span className="text-muted-foreground break-all">— {step.detail}</span>
              )}
            </li>
          ))}
        </ol>
      </section>

      <section className="mb-6">
        <h2 className="mb-2 font-semibold">3D models ({modelDiagnostics.length})</h2>
        {modelDiagnostics.length === 0 ? (
          <p className="text-muted-foreground">No models loaded.</p>
        ) : (
          <ul className="space-y-2">
            {modelDiagnostics.map((model) => {
              const tooManyTriangles = model.triangles > 30_000;
              const tooLarge = (model.fileSizeBytes ?? 0) > 5 * 1024 * 1024;
              const size =
                model.fileSizeBytes === undefined
                  ? "unknown"
                  : `${(model.fileSizeBytes / (1024 * 1024)).toFixed(2)} MB`;
              return (
                <li
                  key={model.file}
                  className="rounded-md border border-border bg-card p-2 font-mono text-xs break-all"
                >
                  <div>{model.file}</div>
                  <div>
                    status: {model.status} · triangles: {model.triangles.toLocaleString()} · file
                    size: {size}
                  </div>
                  {model.error && <div className="text-destructive">error: {model.error}</div>}
                  {(tooManyTriangles || tooLarge) && (
                    <div className="text-amber-700 dark:text-amber-400">
                      Warning:{" "}
                      {[
                        tooManyTriangles ? "more than 30,000 triangles" : "",
                        tooLarge ? "file is larger than 5 MB" : "",
                      ]
                        .filter(Boolean)
                        .join("; ")}
                      .
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {error !== null && (
        <div className="mb-6">
          <ErrorDetails error={error} />
        </div>
      )}
      {data && !data.available && (
        <p className="text-muted-foreground">
          Owlbear Rodeo is not available. Open this as an extension inside Owlbear to see scene
          data.
        </p>
      )}
      {data?.available && (
        <>
          <dl className="mb-6 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            <dt className="text-muted-foreground">Player role</dt>
            <dd>{data.role}</dd>
            <dt className="text-muted-foreground">Grid dpi</dt>
            <dd>{data.dpi}</dd>
            <dt className="text-muted-foreground">Grid scale</dt>
            <dd>{data.scale}</dd>
            <dt className="text-muted-foreground">Grid type</dt>
            <dd>{data.gridType}</dd>
            <dt className="text-muted-foreground">Scene items</dt>
            <dd>{data.total}</dd>
          </dl>

          <h2 className="mb-2 font-semibold">Items by type and layer</h2>
          <table className="mb-6 w-full text-left">
            <thead className="text-muted-foreground">
              <tr>
                <th>Type</th>
                <th>Layer</th>
                <th className="text-right">Count</th>
              </tr>
            </thead>
            <tbody>
              {data.groups.map((g) => (
                <tr key={`${g.type}|${g.layer}`}>
                  <td>{g.type}</td>
                  <td>{g.layer}</td>
                  <td className="text-right">{g.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <h2 className="mb-2 font-semibold">Map floor ({data.maps.length})</h2>
          {data.maps.length === 0 ? (
            <p className="mb-6 text-muted-foreground">No IMAGE items on MAP layer.</p>
          ) : (
            <ul className="mb-6 space-y-2">
              {data.maps.map((m) => {
                const diag = mapDiagById[m.id];
                return (
                  <li
                    key={m.id}
                    className="rounded-md border border-border bg-card p-2 font-mono text-xs break-all select-text"
                  >
                    <div>
                      name: {m.name} (id: {m.id})
                    </div>
                    <div>url: {m.url || "—"}</div>
                    <div>
                      image size: {m.imageWidth}×{m.imageHeight} px · grid dpi: {m.gridDpi} · scale:
                      ({m.scaleX}, {m.scaleY}) · rot: {m.rotation}°
                    </div>
                    <div>
                      position (cells): ({m.x.toFixed(2)}, {m.z.toFixed(2)})
                    </div>
                    <div>texture status: {formatTextureStatus(getTextureStatus(m.url))}</div>
                    {diag && (
                      <div>
                        webgl: {diag.material} · texture: {diag.textureSize} · maxTextureSize:{" "}
                        {diag.maxTextureSize ?? "—"} · loaded: {diag.loaded ? "yes" : "no"}
                        {diag.error ? ` · error: ${diag.error}` : ""}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          <h2 className="mb-2 font-semibold">Tokens ({data.tokens.length})</h2>
          {data.tokens.length === 0 ? (
            <p className="mb-6 text-muted-foreground">
              No IMAGE tokens on CHARACTER, MOUNT, or PROP layers.
            </p>
          ) : (
            <ul className="mb-6 space-y-2">
              {data.tokens.map((t) => (
                <li
                  key={t.id}
                  className="rounded-md border border-border bg-card p-2 font-mono text-xs break-all select-text"
                >
                  <div>
                    name: {t.name} (layer: {t.layer}) · portrait:{" "}
                    {PORTRAIT_STATUS_LABELS[t.portraitStatus]}
                  </div>
                  <div>image url: {t.url || "—"}</div>
                  <div>
                    position (cells): ({t.x.toFixed(2)}, {t.z.toFixed(2)}) · height: {t.height} ft
                  </div>
                  <div>texture status: {formatTextureStatus(getTextureStatus(t.url))}</div>
                </li>
              ))}
            </ul>
          )}
          <h2 className="mb-2 font-semibold">Walls &amp; fog doors</h2>
          <div className="mb-6 space-y-2">
            <div className="rounded-md border border-border bg-card p-2 font-mono text-xs select-text">
              <div>
                wall items (PATH on FOG): {data.wallItemCount} · segments: {data.wallSegmentCount}
              </div>
            </div>
            {data.doorSamples.length === 0 ? (
              <p className="text-muted-foreground">
                No items with metadata &quot;rodeo.owlbear.dynamic-fog/doors&quot;.
              </p>
            ) : (
              <ul className="space-y-2">
                {data.doorSamples.map((d) => (
                  <li
                    key={d.id}
                    className="rounded-md border border-border bg-card p-2 font-mono text-xs break-all select-text"
                  >
                    <div>
                      id: {d.id} · name: {d.name} ({d.type} / {d.layer})
                    </div>
                    <div>rodeo.owlbear.dynamic-fog/doors: {JSON.stringify(d.value)}</div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <h2 className="mb-2 font-semibold">Fog door details ({data.fogDoorSamples.length})</h2>
          <div className="mb-6 space-y-3">
            <div className="rounded-md border border-border bg-card p-2 font-mono text-xs select-text">
              <div>
                items with &quot;rodeo.owlbear.dynamic-fog/doors&quot;: {data.doorKeyItemCount}
              </div>
              <div>FOG PATH items with the key: {data.fogDoorItemCount}</div>
            </div>
            {data.fogDoorSamples.length === 0 ? (
              <p className="text-muted-foreground">
                No FOG PATH items with metadata &quot;rodeo.owlbear.dynamic-fog/doors&quot;.
              </p>
            ) : (
              <ul className="space-y-3">
                {data.fogDoorSamples.map((d) => (
                  <li
                    key={d.id}
                    className="rounded-md border border-border bg-card p-2 font-mono text-xs break-all select-text"
                  >
                    <div>
                      id: {d.id} · name: {d.name} · zIndex: {d.zIndex}
                    </div>
                    <JsonBlock label="rodeo.owlbear.dynamic-fog/doors" value={d.doors} />
                    <JsonBlock label="commands" value={d.commands} />
                    <JsonBlock label="position (px)" value={d.position} />
                  </li>
                ))}
              </ul>
            )}
            <div className="rounded-md border border-border bg-card p-2 font-mono text-xs break-all select-text">
              <JsonBlock
                label={`rodeo.owlbear.forecast-item (${data.forecastSample?.id ?? "no item"})`}
                value={data.forecastSample?.value}
              />
            </div>
          </div>

          <h2 className="mb-2 font-semibold">Walls and fog items ({data.relevant.length})</h2>
          {data.relevant.length === 0 ? (
            <p className="text-muted-foreground">None.</p>
          ) : (
            <ul className="space-y-2">
              {data.relevant.map((i) => (
                <li
                  key={i.id}
                  className="rounded-md border border-border bg-card p-2 font-mono text-xs break-all"
                >
                  <div>id: {i.id}</div>
                  <div>
                    type: {i.type} · layer: {i.layer} · zIndex: {i.zIndex}
                    {i.points !== undefined && ` · points: ${i.points}`}
                  </div>
                  <div>metadata: {i.metadataKeys.length ? i.metadataKeys.join(", ") : "—"}</div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
