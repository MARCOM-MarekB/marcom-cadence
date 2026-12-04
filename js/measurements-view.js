import { t } from "./i18n.js";
import { MEASURES, deleteEntry, fetchEntries, getSummary, importLegacyEntries, saveValues } from "./measurements.js";

const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
const LABEL_LEFT_X = 4;
const LABEL_RIGHT_X = 356;
const LINE_LEFT_X = 62;
const LINE_RIGHT_X = 298;

/**
 * Measuring points on the figure, one per measured part: x and y of the point, the height of its label and the side of the label.
 * A part measured on both sides shows its values as left / right.
 */
const FIGURE_POINTS = {
  neck: { x: 190, y: 159, labelY: 130, side: "right" },
  bicepsFlexed: { x: 138, y: 212, labelY: 222, side: "left" },
  chest: { x: 193, y: 184, labelY: 290, side: "left" },
  bicepsRelaxed: { x: 247, y: 205, labelY: 190, side: "right" },
  waist: { x: 188, y: 240, labelY: 250, side: "right" },
  hips: { x: 188, y: 272, labelY: 330, side: "left" },
  thigh: { x: 155, y: 322, labelY: 372, side: "left" },
  calf: { x: 240, y: 380, labelY: 396, side: "right" },
};

/** Entries of the signed-in user, in time order, as last read from Supabase. */
let entries = [];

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
 * Creates an SVG element.
 * @param {string} tag Element name.
 * @param {Record<string, string | number>} attributes Element attributes.
 * @param {string} [text] Element text.
 * @returns {SVGElement} The new element.
 */
function createSvgElement(tag, attributes, text = "") {
  const element = document.createElementNS(SVG_NAMESPACE, tag);
  for (const [name, value] of Object.entries(attributes)) {
    element.setAttribute(name, String(value));
  }
  element.textContent = text;
  return element;
}

/**
 * Formats a number for the current language.
 * @param {number} value The number.
 * @returns {string} The formatted number.
 */
function formatNumber(value) {
  return value.toLocaleString(document.documentElement.lang, { maximumFractionDigits: 1 });
}

/**
 * Formats a number with two digits.
 * @param {number} value The number.
 * @returns {string} The padded number.
 */
const pad = (value) => String(value).padStart(2, "0");

/**
 * Gives the display name of a measurement, with its side for limbs measured on both sides.
 * @param {{part: string, side?: string}} measure The measurement.
 * @returns {string} The name.
 */
function measureName(measure) {
  const part = t(`measure.${measure.part}`);
  return measure.side ? `${part} ${t(`measure.side.${measure.side}`)}` : part;
}

/** Moves the cursor to the field of a measurement. */
function focusField(key) {
  document.getElementById(`measure-${key}`).focus();
}

/**
 * Creates one measuring point with its line and label.
 * @param {string} part Measured part.
 * @param {{x: number, y: number, labelY: number, side: string}} point Point position.
 * @param {Array<{key: string, unit: string}>} measures Measurements of the part, the left side first.
 * @returns {SVGGElement} The point.
 */
function createFigurePoint(part, point, measures) {
  const isLeft = point.side === "left";
  const textX = isLeft ? LABEL_LEFT_X : LABEL_RIGHT_X;
  const anchor = isLeft ? "start" : "end";
  const name = t(`measure.${part}`);
  const summaries = measures.map((measure) => getSummary(entries, measure.key));
  const key = measures[0].key;
  const value = summaries.some((summary) => summary)
    ? `${summaries.map((summary) => (summary ? formatNumber(summary.latest) : "-")).join(" / ")} ${measures[0].unit}`
    : "-";

  const group = createSvgElement("g", { class: "figure-point", tabindex: 0, role: "button", "aria-label": `${name}: ${value}` });
  group.append(
    createSvgElement("path", {
      class: "figure-line",
      d: `M${point.x} ${point.y} L${isLeft ? LINE_LEFT_X : LINE_RIGHT_X} ${point.labelY - 4}`,
    }),
    createSvgElement("circle", { class: "figure-dot", cx: point.x, cy: point.y, r: 6 }),
    createSvgElement("text", { class: "figure-name", x: textX, y: point.labelY - 8, "text-anchor": anchor }, name),
    createSvgElement("text", { class: "figure-value", x: textX, y: point.labelY + 9, "text-anchor": anchor }, value),
  );
  group.addEventListener("click", () => focusField(key));
  group.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      focusField(key);
    }
  });
  return group;
}

/** Renders the measuring points on the figure. */
function renderFigure() {
  document.getElementById("figure-points").replaceChildren(
    ...Object.entries(FIGURE_POINTS).map(([part, point]) =>
      createFigurePoint(part, point, MEASURES.filter((measure) => measure.part === part))),
  );
}

/** Renders the form fields with the latest values as hints. */
function renderFields(entries) {
  document.getElementById("measure-fields").replaceChildren(...MEASURES.map((measure) => {
    const summary = getSummary(entries, measure.key);

    const input = document.createElement("input");
    input.id = `measure-${measure.key}`;
    input.type = "number";
    input.inputMode = "decimal";
    input.step = "0.1";
    input.min = "0";
    input.placeholder = summary ? formatNumber(summary.latest) : "";

    const label = createElement("label", measure.side ? `measure-field is-${measure.side}` : "measure-field");
    label.htmlFor = input.id;
    label.append(createElement("span", "measure-name", `${measureName(measure)} (${measure.unit})`), input);
    return label;
  }));
}

/** Renders each measurement's latest value and change since the first entry. */
function renderChanges(entries) {
  const rows = MEASURES.flatMap((measure) => {
    const summary = getSummary(entries, measure.key);
    if (!summary) {
      return [];
    }
    const change = summary.sinceStart;
    const row = createElement("li", "measure-change");
    row.append(
      createElement("span", "", measureName(measure)),
      createElement("strong", "", `${formatNumber(summary.latest)} ${measure.unit}`),
      createElement("span", "measure-delta", `${change > 0 ? "+" : ""}${formatNumber(change)} ${measure.unit}`),
    );
    return [row];
  });
  document.getElementById("measure-changes").replaceChildren(...rows);
}

/** Renders saved entries, newest first. */
function renderHistory(entries) {
  const language = document.documentElement.lang;
  document.getElementById("measure-history").replaceChildren(...[...entries].reverse().map((entry) => {
    const values = MEASURES
      .filter((measure) => entry.values[measure.key] !== undefined)
      .map((measure) => `${measureName(measure)} ${formatNumber(entry.values[measure.key])}`)
      .join(", ");

    const remove = createElement("button", "control", t("measurements.delete"));
    remove.type = "button";
    remove.addEventListener("click", async () => {
      remove.disabled = true;
      try {
        await deleteEntry(entry.id);
        await loadMeasurements();
      } catch {
        remove.disabled = false;
        document.getElementById("measure-status").textContent = t("measurements.deleteFailed");
      }
    });

    const date = new Date(`${entry.date}T00:00`).toLocaleDateString(language);

    const row = createElement("li", "measure-entry");
    row.append(
      createElement("strong", "", entry.time ? `${date}, ${entry.time}` : date),
      createElement("span", "measure-values", values),
      remove,
    );
    return row;
  }));
}

/** Renders the whole Measurements view from the entries last read. */
export function renderMeasurements() {
  renderFigure();
  renderFields(entries);
  renderChanges(entries);
  renderHistory(entries);
  document.getElementById("measure-empty").hidden = entries.length > 0;
}

/** Reads the entries from Supabase and renders the view. */
async function loadMeasurements() {
  entries = await fetchEntries();
  renderMeasurements();
}

/**
 * Saves the filled form fields for the chosen date.
 * @param {SubmitEvent} event The form submission.
 */
async function saveForm(event) {
  event.preventDefault();

  const values = {};
  for (const { key } of MEASURES) {
    const input = document.getElementById(`measure-${key}`);
    if (input.value !== "") {
      values[key] = Number(input.value);
    }
  }

  const status = document.getElementById("measure-status");
  if (Object.keys(values).length === 0) {
    status.textContent = t("measurements.nothingToSave");
    return;
  }

  const date = document.getElementById("measure-date").value;
  const time = document.getElementById("measure-time").value;
  const save = document.querySelector("#measure-form .measure-save");
  save.disabled = true;
  status.textContent = t("measurements.saving");
  try {
    await saveValues(date, time, values);
    await loadMeasurements();
    status.textContent = t("measurements.saved");
  } catch {
    status.textContent = t("measurements.saveFailed");
  } finally {
    save.disabled = false;
  }
}

/**
 * Moves measurements left in this browser into the account, then reads all entries.
 * Runs in the background, so the rest of the app does not wait for it.
 */
async function loadInitialMeasurements() {
  const status = document.getElementById("measure-status");
  try {
    const imported = await importLegacyEntries();
    if (imported > 0) {
      status.textContent = t("measurements.imported", { count: String(imported) });
    }
  } catch {
    status.textContent = t("measurements.importFailed");
  }
  try {
    await loadMeasurements();
  } catch {
    status.textContent = t("measurements.loadFailed");
  }
}

/** Prepares the form and starts reading the saved measurements. */
export function initMeasurements() {
  const now = new Date();
  document.getElementById("measure-date").value = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  document.getElementById("measure-time").value = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  document.getElementById("measure-form").addEventListener("submit", saveForm);
  loadInitialMeasurements();
}
