import { createFileRoute } from "@tanstack/react-router";
import StandeeScene from "@/components/StandeeScene";

export const Route = createFileRoute("/")({
  ssr: false,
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
  component: StandeeScene,
});
