import { createFileRoute, Link } from "@tanstack/react-router";
import StandeeScene from "@/components/StandeeScene";
import DebugPanel from "@/components/DebugPanel";
import { AppErrorBoundary } from "@/components/AppErrorBoundary";

export const Route = createFileRoute("/")({
  ssr: false,
  validateSearch: (s: Record<string, unknown>): { tab?: "debug" } => (s["tab"] === "debug" ? { tab: "debug" } : {}),
  head: () => ({
    meta: [
      { title: "3D Standees — Owlbear Rodeo extension" },
      { name: "description", content: "Tokens as 3D paper standees with height lines over a grid." },
      { property: "og:title", content: "3D Standees" },
      { property: "og:description", content: "Tokens as 3D paper standees with height lines over a grid." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Index,
});

function Index() {
  const { tab } = Route.useSearch();
  const tabCls = "rounded-full px-3 py-1 text-xs font-medium";
  return (
    <AppErrorBoundary><div className="relative h-dvh w-full">
      <div className={tab === "debug" ? "hidden" : "h-full"}><StandeeScene /></div>
      {tab === "debug" && <div className="absolute inset-0"><DebugPanel /></div>}
      <nav role="tablist" className="absolute left-1/2 top-[max(0.75rem,env(safe-area-inset-top))] flex -translate-x-1/2 gap-1 rounded-full bg-card/90 p-1 shadow-md">
        <Link to="/" search={{}} role="tab" aria-selected={tab !== "debug"} className={`${tabCls} ${tab !== "debug" ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}>3D</Link>
        <Link to="/" search={{ tab: "debug" }} role="tab" aria-selected={tab === "debug"} className={`${tabCls} ${tab === "debug" ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}>Debug</Link>
      </nav>
    </div></AppErrorBoundary>
  );
}
