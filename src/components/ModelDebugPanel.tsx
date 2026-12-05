import { useSyncExternalStore } from "react";
import { getModelDiagnostics, subscribeModelDiagnostics } from "@/lib/model-loader";
import type { ModelConfig } from "@/lib/model-props";

export default function ModelDebugPanel({ anchors }: { anchors: { id: string; name: string; model?: ModelConfig }[] }) {
  const diagnostics = useSyncExternalStore(subscribeModelDiagnostics, getModelDiagnostics, getModelDiagnostics);
  const files = new Set([...Object.keys(diagnostics), ...anchors.flatMap((anchor) => anchor.model ? [anchor.model.file] : [])]);
  return <section className="mb-6 select-text">
    <h2 className="mb-2 font-semibold">3D models ({files.size})</h2>
    {files.size === 0 ? <p className="text-muted-foreground">No models assigned or loaded.</p> : <ul className="space-y-2">
      {[...files].map((file) => {
        const diagnostic = diagnostics[file];
        const names = anchors.filter((anchor) => anchor.model?.file === file).map((anchor) => anchor.name);
        return <li key={file} className="rounded-md border border-border bg-card p-2 font-mono text-xs break-all">
          <div>file: {file}</div>
          <div>anchors: {names.join(", ") || "—"}</div>
          <div>status: {diagnostic?.status ?? "not loaded"} · instances: {diagnostic?.instances ?? 0}</div>
          <div>triangles: {diagnostic?.triangles ?? "—"} · file size: {diagnostic ? `${diagnostic.fileSize} bytes (${(diagnostic.fileSize / 1024 / 1024).toFixed(2)} MB)` : "—"}</div>
          {diagnostic?.error && <div className="text-destructive">error: {diagnostic.error}</div>}
          {diagnostic?.warnings.map((warning) => <div key={warning} className="text-destructive">warning: {warning}</div>)}
        </li>;
      })}
    </ul>}
  </section>;
}