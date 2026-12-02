import * as THREE from "three";

export const MAX_TEXTURE_SIDE = 2048;

export type TextureStepState = "pending" | "running" | "ok" | "fallback" | "failed";

export type TextureStepInfo = {
  state: TextureStepState;
  detail?: string;
};

export type TextureSteps = {
  imageFetched: TextureStepInfo;
  downscaled: TextureStepInfo;
  textureCreated: TextureStepInfo;
};

export type TextureStatus =
  | { state: "loading"; steps: TextureSteps }
  | { state: "ok"; width: number; height: number; downscaled?: boolean; steps: TextureSteps }
  | { state: "failed"; reason: string; steps: TextureSteps };

export type LoadedTextureResult = {
  texture: THREE.Texture;
  width: number;
  height: number;
  downscaled: boolean;
};

const statusMap = new Map<string, TextureStatus>();
const listeners = new Set<() => void>();

function notifyListeners() {
  for (const listener of listeners) listener();
}

function setStatus(url: string, status: TextureStatus) {
  statusMap.set(url, status);
  notifyListeners();
}

function defaultSteps(): TextureSteps {
  return {
    imageFetched: { state: "pending" },
    downscaled: { state: "pending" },
    textureCreated: { state: "pending" },
  };
}

/** Returns the latest known texture load status for a URL. */
export function getTextureStatus(url: string | undefined): TextureStatus {
  if (!url) {
    return {
      state: "failed",
      reason: "Missing image URL",
      steps: {
        imageFetched: { state: "failed", detail: "Missing image URL" },
        downscaled: { state: "pending" },
        textureCreated: { state: "pending" },
      },
    };
  }
  return statusMap.get(url) ?? { state: "loading", steps: defaultSteps() };
}

/** Returns true if a load has already been started or completed for this URL. */
export function hasTextureStatus(url: string): boolean {
  return statusMap.has(url);
}

/** Subscribes to texture status changes; returns an unsubscribe callback. */
export function subscribeTextureStatuses(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Formats a TextureStatus for display in diagnostics. */
export function formatTextureStatus(status: TextureStatus): string {
  if (status.state === "ok") {
    if (status.downscaled) return `ok (downscaled to ${status.width}×${status.height})`;
    if (status.steps.downscaled.state === "fallback") {
      return `ok (using original ${status.width}×${status.height}; downscale skipped: ${status.steps.downscaled.detail ?? "error"})`;
    }
    return "ok";
  }
  if (status.state === "failed") return `failed (${status.reason})`;
  return "loading";
}

function getImageDimensions(image: unknown): { width: number; height: number } {
  if (!image || typeof image !== "object") return { width: 0, height: 0 };
  const img = image as { naturalWidth?: number; naturalHeight?: number; width?: number; height?: number };
  const width = img.naturalWidth || img.width || 0;
  const height = img.naturalHeight || img.height || 0;
  return { width, height };
}

function tryDownscaleTexture(
  loaded: THREE.Texture,
  width: number,
  height: number,
): { texture: THREE.Texture; width: number; height: number; downscaled: boolean; step: TextureStepInfo } {
  const longest = Math.max(width, height);
  if (longest <= MAX_TEXTURE_SIDE) {
    return {
      texture: loaded,
      width,
      height,
      downscaled: false,
      step: { state: "ok", detail: `not needed (${width}×${height} ≤ ${MAX_TEXTURE_SIDE})` },
    };
  }

  try {
    const scale = MAX_TEXTURE_SIDE / longest;
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("2D canvas context unavailable");
    ctx.drawImage(loaded.image as CanvasImageSource, 0, 0, targetW, targetH);
    // Probe 1 pixel so a tainted cross-origin canvas is caught here and falls back cleanly.
    ctx.getImageData(0, 0, 1, 1);

    const downscaled = new THREE.CanvasTexture(canvas);
    loaded.dispose();
    return {
      texture: downscaled,
      width: targetW,
      height: targetH,
      downscaled: true,
      step: { state: "ok", detail: `${width}×${height} → ${targetW}×${targetH}` },
    };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    return {
      texture: loaded,
      width,
      height,
      downscaled: false,
      step: { state: "fallback", detail: `using original (${reason})` },
    };
  }
}

async function diagnoseLoadFailure(url: string, err: unknown): Promise<string> {
  if (err instanceof Error && err.message) return err.message;
  try {
    const res = await fetch(url, { method: "HEAD", mode: "cors" });
    if (!res.ok) return `HTTP ${res.status}${res.statusText ? ` ${res.statusText}` : ""}`;
    return `Image decode or CORS error (HTTP ${res.status})`;
  } catch (fetchErr) {
    const detail = fetchErr instanceof Error ? fetchErr.message : String(fetchErr);
    return `CORS or network error: ${detail}`;
  }
}

/**
 * Loads an image URL via THREE.TextureLoader (crossOrigin="anonymous", SRGBColorSpace),
 * downscaling images larger than 2048 px on their longest side via a canvas (falling back
 * to the original image if canvas downscale fails), and records step-by-step status.
 * Never throws; returns a cancel function.
 */
export function loadSceneTexture(
  url: string,
  onSuccess: (result: LoadedTextureResult) => void,
  onFailure?: (reason: string) => void,
): () => void {
  if (!url) {
    const status = getTextureStatus(url);
    setStatus(url, status);
    onFailure?.("Missing image URL");
    return () => {};
  }

  let cancelled = false;
  const steps: TextureSteps = {
    imageFetched: { state: "running" },
    downscaled: { state: "pending" },
    textureCreated: { state: "pending" },
  };
  setStatus(url, { state: "loading", steps: { ...steps } });

  try {
    const loader = new THREE.TextureLoader();
    loader.setCrossOrigin("anonymous");
    loader.load(
      url,
      (loaded) => {
        if (cancelled) {
          loaded.dispose();
          return;
        }
        try {
          const { width, height } = getImageDimensions(loaded.image);
          if (width <= 0 || height <= 0) {
            loaded.dispose();
            throw new Error("Loaded image has zero dimensions");
          }
          steps.imageFetched = { state: "ok", detail: `${width}×${height}` };
          steps.downscaled = { state: "running" };
          setStatus(url, { state: "loading", steps: { ...steps } });

          const scaled = tryDownscaleTexture(loaded, width, height);
          steps.downscaled = scaled.step;
          steps.textureCreated = { state: "running" };
          setStatus(url, { state: "loading", steps: { ...steps } });

          try {
            scaled.texture.colorSpace = THREE.SRGBColorSpace;
            scaled.texture.needsUpdate = true;
            steps.textureCreated = { state: "ok", detail: `${scaled.width}×${scaled.height}` };
          } catch (texErr) {
            const reason = texErr instanceof Error ? texErr.message : String(texErr);
            steps.textureCreated = { state: "failed", detail: reason };
            scaled.texture.dispose();
            setStatus(url, { state: "failed", reason, steps: { ...steps } });
            onFailure?.(reason);
            return;
          }

          setStatus(url, {
            state: "ok",
            width: scaled.width,
            height: scaled.height,
            ...(scaled.downscaled ? { downscaled: true } : {}),
            steps: { ...steps },
          });
          onSuccess({
            texture: scaled.texture,
            width: scaled.width,
            height: scaled.height,
            downscaled: scaled.downscaled,
          });
        } catch (processErr) {
          const reason = processErr instanceof Error ? processErr.message : String(processErr);
          steps.imageFetched = { state: "failed", detail: reason };
          setStatus(url, { state: "failed", reason, steps: { ...steps } });
          onFailure?.(reason);
        }
      },
      undefined,
      (err) => {
        if (cancelled) return;
        void diagnoseLoadFailure(url, err).then((reason) => {
          if (cancelled) return;
          steps.imageFetched = { state: "failed", detail: reason };
          setStatus(url, { state: "failed", reason, steps: { ...steps } });
          onFailure?.(reason);
        });
      },
    );
  } catch (syncErr) {
    const reason = syncErr instanceof Error ? syncErr.message : String(syncErr);
    steps.imageFetched = { state: "failed", detail: reason };
    setStatus(url, { state: "failed", reason, steps: { ...steps } });
    onFailure?.(reason);
  }

  return () => {
    cancelled = true;
  };
}
