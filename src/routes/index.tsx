import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import StandeeScene from "@/components/StandeeScene";
import DebugPanel from "@/components/DebugPanel";
import { AppErrorBoundary, ErrorDetails } from "@/components/AppErrorBoundary";
import { loadPlayerRole } from "@/lib/scene-data";
import OBR from "@/lib/obr-sdk";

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
  const [role, setRole] = useState<"GM" | "PLAYER">();
  const [roleError, setRoleError] = useState<unknown>(null);
  const tabCls = "rounded-full px-3 py-1 text-xs font-medium";
  const canOpenDebug = !OBR.isAvailable || role === "GM";

  useEffect(() => {
    let active = true;
    loadPlayerRole().then((nextRole) => {
      if (active && nextRole) setRole(nextRole);
    }).catch((error: unknown) => {
      if (active) setRoleError(error);
    });
    return () => { active = false; };
  }, []);

  const showDebug = tab === "debug" && canOpenDebug;

  return (
    <AppErrorBoundary><div className="relative h-dvh w-full">
      {!showDebug && <div className="h-full"><StandeeScene /></div>}
      {showDebug && <div className="absolute inset-0"><DebugPanel /></div>}
      {roleError !== null && <div className="absolute inset-x-0 top-16 z-20"><ErrorDetails error={roleError} /></div>}
      <nav role="tablist" className="absolute left-1/2 top-[max(0.75rem,env(safe-area-inset-top))] flex -translate-x-1/2 gap-1 rounded-full bg-card/90 p-1 shadow-md">
        <Link to="/" search={{}} role="tab" aria-selected={!showDebug} className={`${tabCls} ${!showDebug ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}>3D</Link>
        {canOpenDebug && <Link to="/" search={{ tab: "debug" }} role="tab" aria-selected={showDebug} className={`${tabCls} ${showDebug ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}>Debug</Link>}
      </nav>
    </div></AppErrorBoundary>
  );
}
