import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppErrorBoundary, ErrorDetails } from "@/components/AppErrorBoundary";
import { loadSceneData, MOCK_TOKENS } from "@/lib/scene-data";
import { loadDebugData } from "@/lib/obr-debug";

const obr = vi.hoisted(() => ({
  isAvailable: true,
  getItems: vi.fn(),
}));
vi.mock("@owlbear-rodeo/sdk", () => ({ default: {
  get isAvailable() { return obr.isAvailable; },
  isReady: true,
  player: { getRole: () => Promise.resolve("GM") },
  scene: {
    items: { getItems: obr.getItems },
    grid: {
      getDpi: () => Promise.resolve(150),
      getScale: () => Promise.resolve({ raw: "5ft" }),
      getType: () => Promise.resolve("SQUARE"),
    },
  },
} }));

afterEach(() => { cleanup(); vi.restoreAllMocks(); obr.isAvailable = true; });

describe("Error reporting", () => {
  it("catches render errors and copies the message with its React component stack", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    function BrokenScene(): never { throw new Error("Scene failed for diagnostics"); }
    const view = render(<AppErrorBoundary><BrokenScene /></AppErrorBoundary>);
    fireEvent.click(view.getByRole("button", { name: "Copy" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledOnce());
    const copied: unknown = writeText.mock.calls[0]?.[0];
    expect(copied).toContain("Scene failed for diagnostics");
    expect(copied).toContain("BrokenScene");
  });

  it("preserves the scene initialization failure for on-screen reporting", async () => {
    obr.getItems.mockRejectedValue(new Error("Scene access denied"));
    await expect(loadSceneData()).rejects.toThrow("Owlbear initialization failed: Scene access denied");
  });

  it("copies the full initialization stack and the original cause stack", async () => {
    const cause = new Error("EventEmitter unavailable");
    cause.stack = "Error: EventEmitter unavailable\n    at MessageBus (sdk.js:4:1)";
    const error = new Error("Owlbear initialization failed", { cause });
    error.stack = "Error: Owlbear initialization failed\n    at loadSceneData (scene-data.ts:19:1)";
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    const view = render(<ErrorDetails error={error} />);
    fireEvent.click(view.getByRole("button", { name: "Copy" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledOnce());
    expect(writeText.mock.calls[0]?.[0]).toContain(error.stack);
    expect(writeText.mock.calls[0]?.[0]).toContain(cause.stack);
  });

  it("preserves the read-only debug initialization failure for on-screen reporting", async () => {
    obr.getItems.mockRejectedValue(new Error("Debug access denied"));
    await expect(loadDebugData()).rejects.toThrow("Owlbear initialization failed: Debug access denied");
  });

  it("keeps the existing mock fallback outside Owlbear", async () => {
    obr.isAvailable = false;
    expect((await loadSceneData()).tokens).toEqual(MOCK_TOKENS);
    expect(await loadDebugData()).toEqual({ available: false });
  });
});