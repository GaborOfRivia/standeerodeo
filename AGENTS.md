<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project rules
- The 3D scene route (/) uses ssr:false; three/r3f only render client-side.
- Keep the SDK's sole static import (and its onReady wait) in src/lib/obr-sdk.ts, imported statically by the scene and debug readers; never dynamic-import it, because a split SDK chunk broke EventEmitter at runtime. Retain the unavailable mock fallback and height metadata key.
- Resolve the SDK's events import to the browser events package so EventEmitter is not replaced by a Node builtin stub.
- The Debug tab (src/lib/obr-debug.ts) is read-only: only OBR get* calls, never add/update/delete.
- Keep a React error boundary around the app and scene content, with shared plain-text diagnostics for router and Owlbear failures, because router boundaries can otherwise hide render errors.
- Wall cutaway uses a merged mesh with segment-midpoint attributes and smoothed shader uniforms; only scene-item changes rebuild geometry, to keep orbiting inexpensive on phones.
- Area-of-effect targeting lives in src/lib/aoe-targets.ts (pure, feet-based, tokens as vertical cylinders); the ruler preview geometry must match its 5e shapes so rings agree with what is drawn.
- PROP model metadata is parsed in model-props.ts; model-loader.ts owns lazy file-keyed, reference-counted resources and immutable cloned normalization, so repeated anchors share resources and final removal releases them.
- The prebuild model index scanner preserves known catalogue sizes and discovers GLB/GLTF/OBJ files under public/models without Vite configuration changes.
