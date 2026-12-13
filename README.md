# Standeerodeo

An Owlbear Rodeo extension that renders scene tokens as 3D standees over the map, with height markers, fog-path walls, orbit controls, and a top-down view.

GMs can customize wall height, thickness, profile (solid, low, or palisade), and texture using Owlbear's image picker. Global defaults are stored on the scene; individual FOG PATH walls can override them. The 3D view also supports wall cutaway and wall outlines.

Temporary area rulers can be selected independently as Cone, Line, Cube, Cylinder, Emanation, or Sphere. Drag on the map to set the size; the measurements are not permanently written to the Owlbear scene. Cube edges match the drag length, Line rulers are 5 ft wide, and Cylinders default to 10 ft high with an adjustable height.

The GM's active area ruler is shared live with players in the 3D extension and as a temporary outline on the Owlbear 2D map. Player outlines are clipped to their current vision area; the shared drawing is removed on Clear or Done and is not saved to the scene.

The 3D view also has a per-user grid-strength slider, soft token contact shadows, and a Focus view action in the selected token panel.

GMs can use **3D map objects** to scan a selected map image in overlapping high-resolution tiles, review detections, and place or edit objects manually in the 3D view. Approved objects are saved to the map item and shared with players. Inference runs in the browser and the map image is not uploaded; the detector weights are downloaded on the first scan. The detector is not trained for fantasy map symbols, so manual placement is the reliable fallback. Objects are simple low-poly stand-ins over the original map artwork, not clean image cutouts.

Player view uses the Dynamic Fog light settings on CHARACTER tokens (`rodeo.owlbear.dynamic-fog/light`): `attenuationRadius` sets sight range, visible FOG paths and closed Dynamic Fog doors block sight, and the map is masked outside the combined current vision areas. GM view remains unrestricted.

Outside Owlbear Rodeo, the app uses mock tokens for preview. Inside a room, it reads the live scene and grid through `@owlbear-rodeo/sdk`.

This project was built with [Lovable](https://lovable.dev).

**Live app**: https://standeerodeo.lovable.app

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/c8cdbd94-a0f9-4872-ad03-f332fb6fe705).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and Bun.

```sh
git clone <this-repository-url>
cd <repository-name>
bun install
bun run dev
```

## Deploy to Cloudflare

The Cloudflare Worker serves the app and adds the CORS headers Owlbear Rodeo needs for the manifest and extension icon.

1. Install dependencies with `npm ci`.
2. Copy `.env.example` to `.env.local` and set the Supabase values if model uploads should remain enabled. These are build-time, client-visible values; never put a Supabase service-role key here.
3. Run `npm run cf:login` and authenticate with the Cloudflare account that should own the Worker.
4. Test locally with `npm run cf:preview`.
5. Deploy with `npm run cf:deploy`.

After deployment, add `https://<worker-name>.<account-subdomain>.workers.dev/manifest.json` in Owlbear Rodeo. Check that the manifest response includes `Access-Control-Allow-Origin: *` before adding it. Supabase model storage remains a separate service and still needs its existing bucket and policies.
