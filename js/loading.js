import { t } from "./i18n.js";

/** How long a request must last before the busy indicator appears, so quick requests cause no flicker. */
const SHOW_DELAY_MS = 300;

/** Requests to the database that read data and have not finished. */
let reads = 0;

/** Requests to the database that write data and have not finished. */
let writes = 0;

/** Pending timer that shows the busy indicator. */
let showTimer = null;

/** Shows the full-page loading screen, which covers the app until its first data is ready. */
export function showLoadingScreen() {
  document.getElementById("loading-screen").hidden = false;
}

/** Hides the full-page loading screen. */
export function hideLoadingScreen() {
  document.getElementById("loading-screen").hidden = true;
}

/** Shows or hides the small busy indicator to match the requests in flight. */
function updateBusyIndicator() {
  const indicator = document.getElementById("busy");
  const show = () => {
    if (reads + writes > 0 && document.getElementById("login").hidden) {
      indicator.querySelector(".busy-text").textContent = t(writes > 0 ? "loading.saving" : "loading.data");
      indicator.hidden = false;
    }
  };

  if (reads + writes === 0) {
    clearTimeout(showTimer);
    showTimer = null;
    indicator.hidden = true;
  } else if (!indicator.hidden) {
    show();
  } else if (showTimer === null) {
    showTimer = setTimeout(() => {
      showTimer = null;
      show();
    }, SHOW_DELAY_MS);
  }
}

/**
 * Fetch for the database client that tells the user while a request takes long, so a slow connection
 * does not look like an empty app. A request that changes data says that data is being saved.
 * @param {RequestInfo | URL} input The address or request.
 * @param {RequestInit} [init] The request options.
 * @returns {Promise<Response>} The response.
 */
export async function trackedFetch(input, init) {
  const method = (init?.method ?? input?.method ?? "GET").toUpperCase();
  const isWrite = method !== "GET" && method !== "HEAD";
  if (isWrite) {
    writes += 1;
  } else {
    reads += 1;
  }
  updateBusyIndicator();
  try {
    return await fetch(input, init);
  } finally {
    if (isWrite) {
      writes -= 1;
    } else {
      reads -= 1;
    }
    updateBusyIndicator();
  }
}
