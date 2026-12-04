import OBR, { buildPath, Command, isPath } from "@owlbear-rodeo/sdk";
import type { PathCommand } from "@owlbear-rodeo/sdk";

export { buildPath, Command, isPath };
export type { PathCommand };

/** Resolves once Owlbear is ready; call only when OBR.isAvailable. */
export function obrReady(): Promise<void> {
  return new Promise<void>((resolve) => (OBR.isReady ? resolve() : OBR.onReady(() => resolve())));
}

export default OBR;
