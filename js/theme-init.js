// Runs before the page is drawn, so a saved theme or colour set does not flash the other one first.
try {
  const savedTheme = localStorage.getItem("cadence.theme");
  if (savedTheme === "light" || savedTheme === "dark") {
    document.documentElement.dataset.theme = savedTheme;
  }
  // The same names as PALETTES in palette.js, without the default, which needs no attribute.
  const savedPalette = localStorage.getItem("cadence.palette");
  if (["honey", "espresso", "coral", "mono"].includes(savedPalette)) {
    document.documentElement.dataset.palette = savedPalette;
  }
} catch {
  // Without storage the page follows the system theme and uses the default colours.
}
