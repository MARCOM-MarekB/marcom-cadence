import { t } from "./i18n.js";

const SVG_NAMESPACE = "http://www.w3.org/2000/svg";

/**
 * Creates an SVG element.
 * @param {string} tag Element name.
 * @param {Record<string, string | number>} attributes Element attributes.
 * @param {string} [text] Element text.
 * @returns {SVGElement} The new element.
 */
export function createSvgElement(tag, attributes, text = "") {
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
 * @param {number} [digits] Most fraction digits to show.
 * @returns {string} The formatted number.
 */
export function formatNumber(value, digits = 1) {
  return value.toLocaleString(document.documentElement.lang, { maximumFractionDigits: digits });
}

/**
 * Gives the display name of a measurement, with its side for limbs measured on both sides.
 * @param {{part: string, side?: string}} measure The measurement.
 * @returns {string} The name.
 */
export function measureName(measure) {
  const part = t(`measure.${measure.part}`);
  return measure.side ? `${part} ${t(`measure.side.${measure.side}`)}` : part;
}
