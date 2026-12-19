/**
 * Reads the remembered tab of a view.
 * @param {string} key Storage key.
 * @returns {string | null} The tab name, or null when storage is unavailable or empty.
 */
function readTab(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/**
 * Shows one tab of a view and remembers it.
 * @param {string} view View name, matching data-<view>-tab and data-<view>-panel.
 * @param {string} defaultTab Tab shown when the requested one does not exist.
 * @param {string} name Tab name.
 */
function showTab(view, defaultTab, name) {
  const panels = [...document.querySelectorAll(`[data-${view}-panel]`)];
  const current = panels.some((panel) => panel.getAttribute(`data-${view}-panel`) === name) ? name : defaultTab;

  for (const panel of panels) {
    panel.hidden = panel.getAttribute(`data-${view}-panel`) !== current;
  }
  for (const button of document.querySelectorAll(`[data-${view}-tab]`)) {
    button.setAttribute("aria-pressed", String(button.getAttribute(`data-${view}-tab`) === current));
  }
  try {
    localStorage.setItem(`cadence.${view}Tab`, current);
  } catch {
    // The tab still applies until the page is closed.
  }
}

/**
 * Connects the tab buttons of a view and opens the remembered tab.
 * Buttons carry data-<view>-tab, panels data-<view>-panel, and the open tab is kept under cadence.<view>Tab.
 * @param {string} view View name, such as "training".
 * @param {string} defaultTab Tab shown when none is remembered.
 */
export function initTabs(view, defaultTab) {
  for (const button of document.querySelectorAll(`[data-${view}-tab]`)) {
    button.addEventListener("click", () => showTab(view, defaultTab, button.getAttribute(`data-${view}-tab`)));
  }
  showTab(view, defaultTab, readTab(`cadence.${view}Tab`) ?? defaultTab);
}
