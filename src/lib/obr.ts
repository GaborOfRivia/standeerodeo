import OBR from "@owlbear-rodeo/sdk";

export default OBR;

/** Resolves once OBR is ready; returns false when not running inside Owlbear. */
export async function obrReady(): Promise<boolean> {
  if (!OBR.isAvailable) return false;
  await new Promise<void>((resolve) => (OBR.isReady ? resolve() : OBR.onReady(() => resolve())));
  return true;
}
