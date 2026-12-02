import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { getMapDiagnostics, subscribeMapDiagnostics } from "@/components/map-diagnostics";
import { loadDebugData, type DebugData } from "@/lib/obr-debug";
import { PORTRAIT_STATUS_LABELS } from "@/lib/scene-data";
import { ErrorDetails } from "@/components/AppErrorBoundary";

export default function DebugPanel() {
  const [data, setData] = useState<DebugData | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState("");
  const mapDiag = Object.values(useSyncExternalStore(subscribeMapDiagnostics, getMapDiagnostics, getMapDiagnostics));

  const refresh = useCallback(() => {
    setLoading(true); setError(null);
    loadDebugData().then(setData).catch((e: unknown) => setError(e)).finally(() => setLoading(false));
  }, []);
  useEffect(refresh, [refresh]);

  const copy = async () => {
    if (!data?.available) return;
    const summary = { role: data.role, grid: { dpi: data.dpi, scale: data.scale, type: data.gridType }, totalItems: data.total, walls: { items: data.wallItems, segments: data.wallSegments }, groups: data.groups, tokens: data.tokens, items: data.relevant.slice(0, 50) };
    try { await navigator.clipboard.writeText(JSON.stringify(summary, null, 2)); setCopied("Copied"); }
    catch { setCopied("Copy failed"); }
    setTimeout(() => setCopied(""), 2000);
  };

  const btn = "h-9 rounded-md px-3 text-sm font-medium disabled:opacity-50";
  return (
    <div className="h-full overflow-auto bg-background p-4 pt-16 text-sm text-foreground">
      <div className="mb-4 flex flex-wrap gap-2">
        <button type="button" onClick={refresh} disabled={loading} className={`${btn} bg-primary text-primary-foreground`}>{loading ? "Loading…" : "Refresh"}</button>
        <button type="button" onClick={copy} disabled={!data?.available} className={`${btn} border border-input bg-card`}>Copy JSON</button>
        {copied && <span className="self-center text-muted-foreground" role="status">{copied}</span>}
      </div>
      {error !== null && <ErrorDetails error={error} />}
      <h2 className="mb-2 font-semibold">Map floor ({mapDiag.length})</h2>
      {mapDiag.length === 0 ? <p className="mb-6 text-muted-foreground">No map images in the 3D view.</p> : (
        <pre className="mb-6 select-text whitespace-pre-wrap break-all rounded-md border border-border bg-card p-2 font-mono text-xs">{mapDiag.map((m) => [
          `url: ${m.url}`,
          `image naturalWidth x naturalHeight: ${m.naturalSize}`,
          `texture size: ${m.textureSize}`,
          `renderer maxTextureSize: ${m.maxTextureSize ?? "—"}`,
          `texture loaded: ${m.loaded ? "yes" : "no"}`,
          `material: ${m.material}`,
          `error: ${m.error || "none"}`,
        ].join("\n")).join("\n\n")}</pre>
      )}
      {data && !data.available && <p className="text-muted-foreground">Owlbear Rodeo is not available. Open this as an extension inside Owlbear to see scene data.</p>}
      {data?.available && (
        <>
          <dl className="mb-6 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            <dt className="text-muted-foreground">Player role</dt><dd>{data.role}</dd>
            <dt className="text-muted-foreground">Grid dpi</dt><dd>{data.dpi}</dd>
            <dt className="text-muted-foreground">Grid scale</dt><dd>{data.scale}</dd>
            <dt className="text-muted-foreground">Grid type</dt><dd>{data.gridType}</dd>
            <dt className="text-muted-foreground">Scene items</dt><dd>{data.total}</dd>
            <dt className="text-muted-foreground">Fog PATH items</dt><dd>{data.wallItems}</dd>
            <dt className="text-muted-foreground">Wall segments</dt><dd>{data.wallSegments}</dd>
          </dl>
          <h2 className="mb-2 font-semibold">Items by type and layer</h2>
          <table className="mb-6 w-full text-left">
            <thead className="text-muted-foreground"><tr><th>Type</th><th>Layer</th><th className="text-right">Count</th></tr></thead>
            <tbody>{data.groups.map((g) => <tr key={`${g.type}|${g.layer}`}><td>{g.type}</td><td>{g.layer}</td><td className="text-right">{g.count}</td></tr>)}</tbody>
          </table>
          <h2 className="mb-2 font-semibold">Token portraits ({data.tokens.length})</h2>
          {data.tokens.length === 0 ? <p className="mb-6 text-muted-foreground">None.</p> : (
            <table className="mb-6 w-full text-left">
              <thead className="text-muted-foreground"><tr><th>Token</th><th>Portrait status</th></tr></thead>
              <tbody>{data.tokens.map((token) => <tr key={token.id}><td>{token.name}</td><td>{PORTRAIT_STATUS_LABELS[token.portraitStatus]}</td></tr>)}</tbody>
            </table>
          )}
          <h2 className="mb-2 font-semibold">Walls and fog items ({data.relevant.length})</h2>
          {data.relevant.length === 0 ? <p className="text-muted-foreground">None.</p> : (
            <ul className="space-y-2">
              {data.relevant.map((i) => (
                <li key={i.id} className="rounded-md border border-border bg-card p-2 font-mono text-xs break-all">
                  <div>id: {i.id}</div>
                  <div>type: {i.type} · layer: {i.layer} · zIndex: {i.zIndex}{i.points !== undefined && ` · points: ${i.points}`}</div>
                  <div>metadata: {i.metadataKeys.length ? i.metadataKeys.join(", ") : "—"}</div>
                  {i.doorsMetadata !== undefined && (
                    <div className="mt-1">
                      <div className="text-muted-foreground">rodeo.owlbear.dynamic-fog/doors</div>
                      <pre className="select-text whitespace-pre-wrap break-all">{i.doorsMetadata}</pre>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
