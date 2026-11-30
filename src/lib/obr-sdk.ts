import OBR from "@owlbear-rodeo/sdk";

/** Resolves once Owlbear is ready; call only when OBR.isAvailable. */
export function obrReady(): Promise<void> {
  return new Promise<void>((resolve) => (OBR.isReady ? resolve() : OBR.onReady(() => resolve())));
}

export default OBR;
