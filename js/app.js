import {
  CATEGORIES,
  getDayMeals,
  getDayTotals,
  getIngredient,
  forecastWeightChange,
  getIngredients,
  getMaintenanceKcal,
  getMeal,
  getNextMeal,
  getShoppingList,
  getTreat,
  getWeekTotals,
} from "./diet.js";
import { ensureSignedIn, initSignOut } from "./auth-view.js";
import { hideLoadingScreen } from "./loading.js";
import { applyTranslations, getLanguage, initI18n, localize, setLanguage, t } from "./i18n.js";
import { initDietTransfer, loadDiet, renderDietSource } from "./diet-view.js";
import { initDietEditor, openDietEditor, renderDietEditor } from "./diet-editor-view.js";
import { initExercises, loadExercises, onExercisesChanged, renderExercises } from "./exercises-view.js";
import { initMeasurements, renderMeasurements } from "./measurements-view.js";
import { initSetTimer, renderSetTimer } from "./set-timer-view.js";
import { initTrainingSchedule, loadTrainingSchedule, renderTrainingSchedule } from "./training-schedule-view.js";
import { initTabs } from "./tabs.js";
import { initTrainingTransfer } from "./training-transfer-view.js";
import { initMaxes, loadMaxes, onMaxesChanged, refreshMaxes, renderMaxes } from "./maxes-view.js";
import { initWorkouts, loadWorkouts, onWorkoutSaved, renderWorkouts } from "./workouts-view.js";
import {
  FASTS,
  HOURS_PER_WEEK,
  TRAININGS,
  getNextTraining,
  getPeriods,
  getStatus,
  hoursUntil,
  weekPosition,
} from "./schedule.js";
import { getTheme, setTheme } from "./theme.js";
import { getPalette, setPalette } from "./palette.js";

const REFRESH_INTERVAL_MS = 1000;
const DEFAULT_VIEW = "today";
const SHOPPING_DAY_OPTIONS = [1, 2, 3, 5, 7, 14];
const SHOPPING_LAYOUTS = ["grouped", "flat"];
const SHOPPING_SORTS = ["default", "ascending", "descending"];
const COPY_MESSAGE_MS = 2000;
const SHOW_ALL_HOURS_KEY = "cadence.showAllHours";

/** Number of days selected for the shopping list. */
let shoppingDays = 3;

/** Selected shopping list layout, one of SHOPPING_LAYOUTS. */
let shoppingLayout = "grouped";

/** Selected shopping list order, one of SHOPPING_SORTS. */
let shoppingSort = "default";

/** Ids of ticked products, kept while the list is rebuilt. */
const checkedShoppingItems = new Set();

/** Whether ticked products are left out of the shopping list. */
let hideCheckedShoppingItems = false;

/** Whether the shopping list counts the replacement ingredients instead of ready-made meals. */
let useReplacements = false;

/** Keys of planned meals that the shopping list counts as their alternative meal. */
const chosenAlternatives = new Set();

/** Whether empty hours are listed one by one instead of being collapsed. */
let showAllHours = readShowAllHours();

/** Day shown in the Diet view, where 0 is Monday. */
let selectedDietDay = Math.floor(weekPosition(new Date()) / 24);

/** Day shown in the Today view; rebuilt only when it changes, so open recipes stay open. */
let renderedTodayIndex = null;

/**
 * Reads the saved hour display choice.
 * @returns {boolean} True when all hours should be shown.
 */
function readShowAllHours() {
  try {
    return localStorage.getItem(SHOW_ALL_HOURS_KEY) === "true";
  } catch {
    return false;
  }
}

/** Switches between all hours and hours with entries, and saves the choice. */
function toggleAllHours() {
  showAllHours = !showAllHours;
  try {
    localStorage.setItem(SHOW_ALL_HOURS_KEY, String(showAllHours));
  } catch {
    // The choice still applies until the page is closed.
  }
  renderDietDay();
  renderPeriods();
  renderedTodayIndex = null;
  renderHoursToggles();
  renderNow();
}

/** Updates the hour display buttons to offer the other mode. */
function renderHoursToggles() {
  for (const button of document.querySelectorAll("[data-hours-toggle]")) {
    button.textContent = t(showAllHours ? "hours.showEntries" : "hours.showAll");
  }
}

/**
 * Formats an hour of the day.
 * @param {number} hourOfDay Hour, which may include a fraction.
 * @returns {string} A label such as "19:30".
 */
function formatClock(hourOfDay) {
  const totalMinutes = Math.floor(hourOfDay * 60 + 1e-6);
  return `${Math.floor(totalMinutes / 60)}:${String(totalMinutes % 60).padStart(2, "0")}`;
}

/**
 * Formats an ingredient amount, using kg and l for large values.
 * @param {string} id Ingredient id.
 * @param {number} amount Amount in the ingredient's unit.
 * @returns {string} A label such as "1,2 kg" or "6 szt.".
 */
function formatAmount(id, amount) {
  const { unit } = getIngredient(id);
  const language = document.documentElement.lang;

  if (unit === "pcs") {
    return `${amount} ${t("unit.pcs")}`;
  }
  if (unit === "rolls") {
    const forms = t("unit.rolls");
    const form = forms[new Intl.PluralRules(language).select(amount)] ?? forms.other;
    return `${amount.toLocaleString(language)} ${form}`;
  }
  if (amount >= 1000) {
    const largeUnit = unit === "g" ? "kg" : "l";
    return `${(amount / 1000).toLocaleString(language, { maximumFractionDigits: 2 })} ${largeUnit}`;
  }
  return `${amount} ${unit}`;
}

/**
 * Formats a week position as a day and time.
 * @param {number} position Hours since Monday 00:00.
 * @returns {string} A label such as "Mon 19:30".
 */
function formatPosition(position) {
  const dayIndex = Math.floor(position / 24);
  return `${t("days")[dayIndex]} ${formatClock(position - dayIndex * 24)}`;
}

/**
 * Formats a countdown.
 * @param {number} hours Remaining time in hours.
 * @returns {string} A label such as "05:20:09".
 */
function formatCountdown(hours) {
  const totalSeconds = Math.round(hours * 3600);
  const parts = [Math.floor(totalSeconds / 3600), Math.floor(totalSeconds / 60) % 60, totalSeconds % 60];
  return parts.map((part) => String(part).padStart(2, "0")).join(":");
}

/**
 * Creates a bar element placed by week position.
 * @param {string} className Element class names.
 * @param {number} start Start position in hours.
 * @param {number} end End position in hours.
 * @returns {HTMLDivElement} The positioned element.
 */
function createBarPart(className, start, end) {
  const part = document.createElement("div");
  part.className = `bar-part ${className}`;
  part.style.left = `${(start / HOURS_PER_WEEK) * 100}%`;
  part.style.width = `${((end - start) / HOURS_PER_WEEK) * 100}%`;
  return part;
}

/**
 * Creates an element with a class and optional text.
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
 * Creates a time label placed at a week position, above or below the bar.
 * @param {string} className Element class names.
 * @param {number} position Week position in hours.
 * @param {string} text The time to show.
 * @returns {HTMLSpanElement} The positioned label.
 */
function createBarTime(className, position, text) {
  const label = createElement("span", `bar-time ${className}`, text);
  const ratio = position / HOURS_PER_WEEK;
  label.style.left = `${ratio * 100}%`;
  // Near an end of the bar the label turns to the inside, so it does not stick out of the timeline.
  label.classList.toggle("is-flipped", className === "bar-time-start" ? ratio > 0.95 : ratio < 0.05);
  return label;
}

/**
 * Formats a length in hours, such as "20,5 h".
 * @param {number} hours The length.
 * @returns {string} The formatted length.
 */
function formatHours(hours) {
  return `${hours.toLocaleString(document.documentElement.lang, { maximumFractionDigits: 1 })} h`;
}

/**
 * Creates a fasting part of the bar, optionally with the length of the whole fast in its middle.
 * @param {number} start Start position of the part in hours.
 * @param {number} end End position of the part in hours.
 * @param {string} lengthLabel Length of the fast, or an empty string.
 * @returns {HTMLDivElement} The positioned fasting part.
 */
function createFastPart(start, end, lengthLabel) {
  const part = createBarPart("bar-fast", start, end);
  if (lengthLabel) {
    part.append(createElement("span", "bar-fast-length", lengthLabel));
  }
  return part;
}

/**
 * Creates the bar showing fasting periods and trainings for the whole week.
 * @returns {HTMLDivElement} The bar without the time labels and the current time marker.
 */
function createBar() {
  const bar = createElement("div", "bar");
  for (const fast of FASTS) {
    const length = formatHours((fast.end - fast.start + HOURS_PER_WEEK) % HOURS_PER_WEEK);
    if (fast.start < fast.end) {
      bar.append(createFastPart(fast.start, fast.end, length));
    } else {
      // A fast that wraps past Sunday midnight shows its length on the longer of its two parts.
      const endPartIsLonger = fast.end > HOURS_PER_WEEK - fast.start;
      bar.append(createFastPart(fast.start, HOURS_PER_WEEK, endPartIsLonger ? "" : length));
      bar.append(createFastPart(0, fast.end, endPartIsLonger ? length : ""));
    }
  }
  for (const training of TRAININGS) {
    bar.append(createBarPart("bar-training", training.start, training.end));
  }
  for (let midnight = 24; midnight < HOURS_PER_WEEK; midnight += 24) {
    bar.append(createBarPart("bar-day-line", midnight, midnight));
  }
  return bar;
}

/**
 * Creates one legend entry.
 * @param {string} swatchClass Class of the colour sample.
 * @param {string} labelKey Translation key of the label.
 * @returns {HTMLSpanElement} The legend entry.
 */
function createLegendEntry(swatchClass, labelKey) {
  const entry = createElement("span", "");
  entry.append(createElement("i", `swatch ${swatchClass}`), t(labelKey));
  return entry;
}

/**
 * Creates the whole week timeline: day names, bar, current time marker and legend.
 * @returns {HTMLDivElement} The timeline.
 */
function createWeekTimeline() {
  const labels = createElement("div", "day-labels");
  labels.append(...t("days").map((name) => createElement("span", "", name)));

  const track = createElement("div", "bar-track");
  track.append(createBar());
  for (const fast of FASTS) {
    track.append(
      createBarTime("bar-time-start", fast.start, formatClock(fast.start % 24)),
      createBarTime("bar-time-end", fast.end, formatClock(fast.end % 24)),
    );
  }
  track.append(createElement("div", "now-line"));

  const legend = createElement("div", "legend");
  legend.append(
    createLegendEntry("swatch-fast", "legend.fast"),
    createLegendEntry("swatch-eat", "legend.eat"),
    createLegendEntry("swatch-training", "legend.training"),
    createLegendEntry("swatch-now", "now"),
  );

  const timeline = createElement("div", "week");
  timeline.setAttribute("aria-hidden", "true");
  timeline.append(labels, track, legend);
  return timeline;
}

/**
 * Describes the forecast change of body mass.
 * @param {number} weekKcal Energy of the whole week.
 * @param {number} maintenanceKcal Energy used in a day, 0 when it is not set.
 * @returns {string} The translated forecast, or a hint to set the daily energy use.
 */
function formatForecast(weekKcal, maintenanceKcal) {
  const forecast = forecastWeightChange(weekKcal, maintenanceKcal);
  if (!forecast) {
    return t("diet.forecastMissing");
  }
  const format = (kilograms, digits) => kilograms.toLocaleString(document.documentElement.lang, {
    maximumFractionDigits: digits,
    signDisplay: "exceptZero",
  });
  return t("diet.forecast", {
    perWeek: format(forecast.perWeek, 2),
    fourWeeks: format(forecast.inFourWeeks, 1),
    kcal: String(maintenanceKcal),
  });
}

/**
 * Formats energy and macronutrient values.
 * @param {{kcal: number, protein: number, carbs: number, fat: number}} values The values to show.
 * @returns {string} The translated summary.
 */
function formatMacros(values) {
  return t("diet.macros", {
    kcal: String(values.kcal),
    protein: String(values.protein),
    carbs: String(values.carbs),
    fat: String(values.fat),
  });
}

/**
 * Creates a titled recipe section with one list.
 * @param {string} titleKey Translation key of the title.
 * @param {string} listTag List element name.
 * @param {string[]} items List entries.
 * @returns {HTMLElement} The section.
 */
function createRecipeSection(titleKey, listTag, items) {
  const list = createElement(listTag, "recipe-list");
  list.append(...items.map((text) => createElement("li", "", text)));

  const section = createElement("section", "recipe-section");
  section.append(createElement("h4", "", t(titleKey)), list);
  return section;
}

/**
 * Creates one event inside an hour row. Events that do not start on the full hour show their exact time.
 * @param {number} time Hour of the day, which may include a fraction.
 * @param {string} className Event class names.
 * @param {...(Node | string)} content Event content.
 * @returns {HTMLDivElement} The event.
 */
function createAgendaEvent(time, className, ...content) {
  const body = createElement("div", "agenda-body");
  body.append(...content);

  const event = createElement("div", `agenda-event ${className}`);
  if (time % 1 !== 0) {
    event.append(createElement("span", "agenda-minutes", formatClock(time)));
  }
  event.append(body);
  return event;
}

/**
 * Creates the expandable recipe of one meal.
 * @param {object} values The meal with values, ingredients and recipe.
 * @returns {HTMLDetailsElement} The recipe, closed.
 */
function createMealDetails(values) {
  const formatIngredients = (list) => list.map(({ ingredientId, amount }) =>
    `${localize(getIngredient(ingredientId).name)}: ${formatAmount(ingredientId, amount)}`);
  const spices = (values.seasonings ?? []).map((id) => localize(getIngredient(id).name)).join(", ");
  const extras = [spices, values.seasoning ? localize(values.seasoning) : ""].filter(Boolean);

  const summary = document.createElement("summary");
  summary.append(
    createElement("span", "meal-name", localize(values.name)),
    createElement("span", "meal-kcal", t("diet.mealKcal", { kcal: String(values.kcal) })),
  );

  const details = createElement("details", "meal-details");
  details.append(
    summary,
    createElement("p", "meal-macros", formatMacros(values)),
    createRecipeSection("diet.ingredients", "ul", [...formatIngredients(values.ingredients), ...extras]),
  );
  if (values.steps.length > 0) {
    details.append(createRecipeSection("diet.steps", "ol", values.steps.map(localize)));
  }
  if (values.alternative) {
    const step = localize(values.alternative.step);
    details.append(createRecipeSection(
      "diet.alternative",
      "ul",
      [...formatIngredients(values.alternative.ingredients), ...(step ? [step] : [])],
    ));
  }

  return details;
}

/**
 * Creates one meal with an expandable recipe, and its alternative meal when it has one.
 * @param {{time: number, mealId: string, alternativeMealId: string | null, sweet: boolean}} meal The planned meal.
 * @param {number} dayIndex Day of the week, where 0 is Monday.
 * @returns {HTMLDivElement} The agenda event.
 */
function createMealItem(meal, dayIndex) {
  const content = [createMealDetails(getMeal(meal.mealId))];
  if (meal.alternativeMealId) {
    content.push(
      createElement("span", "meal-or", t("diet.alternativeMeal")),
      createMealDetails(getMeal(meal.alternativeMealId)),
    );
  }
  if (meal.sweet) {
    content.push(createElement("span", "meal-sweet", t("diet.sweet", { kcal: String(getTreat().kcal) })));
  }
  const item = createAgendaEvent(meal.time, "meal-item", ...content);
  item.dataset.position = String(dayIndex * 24 + meal.time);
  return item;
}

/**
 * Creates one day as a list of 24 hour rows, with meals, trainings, and fast starts and ends in their hours.
 * @param {number} dayIndex Day of the week, where 0 is Monday.
 * @param {number} [fromHour] First hour to show.
 * @param {number} [toHour] Last hour to show.
 * @returns {HTMLOListElement} The hour list.
 */
function createAgenda(dayIndex, fromHour = 0, toHour = 23) {
  const dayStart = dayIndex * 24;
  const isToday = (position) => position >= dayStart && position < dayStart + 24;

  const events = [
    ...FASTS.filter((fast) => isToday(fast.end)).map((fast) => ({
      time: fast.end - dayStart,
      order: 0,
      create: () => createAgendaEvent(fast.end - dayStart, "agenda-fast", t("agenda.fastEnd")),
    })),
    ...getDayMeals(dayIndex).map((meal) => ({
      time: meal.time,
      order: 1,
      create: () => createMealItem(meal, dayIndex),
    })),
    ...TRAININGS.filter((training) => isToday(training.start)).map((training) => ({
      time: training.start - dayStart,
      order: 1,
      create: () => createAgendaEvent(
        training.start - dayStart,
        "agenda-training",
        t("agenda.training", { end: formatClock(training.end - dayStart) }),
      ),
    })),
    ...FASTS.filter((fast) => isToday(fast.start)).map((fast) => ({
      time: fast.start - dayStart,
      order: 2,
      create: () => createAgendaEvent(fast.start - dayStart, "agenda-fast", t("agenda.fastStart")),
    })),
  ].sort((a, b) => a.time - b.time || a.order - b.order);

  const hourDetails = Array.from({ length: 24 }, (_, hour) => {
    const position = dayStart + hour;
    const isTraining = TRAININGS.some((training) => training.start < position + 1 && training.end > position);
    const hourEvents = events.filter((event) => Math.floor(event.time) === hour);
    return {
      isTraining,
      hourEvents,
      isFast: getStatus(position + 0.5).isFasting,
      isEmpty: !isTraining && hourEvents.length === 0,
    };
  });

  const hours = createElement("ol", "hours");
  for (let hour = fromHour; hour <= toHour; hour += 1) {
    const details = hourDetails[hour];
    let lastHour = hour;
    while (
      !showAllHours
      && details.isEmpty
      && lastHour < toHour
      && hourDetails[lastHour + 1].isEmpty
      && hourDetails[lastHour + 1].isFast === details.isFast
    ) {
      lastHour += 1;
    }
    hours.append(createHourRow(dayStart, hour, lastHour, details));
    hour = lastHour;
  }
  return hours;
}

/**
 * Creates one hour row, or one shortened row for several empty hours.
 * @param {number} dayStart Week position of the start of the day.
 * @param {number} firstHour First hour of the row.
 * @param {number} lastHour Last hour of the row.
 * @param {{isFast: boolean, isTraining: boolean, hourEvents: Array<{create: function(): HTMLElement}>}} details Hour content.
 * @returns {HTMLLIElement} The row.
 */
function createHourRow(dayStart, firstHour, lastHour, details) {
  const isGap = lastHour > firstHour;

  const row = createElement("li", isGap ? "hour-row hour-gap" : "hour-row");
  row.dataset.firstPosition = String(dayStart + firstHour);
  row.dataset.lastPosition = String(dayStart + lastHour);
  row.classList.toggle("is-fast", details.isFast);
  row.classList.toggle("is-training", details.isTraining);

  const content = createElement("div", "hour-events");
  if (isGap) {
    content.textContent = `${firstHour}-${lastHour}`;
  } else {
    content.append(...details.hourEvents.map((event) => event.create()));
  }

  row.append(createElement("span", "hour-label", isGap ? "⋮" : String(firstHour)), content);
  return row;
}

/** Renders the day buttons of the Diet view and the selected day. */
function renderDietDay() {
  const picker = document.getElementById("diet-day-picker");
  picker.replaceChildren(...t("days").map((name, index) => {
    const button = createElement("button", "control", name);
    button.type = "button";
    button.setAttribute("aria-pressed", String(index === selectedDietDay));
    button.addEventListener("click", () => {
      selectedDietDay = index;
      renderDietDay();
    });
    return button;
  }));
  document.getElementById("diet-days").replaceChildren(createDietDay(selectedDietDay));
}

/**
 * Creates the meal plan card for one day.
 * @param {number} dayIndex Day of the week, where 0 is Monday.
 * @returns {HTMLElement} The day card.
 */
function createDietDay(dayIndex) {
  const head = createElement("div", "diet-day-head");
  head.append(
    createElement("h3", "", t("daysLong")[dayIndex]),
    createElement("span", "diet-day-kcal", formatMacros(getDayTotals(dayIndex))),
  );

  const card = createElement("article", "diet-day");
  card.append(head, createAgenda(dayIndex));
  return card;
}

/**
 * Creates one row of the period list.
 * @param {{isFast: boolean, start: number, end: number}} period The period to show.
 * @returns {HTMLLIElement} The list row.
 */
function createPeriodRow(period) {
  const row = createElement(period.isFast ? "div" : "summary", period.isFast ? "period is-fast" : "period period-summary");

  const kind = document.createElement("span");
  kind.className = "period-kind";
  kind.textContent = t(period.isFast ? "period.fast" : "period.eat");

  const when = document.createElement("span");
  when.className = "period-when";
  when.textContent = `${formatPosition(period.start)} → ${formatPosition(period.end)}`;
  when.append(createElement("span", "period-now", t("now")));

  const note = document.createElement("span");
  note.className = "period-note";
  const training = TRAININGS.find(
    (session) => !period.isFast && session.start >= period.start && session.end <= period.end,
  );
  note.textContent = training ? t("period.training", { time: formatPosition(training.start) }) : "";

  row.append(kind, when, note);

  const item = createElement("li", "period-item");
  item.dataset.start = String(period.start);
  item.dataset.end = String(period.end);
  if (period.isFast) {
    item.append(row);
    return item;
  }

  row.append(createElement("span", "period-chevron", "▸"));
  const details = createElement("details", "period-details");
  details.append(row, createPeriodHours(period));
  item.append(details);
  return item;
}

/**
 * Creates the hour calendar of an eating period, one section for each day it touches.
 * The last hour is included, because the last meal is eaten when the next fast starts.
 * @param {{start: number, end: number}} period The eating period.
 * @returns {HTMLDivElement} The calendar.
 */
function createPeriodHours(period) {
  const firstDay = Math.floor(period.start / 24);
  const end = period.start + hoursUntil(period.start, period.end);
  const calendar = createElement("div", "period-hours");

  for (let day = firstDay; day * 24 < end; day += 1) {
    const dayIndex = day % 7;
    const fromHour = Math.max(Math.floor(period.start - day * 24), 0);
    const toHour = Math.min(Math.floor(end - day * 24), 23);
    calendar.append(
      createElement("h3", "period-day", t("daysLong")[dayIndex]),
      createAgenda(dayIndex, fromHour, toHour),
    );
  }
  return calendar;
}

/** Renders the fasting and eating periods of the week. */
function renderPeriods() {
  document.getElementById("periods").replaceChildren(...getPeriods().map(createPeriodRow));
}

/**
 * Creates one shopping option button.
 * @param {string} label Button text.
 * @param {boolean} isSelected Whether the option is active.
 * @param {function(): void} select Applies the option.
 * @returns {HTMLButtonElement} The button.
 */
function createShoppingOption(label, isSelected, select) {
  const button = createElement("button", "control", label);
  button.type = "button";
  button.setAttribute("aria-pressed", String(isSelected));
  button.addEventListener("click", () => {
    select();
    renderShoppingOptions();
    renderShoppingList();
  });
  return button;
}

/** Renders the option buttons of the shopping list. */
function renderShoppingOptions() {
  document.getElementById("shopping-days").replaceChildren(...SHOPPING_DAY_OPTIONS.map((days) => {
    const label = days === 1 ? t("shopping.oneDayOption") : t("shopping.daysOption", { days: String(days) });
    return createShoppingOption(label, days === shoppingDays, () => { shoppingDays = days; });
  }));
  document.getElementById("shopping-layout").replaceChildren(...SHOPPING_LAYOUTS.map((layout) =>
    createShoppingOption(t(`shopping.layout.${layout}`), layout === shoppingLayout, () => { shoppingLayout = layout; })));
  document.getElementById("shopping-sort").replaceChildren(...SHOPPING_SORTS.map((sort) =>
    createShoppingOption(t(`shopping.sort.${sort}`), sort === shoppingSort, () => { shoppingSort = sort; })));
  document.getElementById("shopping-basket-filter").replaceChildren(
    createShoppingOption(t("shopping.basketShow"), !hideCheckedShoppingItems, () => { hideCheckedShoppingItems = false; }),
    createShoppingOption(t("shopping.basketHide"), hideCheckedShoppingItems, () => { hideCheckedShoppingItems = true; }),
  );
  document.getElementById("shopping-ready-made").replaceChildren(
    createShoppingOption(t("shopping.readyMadeBuy"), !useReplacements, () => { useReplacements = false; }),
    createShoppingOption(t("shopping.readyMadeReplace"), useReplacements, () => { useReplacements = true; }),
  );
}

/**
 * Renders the choice between the planned meal and its alternative for every such meal in the shopping period.
 * @param {Array<{key: string, day: number, time: number, mealId: string, alternativeMealId: string}>} alternatives
 * The planned meals that have an alternative meal.
 */
function renderShoppingAlternatives(alternatives) {
  document.getElementById("shopping-alternatives").hidden = alternatives.length === 0;
  document.getElementById("shopping-alternatives-list").replaceChildren(...alternatives.map((slot) => {
    const options = createElement("div", "shopping-days");
    options.append(
      createShoppingOption(localize(getMeal(slot.mealId).name), !chosenAlternatives.has(slot.key), () => {
        chosenAlternatives.delete(slot.key);
      }),
      createShoppingOption(localize(getMeal(slot.alternativeMealId).name), chosenAlternatives.has(slot.key), () => {
        chosenAlternatives.add(slot.key);
      }),
    );
    const row = createElement("div", "shopping-alternative");
    row.append(createElement("p", "shopping-alternative-time", `${t("days")[slot.day]} ${formatClock(slot.time)}`), options);
    return row;
  }));
}

/**
 * Sorts shopping items by the selected order.
 * @param {Array<{name: string}>} items The items in default order.
 * @returns {Array<{name: string}>} The sorted items.
 */
function sortShoppingItems(items) {
  if (shoppingSort === "default") {
    return items;
  }
  const direction = shoppingSort === "ascending" ? 1 : -1;
  const language = document.documentElement.lang;
  return [...items].sort((a, b) => direction * a.name.localeCompare(b.name, language));
}

/**
 * Arranges shopping list amounts for the selected layout and order.
 * @param {Record<string, number>} amounts Total amount of each ingredient.
 * @param {string[]} unmeasured Ids of spices and herbs that are listed without an amount.
 * @returns {Array<{category: string | null, items: Array<{id: string, name: string, amount: string}>}>}
 * One group per category with items, or a single group without a category in the flat layout.
 */
function groupShoppingItems(amounts, unmeasured) {
  const createItems = (ids) => sortShoppingItems(
    ids.map((id) => ({
      id,
      name: localize(getIngredient(id).name),
      amount: amounts[id] ? formatAmount(id, amounts[id]) : "",
    })),
  );
  const ids = getIngredients()
    .map((ingredient) => ingredient.id)
    .filter((id) => (amounts[id] || unmeasured.includes(id)) && !(hideCheckedShoppingItems && checkedShoppingItems.has(id)));

  const groups = shoppingLayout === "flat"
    ? [{ category: null, items: createItems(ids) }]
    : CATEGORIES.map((category) => ({
      category,
      items: createItems(ids.filter((id) => getIngredient(id).category === category)),
    }));
  return groups.filter((group) => group.items.length > 0);
}

/**
 * Creates one tickable shopping list row.
 * @param {{id: string, name: string, amount: string}} item The product and its amount.
 * @returns {HTMLLIElement} The list row.
 */
function createShoppingItem(item) {
  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.dataset.id = item.id;
  checkbox.checked = checkedShoppingItems.has(item.id);
  checkbox.addEventListener("change", () => {
    if (checkbox.checked) {
      checkedShoppingItems.add(item.id);
    } else {
      checkedShoppingItems.delete(item.id);
    }
    renderShoppingList();
  });

  const label = createElement("label", "shopping-item");
  label.append(
    checkbox,
    createElement("span", "shopping-name", item.name),
    createElement("span", "shopping-amount", item.amount),
  );

  const row = document.createElement("li");
  row.append(label);
  return row;
}

/** Renders the shopping list for the selected number of days, starting now. */
function renderShoppingList() {
  const position = weekPosition(new Date());
  const { mealCount, amounts, unmeasured, alternatives } = getShoppingList(
    position,
    shoppingDays,
    { useReplacements, chosenAlternatives },
  );
  const groups = groupShoppingItems(amounts, unmeasured);
  renderShoppingAlternatives(alternatives);

  document.getElementById("shopping-summary").textContent = t("shopping.summary", {
    from: formatPosition(position),
    to: formatPosition((position + shoppingDays * 24) % HOURS_PER_WEEK),
    meals: String(mealCount),
  });

  const products = [...Object.keys(amounts), ...unmeasured];
  const inBasket = products.filter((id) => checkedShoppingItems.has(id)).length;
  document.getElementById("shopping-basket").textContent = products.length > 0 && groups.length === 0
    ? t("shopping.basketDone")
    : t("shopping.basketCount", { count: String(inBasket), total: String(products.length) });

  const container = document.getElementById("shopping-list");
  container.classList.toggle("is-flat", shoppingLayout === "flat");
  container.replaceChildren(...groups.map((group) => {
    const list = createElement("ul", "shopping-items");
    list.append(...group.items.map(createShoppingItem));

    const section = createElement("section", "shopping-group");
    if (group.category) {
      section.append(createElement("h3", "", t(`category.${group.category}`)));
    }
    section.append(list);
    return section;
  }));
}

/**
 * Ticks or unticks every item on the shopping list.
 * @param {boolean} checked The new state.
 */
function setAllShoppingItems(checked) {
  if (checked) {
    for (const checkbox of document.querySelectorAll("#shopping-list input[type='checkbox']")) {
      checkedShoppingItems.add(checkbox.dataset.id);
    }
  } else {
    checkedShoppingItems.clear();
  }
  renderShoppingList();
}

/** Copies the shopping list as plain text. */
async function copyShoppingList() {
  const { amounts, unmeasured } = getShoppingList(
    weekPosition(new Date()),
    shoppingDays,
    { useReplacements, chosenAlternatives },
  );
  const text = groupShoppingItems(amounts, unmeasured)
    .map((group) => [
      ...(group.category ? [t(`category.${group.category}`)] : []),
      ...group.items.map((item) => (item.amount ? `- ${item.name}: ${item.amount}` : `- ${item.name}`)),
    ].join("\n"))
    .join("\n\n");

  const button = document.getElementById("shopping-copy");
  try {
    await navigator.clipboard.writeText(text);
    button.textContent = t("shopping.copied");
  } catch {
    button.textContent = t("shopping.copyFailed");
  }
  setTimeout(() => { button.textContent = t("shopping.copy"); }, COPY_MESSAGE_MS);
}

/** Renders the timelines, period list and weekly meal plan. */
function renderContent() {
  for (const container of document.querySelectorAll("[data-week-bar]")) {
    container.replaceChildren(createWeekTimeline());
  }
  renderPeriods();
  renderDietDay();
  document.getElementById("diet-week-total").textContent = t("diet.weekTotal", { macros: formatMacros(getWeekTotals()) });
  document.getElementById("diet-forecast").textContent = formatForecast(getWeekTotals().kcal, getMaintenanceKcal());
  renderedTodayIndex = null;
}

/**
 * Marks the current day and time on the timelines and in the meal plan.
 * @param {number} position Hours since Monday 00:00.
 * @param {number | null} nextMealPosition Week position of the next meal, or null without meals.
 */
function renderNowMarkers(position, nextMealPosition) {
  const dayIndex = Math.floor(position / 24);
  const percent = (position / HOURS_PER_WEEK) * 100;

  for (const line of document.querySelectorAll(".now-line")) {
    line.style.left = `${percent}%`;
  }
  for (const labels of document.querySelectorAll(".day-labels")) {
    [...labels.children].forEach((label, index) => label.classList.toggle("is-today", index === dayIndex));
  }
  if (dayIndex !== renderedTodayIndex) {
    document.getElementById("today-meals").replaceChildren(createDietDay(dayIndex));
    renderedTodayIndex = dayIndex;
  }
  for (const item of document.querySelectorAll("#today-meals .meal-item")) {
    const mealPosition = Number(item.dataset.position);
    item.classList.toggle("is-past", mealPosition <= position);
    item.classList.toggle("is-next", mealPosition === nextMealPosition);
  }
  for (const item of document.querySelectorAll(".period-item")) {
    const start = Number(item.dataset.start);
    item.classList.toggle("is-current", hoursUntil(start, position) < hoursUntil(start, Number(item.dataset.end)));
  }
  for (const row of document.querySelectorAll(".hour-row")) {
    const currentHour = Math.floor(position);
    row.classList.toggle(
      "is-now",
      currentHour >= Number(row.dataset.firstPosition) && currentHour <= Number(row.dataset.lastPosition),
    );
  }
}

/**
 * Updates one countdown card.
 * @param {string} id Countdown name used in the element ids.
 * @param {string} labelKey Translation key of the label.
 * @param {number | null} hours Remaining time in hours, or null when nothing is planned.
 * @param {string} detail Text under the countdown.
 */
function renderTimer(id, labelKey, hours, detail) {
  document.getElementById(`timer-${id}-label`).textContent = t(labelKey);
  document.getElementById(`timer-${id}`).textContent = hours === null ? "-" : formatCountdown(hours);
  document.getElementById(`timer-${id}-detail`).textContent = detail;
}

/** Updates the status panel, countdowns and current time markers. */
function renderNow() {
  const position = weekPosition(new Date());
  const status = getStatus(position);
  const training = getNextTraining(position);
  const nextMeal = getNextMeal(position);

  const hasFasts = status.changeAt !== null;

  document.getElementById("status").classList.toggle("is-fasting", status.isFasting);
  document.getElementById("status-state").textContent = t(
    !hasFasts ? "status.noDiet" : status.isFasting ? "status.fasting" : "status.eating",
  );
  document.getElementById("status-progress").style.width = `${status.progress * 100}%`;

  renderTimer(
    "fast",
    status.isFasting ? "timer.fastEnds" : "timer.nextFast",
    status.hoursToChange,
    hasFasts ? formatPosition(status.changeAt) : t("timer.noFast"),
  );
  renderTimer(
    "meal",
    "timer.nextMeal",
    nextMeal ? hoursUntil(position, nextMeal.position) : null,
    nextMeal
      ? `${formatPosition(nextMeal.position)}: ${localize(getMeal(nextMeal.mealId).name)}`
      : t("timer.noMeal"),
  );
  renderTimer(
    "training",
    "timer.nextTraining",
    training ? hoursUntil(position, training.start) : null,
    training ? formatPosition(training.start) : t("timer.noTraining"),
  );
  renderNowMarkers(position, nextMeal?.position ?? null);
}

/** Marks the theme, language and colour set in use in the settings menu. */
function renderSettings() {
  const theme = getTheme();
  for (const button of document.querySelectorAll("[data-theme-option]")) {
    button.setAttribute("aria-pressed", String(button.dataset.themeOption === theme));
  }
  const language = getLanguage();
  for (const button of document.querySelectorAll("[data-language-option]")) {
    button.setAttribute("aria-pressed", String(button.dataset.languageOption === language));
  }
  const palette = getPalette();
  for (const button of document.querySelectorAll(".palette-option")) {
    button.setAttribute("aria-pressed", String(button.dataset.palette === palette));
    button.title = button.getAttribute("aria-label") ?? "";
  }
  document.getElementById("palette-name").textContent = t(`palette.${palette}`);
}

/**
 * Opens or closes the settings menu in the header.
 * @param {boolean} open Whether the menu should be open.
 */
function setSettingsOpen(open) {
  document.getElementById("settings-menu").hidden = !open;
  document.getElementById("settings-toggle").setAttribute("aria-expanded", String(open));
}

/** Renders everything that depends on the language. */
function renderTranslated() {
  applyTranslations();
  renderContent();
  renderShoppingOptions();
  renderShoppingList();
  renderHoursToggles();
  renderDietSource();
  renderDietEditor();
  renderMeasurements();
  renderExercises();
  renderWorkouts();
  renderMaxes();
  renderTrainingSchedule();
  renderSetTimer();
  renderNow();
  renderSettings();
}

/**
 * Opens the Diet view on the day of the next meal, with its recipe expanded and scrolled into view.
 * @param {MouseEvent} event The click on the next meal card.
 */
function openNextMeal(event) {
  event.preventDefault();
  const nextMeal = getNextMeal(weekPosition(new Date()));
  if (!nextMeal) {
    location.hash = "diet";
    return;
  }
  const { position } = nextMeal;
  selectedDietDay = Math.floor(position / 24);
  renderDietDay();
  location.hash = "diet";
  showCurrentView();

  const item = document.querySelector(`#diet-days .meal-item[data-position="${position}"]`);
  if (item) {
    item.querySelector("details").open = true;
    item.scrollIntoView({ block: "start", behavior: "smooth" });
  }
}

/** Shows the view named in the address and marks its menu item. */
function showCurrentView() {
  const requested = location.hash.slice(1);
  const views = [...document.querySelectorAll("[data-view]")];
  const current = views.some((view) => view.dataset.view === requested) ? requested : DEFAULT_VIEW;

  for (const view of views) {
    view.hidden = view.dataset.view !== current;
  }
  for (const link of document.querySelectorAll("[data-view-link]")) {
    if (link.dataset.viewLink === current) {
      link.setAttribute("aria-current", "page");
    } else {
      link.removeAttribute("aria-current");
    }
  }
  if (current === "shopping") {
    renderShoppingList();
  }
  if (current === "diet-edit") {
    openDietEditor();
  }
}

await initI18n();
applyTranslations();
await ensureSignedIn();
initSignOut();
try {
  await loadDiet();
} finally {
  hideLoadingScreen();
}
initDietTransfer(() => {
  checkedShoppingItems.clear();
  renderContent();
  renderShoppingList();
  renderNow();
});
initDietEditor();
document.getElementById("diet-edit").addEventListener("click", () => {
  location.hash = "diet-edit";
});
initMeasurements();
initSetTimer();
initTabs("training", "timer");
initTabs("measurements", "entries");
initTrainingSchedule(() => {
  renderContent();
  renderNow();
});
onExercisesChanged(() => {
  renderWorkouts();
  refreshMaxes();
});
onMaxesChanged(renderWorkouts);
onWorkoutSaved(() => loadMaxes().catch(() => {}));
initExercises();
initWorkouts();
initMaxes();
initTrainingTransfer(() => Promise.all([loadExercises(), loadWorkouts(), loadTrainingSchedule(), loadMaxes()]));
renderTranslated();
showCurrentView();

window.addEventListener("hashchange", () => {
  showCurrentView();
  // Body weight for bodyweight maxes comes from measurements, which may have changed in the meantime.
  if (location.hash === "#training") {
    loadMaxes().catch(() => {});
  }
});
document.getElementById("settings-toggle").addEventListener("click", () => {
  setSettingsOpen(document.getElementById("settings-menu").hidden);
});
// A click outside the menu or Escape closes it; choices inside it leave it open.
document.addEventListener("click", (event) => {
  if (!event.target.closest(".settings")) {
    setSettingsOpen(false);
  }
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !document.getElementById("settings-menu").hidden) {
    setSettingsOpen(false);
    document.getElementById("settings-toggle").focus();
  }
});
for (const button of document.querySelectorAll("[data-theme-option]")) {
  button.addEventListener("click", () => {
    setTheme(button.dataset.themeOption);
    renderSettings();
  });
}
for (const button of document.querySelectorAll("[data-language-option]")) {
  button.addEventListener("click", async () => {
    if (button.dataset.languageOption !== getLanguage()) {
      await setLanguage(button.dataset.languageOption);
      renderTranslated();
    }
  });
}
for (const button of document.querySelectorAll(".palette-option")) {
  button.addEventListener("click", () => {
    setPalette(button.dataset.palette);
    renderSettings();
  });
}
document.getElementById("timer-meal-card").addEventListener("click", openNextMeal);
document.getElementById("shopping-copy").addEventListener("click", copyShoppingList);
document.getElementById("shopping-check-all").addEventListener("click", () => setAllShoppingItems(true));
document.getElementById("shopping-uncheck-all").addEventListener("click", () => setAllShoppingItems(false));
document.getElementById("shopping-print").addEventListener("click", () => window.print());
for (const button of document.querySelectorAll("[data-hours-toggle]")) {
  button.addEventListener("click", toggleAllHours);
}
setInterval(renderNow, REFRESH_INTERVAL_MS);
