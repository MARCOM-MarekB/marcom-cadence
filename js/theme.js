const STORAGE_KEY = "cadence.theme";

/**
 * Returns the theme currently shown.
 * @returns {"light" | "dark"} The chosen theme, or the system theme when none was chosen.
 */
export function getTheme() {
  const chosen = document.documentElement.dataset.theme;
  if (chosen) {
    return chosen;
  }
  return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

/**
 * Shows a theme and saves the choice.
 * @param {"light" | "dark"} theme The theme to show.
 */
export function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // The choice still applies until the page is closed.
  }
}
