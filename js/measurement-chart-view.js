import { MEASURES, createExport } from "./measurements.js";
import { createSvgElement, formatNumber, measureName } from "./measure-ui.js";
import { t } from "./i18n.js";
import { toIsoDate } from "./dates.js";

const SELECTION_KEY = "cadence.chartMeasures";
const RANGE_KEY = "cadence.chartRange";
const RANGES = ["30", "90", "365", "all"];
const DEFAULT_RANGE = "all";
const DEFAULT_MEASURE = "weight";
const DAY_MS = 24 * 60 * 60 * 1000;
const COPY_MESSAGE_MS = 2000;

const PLOT_HEIGHT = 190;
const MARGIN = { top: 14, right: 58, bottom: 26, left: 46 };
const MIN_WIDTH = 240;
const TARGET_Y_TICKS = 4;
const X_TICK_SPACING = 90;
const MAX_MARKERS = 40;
const LONG_SPAN_DAYS = 400;
const Y_PADDING = 0.06;

/** Entries of the signed-in user, in time order, as last given by the Measurements view. */
let entries = [];

/** Keys of the measurements shown, in the order of MEASURES. */
let selected = readSelection();

/** Selected period, one of RANGES. */
let range = readRange();

/** Whether the table twin of the charts is shown. */
let showTable = false;

/** Width the charts were last drawn for, so a resize redraws only when the width changed. */
let drawnWidth = 0;

/**
 * Reads a remembered value.
 * @param {string} key Storage key.
 * @returns {string | null} The value, or null when storage is unavailable or empty.
 */
function readStored(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/**
 * Remembers a value.
 * @param {string} key Storage key.
 * @param {string} value The value.
 */
function store(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // The choice still applies until the page is closed.
  }
}

/**
 * Reads the remembered measurements.
 * @returns {string[]} Measurement keys; the weight when nothing is remembered.
 */
function readSelection() {
  try {
    const keys = JSON.parse(readStored(SELECTION_KEY));
    if (Array.isArray(keys)) {
      return keys.filter((key) => MEASURES.some((measure) => measure.key === key));
    }
  } catch {
    // An unreadable value falls back to the default.
  }
  return [DEFAULT_MEASURE];
}

/**
 * Reads the remembered period.
 * @returns {string} One of RANGES.
 */
function readRange() {
  const stored = readStored(RANGE_KEY);
  return RANGES.includes(stored) ? stored : DEFAULT_RANGE;
}

/**
 * Creates an HTML element with a class and optional text.
 * @param {string} tag Element name.
 * @param {string} className Element class names.
 * @param {string} [text] Element text.
 * @returns {HTMLElement} The new element.
 */
function createElement(tag, className, text = "") {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}

/**
 * Lists the values of one measurement in time order.
 * @param {{key: string}} measure The measurement.
 * @returns {Array<{time: number, value: number, date: string, clock?: string}>} The values with their moment.
 */
function seriesOf(measure) {
  return entries.flatMap((entry) => (entry.values[measure.key] === undefined ? [] : [{
    time: new Date(`${entry.date}T${entry.time ?? "00:00"}`).getTime(),
    value: entry.values[measure.key],
    date: entry.date,
    clock: entry.time,
  }]));
}

/**
 * Returns the earliest moment of the selected period.
 * @returns {number} Milliseconds since 1970, or minus infinity for the whole history.
 */
function periodStart() {
  return range === "all" ? -Infinity : Date.now() - Number(range) * DAY_MS;
}

/**
 * Formats a signed number.
 * @param {number} value The number.
 * @returns {string} The number with a plus sign when it is positive.
 */
function formatSigned(value) {
  return value.toLocaleString(document.documentElement.lang, { maximumFractionDigits: 1, signDisplay: "exceptZero" });
}

/**
 * Formats a date for an axis label or the tooltip.
 * @param {number} time Milliseconds since 1970.
 * @param {boolean} withYear Whether to include the year.
 * @returns {string} The date.
 */
function formatDate(time, withYear) {
  return new Date(time).toLocaleDateString(document.documentElement.lang, withYear
    ? { month: "short", year: "numeric" }
    : { day: "numeric", month: "short" });
}

/**
 * Picks round axis values that cover a range.
 * @param {number} min Lowest value.
 * @param {number} max Highest value.
 * @returns {{ticks: number[], step: number}} The ticks, lowest first, and the distance between them.
 */
function niceTicks(min, max) {
  const low = min === max ? min - 1 : min;
  const high = min === max ? max + 1 : max;
  const padding = (high - low) * Y_PADDING;
  const rough = (high - low + 2 * padding) / TARGET_Y_TICKS;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((factor) => factor * magnitude).find((candidate) => candidate >= rough);
  const first = Math.floor((low - padding) / step);
  const last = Math.ceil((high + padding) / step);
  const ticks = Array.from({ length: last - first + 1 }, (_, index) => Number(((first + index) * step).toFixed(10)));
  return { ticks, step };
}

/**
 * Finds the point nearest to a horizontal position.
 * @param {Array<{x: number}>} points Points in time order.
 * @param {number} x Horizontal position.
 * @returns {number} Index of the nearest point.
 */
function nearestIndex(points, x) {
  return points.reduce((best, point, index) => (Math.abs(point.x - x) < Math.abs(points[best].x - x) ? index : best), 0);
}

/**
 * Creates one chart: a single measurement over time with its own scale.
 * The chart is one line with a crosshair; hovering or arrow keys read the value at a moment.
 * @param {{key: string, unit: string, part: string, side?: string}} measure The measurement.
 * @param {Array<{time: number, value: number, date: string, clock?: string}>} values Values in the period.
 * @param {number} width Chart width in pixels.
 * @param {{from: number, to: number}} span The moments the horizontal axis covers.
 * @returns {HTMLElement} The chart with its heading.
 */
function createChart(measure, values, width, span) {
  const name = measureName(measure);
  const figure = createElement("figure", "chart-panel");

  const heading = createElement("div", "chart-heading");
  heading.append(createElement("h4", "", `${name} (${measure.unit})`));
  if (values.length > 0) {
    const change = values.at(-1).value - values[0].value;
    heading.append(
      createElement("strong", "chart-latest", `${formatNumber(values.at(-1).value)} ${measure.unit}`),
      createElement("span", "chart-change", t("chart.change", { change: formatSigned(change), unit: measure.unit })),
    );
  }
  figure.append(heading);

  if (values.length === 0) {
    figure.append(createElement("p", "empty", t("chart.noData")));
    return figure;
  }

  const plotLeft = MARGIN.left;
  const plotRight = width - MARGIN.right;
  const plotTop = MARGIN.top;
  const plotBottom = PLOT_HEIGHT - MARGIN.bottom;
  const { ticks, step } = niceTicks(
    Math.min(...values.map((point) => point.value)),
    Math.max(...values.map((point) => point.value)),
  );
  const yMin = ticks[0];
  const yMax = ticks.at(-1);
  const digits = step < 0.1 ? 2 : 1;
  const scaleX = (time) => plotLeft + ((time - span.from) / (span.to - span.from)) * (plotRight - plotLeft);
  const scaleY = (value) => plotBottom - ((value - yMin) / (yMax - yMin)) * (plotBottom - plotTop);
  const points = values.map((point) => ({ ...point, x: scaleX(point.time), y: scaleY(point.value) }));

  const svg = createSvgElement("svg", {
    class: "chart-svg",
    width,
    height: PLOT_HEIGHT,
    viewBox: `0 0 ${width} ${PLOT_HEIGHT}`,
    tabindex: 0,
    role: "group",
    "aria-label": t("chart.panelLabel", { name, count: String(values.length) }),
  });

  for (const tick of ticks) {
    const y = scaleY(tick);
    svg.append(
      createSvgElement("line", { class: "chart-grid", x1: plotLeft, x2: plotRight, y1: y, y2: y }),
      createSvgElement("text", { class: "chart-axis-text", x: plotLeft - 8, y: y + 4, "text-anchor": "end" }, formatNumber(tick, digits)),
    );
  }

  const xTickCount = Math.max(1, Math.floor((plotRight - plotLeft) / X_TICK_SPACING));
  const longSpan = (span.to - span.from) / DAY_MS > LONG_SPAN_DAYS;
  for (let index = 0; index <= xTickCount; index += 1) {
    const time = span.from + ((span.to - span.from) * index) / xTickCount;
    const anchor = index === 0 ? "start" : index === xTickCount ? "end" : "middle";
    svg.append(createSvgElement(
      "text",
      { class: "chart-axis-text", x: scaleX(time), y: PLOT_HEIGHT - 6, "text-anchor": anchor },
      formatDate(time, longSpan),
    ));
  }

  svg.append(createSvgElement("path", {
    class: "chart-line",
    d: points.map((point, index) => `${index === 0 ? "M" : "L"}${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(" "),
  }));
  const markers = values.length <= MAX_MARKERS ? points : points.slice(-1);
  for (const point of markers) {
    svg.append(createSvgElement("circle", { class: "chart-dot", cx: point.x, cy: point.y, r: 4 }));
  }
  const last = points.at(-1);
  svg.append(createSvgElement(
    "text",
    { class: "chart-end-label", x: last.x + 10, y: last.y + 4 },
    formatNumber(last.value, digits),
  ));

  const crosshair = createSvgElement("line", { class: "chart-cross", y1: plotTop, y2: plotBottom, hidden: "" });
  const active = createSvgElement("circle", { class: "chart-dot is-active", r: 5, hidden: "" });
  svg.append(crosshair, active);

  const tooltip = createElement("div", "chart-tooltip");
  tooltip.hidden = true;
  tooltip.setAttribute("role", "status");

  const show = (index) => {
    const point = points[index];
    crosshair.setAttribute("x1", point.x);
    crosshair.setAttribute("x2", point.x);
    active.setAttribute("cx", point.x);
    active.setAttribute("cy", point.y);
    crosshair.removeAttribute("hidden");
    active.removeAttribute("hidden");

    const moment = new Date(`${point.date}T00:00`).toLocaleDateString(document.documentElement.lang);
    tooltip.replaceChildren(
      createElement("strong", "", `${formatNumber(point.value, digits)} ${measure.unit}`),
      createElement("span", "", point.clock ? `${moment}, ${point.clock}` : moment),
    );
    tooltip.hidden = false;
    const half = tooltip.offsetWidth / 2;
    tooltip.style.left = `${Math.min(Math.max(point.x, half), width - half)}px`;
    tooltip.style.top = `${point.y}px`;
  };
  const hide = () => {
    crosshair.setAttribute("hidden", "");
    active.setAttribute("hidden", "");
    tooltip.hidden = true;
  };

  const hit = createSvgElement("rect", {
    class: "chart-hit",
    x: plotLeft,
    y: 0,
    width: plotRight - plotLeft + MARGIN.right / 2,
    height: PLOT_HEIGHT,
  });
  hit.addEventListener("pointermove", (event) => {
    const box = svg.getBoundingClientRect();
    show(nearestIndex(points, ((event.clientX - box.left) / box.width) * width));
  });
  hit.addEventListener("pointerleave", hide);
  svg.append(hit);

  let focused = points.length - 1;
  svg.addEventListener("focus", () => show(focused));
  svg.addEventListener("blur", hide);
  svg.addEventListener("keydown", (event) => {
    const move = { ArrowLeft: -1, ArrowRight: 1, Home: -points.length, End: points.length }[event.key];
    if (move === undefined) {
      return;
    }
    event.preventDefault();
    focused = Math.min(Math.max(focused + move, 0), points.length - 1);
    show(focused);
  });

  const plot = createElement("div", "chart-plot");
  plot.append(svg, tooltip);
  figure.append(plot);
  return figure;
}

/**
 * Renders the chips that choose what the charts show.
 * @param {Array<{key: string}>} available Measurements that have values.
 * @param {string[]} active Keys of the measurements shown.
 */
function renderControls(available, active) {
  const createOption = (label, isSelected, onClick) => {
    const button = createElement("button", "control", label);
    button.type = "button";
    button.setAttribute("aria-pressed", String(isSelected));
    button.addEventListener("click", () => {
      onClick();
      render();
    });
    return button;
  };

  document.getElementById("chart-measures").replaceChildren(...available.map((measure) =>
    createOption(measureName(measure), active.includes(measure.key), () => {
      selected = active.includes(measure.key)
        ? selected.filter((key) => key !== measure.key)
        : [...selected, measure.key];
      store(SELECTION_KEY, JSON.stringify(selected));
    })));
  document.getElementById("chart-range").replaceChildren(...RANGES.map((candidate) =>
    createOption(t(`chart.range.${candidate}`), candidate === range, () => {
      range = candidate;
      store(RANGE_KEY, range);
    })));
}

/**
 * Renders the table twin of the charts: every value shown, by moment.
 * @param {Array<{key: string, unit: string, part: string, side?: string}>} measures The measurements shown.
 */
function renderTable(measures) {
  const container = document.getElementById("chart-table");
  const start = periodStart();
  const rows = entries.filter((entry) =>
    new Date(`${entry.date}T${entry.time ?? "00:00"}`).getTime() >= start
    && measures.some((measure) => entry.values[measure.key] !== undefined));

  container.hidden = !showTable || measures.length === 0;
  if (container.hidden) {
    container.replaceChildren();
    return;
  }

  const table = createElement("table", "chart-table");
  const header = document.createElement("tr");
  header.append(
    createElement("th", "", t("measurements.date")),
    createElement("th", "", t("measurements.time")),
    ...measures.map((measure) => createElement("th", "", `${measureName(measure)} (${measure.unit})`)),
  );
  const thead = document.createElement("thead");
  thead.append(header);

  const tbody = document.createElement("tbody");
  tbody.append(...rows.map((entry) => {
    const row = document.createElement("tr");
    row.append(
      createElement("td", "", new Date(`${entry.date}T00:00`).toLocaleDateString(document.documentElement.lang)),
      createElement("td", "", entry.time ?? "-"),
      ...measures.map((measure) =>
        createElement("td", "", entry.values[measure.key] === undefined ? "-" : formatNumber(entry.values[measure.key]))),
    );
    return row;
  }));
  table.append(thead, tbody);
  container.replaceChildren(table);
}

/** Draws the whole chart tab from the entries last given. */
function render() {
  const available = MEASURES.filter((measure) => seriesOf(measure).length > 0);
  const measures = available.filter((measure) => selected.includes(measure.key));

  renderControls(available, measures.map((measure) => measure.key));
  document.getElementById("chart-empty").hidden = available.length > 0;
  document.getElementById("chart-nothing-selected").hidden = available.length === 0 || measures.length > 0;
  for (const id of ["chart-copy", "chart-download"]) {
    document.getElementById(id).disabled = entries.length === 0;
  }
  const tableButton = document.getElementById("chart-table-toggle");
  tableButton.textContent = t(showTable ? "chart.hideTable" : "chart.showTable");
  tableButton.setAttribute("aria-pressed", String(showTable));

  renderTable(measures);

  const container = document.getElementById("chart-panels");
  drawnWidth = Math.round(container.clientWidth);
  if (drawnWidth === 0) {
    // The tab is hidden; the resize observer draws the charts when it opens.
    return;
  }
  const width = Math.max(drawnWidth, MIN_WIDTH);

  const start = periodStart();
  const shown = measures.map((measure) => ({ measure, values: seriesOf(measure).filter((point) => point.time >= start) }));
  const times = shown.flatMap(({ values }) => values.map((point) => point.time));
  const now = Date.now();
  let from = range === "all" ? Math.min(...times) : start;
  let to = range === "all" ? Math.max(...times) : now;
  if (!(to > from)) {
    from = (Number.isFinite(from) ? from : now) - 3 * DAY_MS;
    to = from + 6 * DAY_MS;
  }
  container.replaceChildren(...shown.map(({ measure, values }) => createChart(measure, values, width, { from, to })));
}

/**
 * Draws the chart tab for the given entries.
 * @param {Array<{id: string, date: string, time?: string, values: Record<string, number>}>} newEntries Entries in time order.
 */
export function renderMeasurementChart(newEntries) {
  entries = newEntries;
  render();
}

/**
 * Copies the whole history as text for an AI chat.
 * @param {string} text The file content.
 */
async function copyForAi(text) {
  const button = document.getElementById("chart-copy");
  try {
    await navigator.clipboard.writeText(text);
    button.textContent = t("chart.copied");
  } catch {
    button.textContent = t("chart.copyFailed");
  }
  setTimeout(() => { button.textContent = t("chart.copyForAi"); }, COPY_MESSAGE_MS);
}

/** Downloads the whole history as a JSON file. */
function download(text) {
  const blob = new Blob([text], { type: "application/json" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `cadence-measurements-${toIsoDate(new Date())}.json`;
  link.click();
  // Some mobile browsers start reading the file only after the click returns.
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

/** Connects the buttons of the chart tab and redraws the charts when their width changes. */
export function initMeasurementChart() {
  const fileText = () => JSON.stringify(createExport(entries), null, 2);
  document.getElementById("chart-copy").addEventListener("click", () => copyForAi(fileText()));
  document.getElementById("chart-download").addEventListener("click", () => download(fileText()));
  document.getElementById("chart-table-toggle").addEventListener("click", () => {
    showTable = !showTable;
    render();
  });
  new ResizeObserver(() => {
    if (Math.round(document.getElementById("chart-panels").clientWidth) !== drawnWidth) {
      render();
    }
  }).observe(document.getElementById("chart-panels"));
}
