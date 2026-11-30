import { Component, useState, type ErrorInfo, type ReactNode } from "react";
import { Button } from "@/components/ui/button";

export function ErrorDetails({ error, componentStack = "" }: { error: unknown; componentStack?: string }) {
  const [copyStatus, setCopyStatus] = useState("");
  const message = error instanceof Error
    ? `${error.stack ?? `${error.name}: ${error.message}`}${error.cause instanceof Error ? `\n\nCaused by:\n${error.cause.stack ?? error.cause.message}` : ""}`
    : String(error);
  const details = `${message}\n\nComponent stack:\n${componentStack || "Not available"}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(details);
      setCopyStatus("Copied");
    } catch {
      setCopyStatus("Copy failed; select the text to copy manually.");
    }
  };
  return (
    <div role="alert" className="max-h-dvh overflow-auto bg-background p-4 text-foreground">
      <pre className="whitespace-pre-wrap break-words font-mono text-xs">{details}</pre>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button type="button" onClick={copy}>Copy</Button>
        {copyStatus && <span role="status" className="text-sm">{copyStatus}</span>}
      </div>
    </div>
  );
}

export class AppErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null; componentStack: string }> {
  override state = { error: null as Error | null, componentStack: "" };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  override componentDidCatch(_error: Error, info: ErrorInfo) {
    this.setState({ componentStack: info.componentStack ?? "" });
  }

  override render() {
    if (this.state.error) return <ErrorDetails error={this.state.error} componentStack={this.state.componentStack} />;
    return this.props.children;
  }
}