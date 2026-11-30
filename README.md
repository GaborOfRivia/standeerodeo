# Standeerodeo

Build a React + Vite + TypeScript app with react-three-fiber.

Scene: a flat ground plane with a visible grid, camera tilted ~45° with orbit controls, and a "Tilt / Top-down" toggle button.

Show 5 mock tokens as upright paper-standee planes that always face the camera (rotate around the Y axis only). Each token has a height value; draw a thin vertical line from it down to the ground with a small shadow dot where it stands.

Install @owlbear-rodeo/sdk. If OBR.isAvailable, read tokens from OBR.scene.items and the grid from OBR.scene.grid; otherwise use the mock data.

Add public/manifest.json for an Owlbear Rodeo extension with a popover pointing to /index.html. Make sure the app can be embedded in an iframe.

This project was built with [Lovable](https://lovable.dev).

**Live app**: https://standeerodeo.lovable.app

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/c8cdbd94-a0f9-4872-ad03-f332fb6fe705).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
