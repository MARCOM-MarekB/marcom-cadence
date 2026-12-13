const STORAGE_KEY = "cadence.palette";

/** Colour sets the app offers; the first is the default, used when no other one is chosen. */
export const PALETTES = ["default", "honey", "espresso", "coral", "mono"];

/**
 * Returns the colour set currently shown.
 * @returns {string} One of PALETTES.
 */
export function getPalette() {
  return document.documentElement.dataset.palette ?? PALETTES[0];
}

/**
 * Shows a colour set and saves the choice.
 * @param {string} palette One of PALETTES.
 */
export function setPalette(palette) {
  if (palette === PALETTES[0]) {
    delete document.documentElement.dataset.palette;
  } else {
    document.documentElement.dataset.palette = palette;
  }
  try {
    localStorage.setItem(STORAGE_KEY, palette);
  } catch {
    // The choice still applies until the page is closed.
  }
}
