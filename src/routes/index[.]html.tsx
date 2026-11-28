import { createFileRoute, redirect } from "@tanstack/react-router";

// Owlbear's manifest popover points at /index.html; send it to the app at /.
export const Route = createFileRoute("/index.html")({
  beforeLoad: () => {
    throw redirect({ to: "/" });
  },
});
