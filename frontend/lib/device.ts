// Small device helpers for tuning 3D scenes per device class.

export function isCoarsePointer(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.matchMedia?.("(pointer: coarse)").matches ?? false;
  } catch {
    return false;
  }
}

/**
 * How a 3D scene should run. Someone who has asked their device for reduced
 * motion gets each scene as a still picture: it is drawn once, and again only
 * when something they did changes it. Everyone else gets the moving scene.
 */
export function sceneFrameloop(): "always" | "demand" {
  if (typeof window === "undefined") return "always";
  try {
    return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "demand" : "always";
  } catch {
    return "always";
  }
}
