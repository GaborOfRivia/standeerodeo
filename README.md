# Standeerodeo

An Owlbear Rodeo extension that renders scene tokens as 3D standees over the map, with height markers, fog-path walls, orbit controls, and a top-down view.

GMs can customize wall height, thickness, profile (solid, low, or palisade), and texture using Owlbear's image picker. Global defaults are stored on the scene; individual FOG PATH walls can override them. The 3D view also supports wall cutaway and wall outlines.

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
