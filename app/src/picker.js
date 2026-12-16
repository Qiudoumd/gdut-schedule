import { PERIOD_TIMES, localDateKey, parseDateKey } from "./schedule.js";
import { PICKER_WEEKDAYS, $, elements, openDialog, closeDialog, formatDate, state } from "./app-core.js";
import {
  CAMPUS_OPTIONS,
  WEEKDAY_CHOICE_OPTIONS,
  buildingOptionsForCampus,
} from "./phase4.js";

let activePicker = null;

export function periodPickerOptions() {
  return PERIOD_TIMES.map(({ period, start, end }) => ({
    value: String(period),
    label: `第${period}节 · ${start}-${end}`,
  }));
}

export function pickerTriggerFor(input) {
  return [...document.querySelectorAll("[data-picker-target]")].find(
    (trigger) => trigger.dataset.pickerTarget === input.id,
  );
}

export function formatPickerDate(date) {
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日 · ${PICKER_WEEKDAYS[date.getDay()]}`;
}

export function syncPickerTrigger(input) {
  const trigger = pickerTriggerFor(input);
  if (!trigger) return;
  const label = trigger.querySelector(".picker-trigger-value");
  if (!label) return;
  const kind = trigger.dataset.pickerKind;
  let display = "";
  if (kind === "date") {
    const date = parseDateKey(input.value);
    display = date ? formatPickerDate(date) : "选择日期";
  } else if (kind === "time") {
    display = /^\d{2}:\d{2}$/.test(input.value) ? input.value : "选择时间";
  } else if (kind === "choice") {
    const source = trigger.dataset.pickerSource || "";
    if (source === "courses") {
      display = input.value || "不关联具体课程";
    } else if (source === "campuses") {
      display = CAMPUS_OPTIONS.find((item) => item.value === input.value)?.label || "选择校区";
    } else if (source === "buildings") {
      const campusVal = document.getElementById("room-campus-input")?.value || "1";
      display =
        buildingOptionsForCampus(campusVal).find((item) => item.value === input.value)?.label ||
        "选择教学楼";
    } else if (source === "weeks") {
      display = input.value ? `第 ${input.value} 周` : "选择周次";
    } else if (source === "weekdays") {
      display =
        WEEKDAY_CHOICE_OPTIONS.find((item) => item.value === input.value)?.label || "选择星期";
    } else {
      const option = periodPickerOptions().find(
        (item) => item.value === input.value,
      );
      display = option?.label || "选择节次";
    }
  }
  label.textContent = display;
  trigger.classList.toggle("is-empty", !input.value);
}

export function syncAllPickerTriggers() {
  for (const trigger of document.querySelectorAll("[data-picker-target]")) {
    const input = document.getElementById(trigger.dataset.pickerTarget);
    if (input) syncPickerTrigger(input);
  }
}

export function setPickerInputValue(input, value, { dispatch = true } = {}) {
  input.value = String(value || "");
  syncPickerTrigger(input);
  if (dispatch) input.dispatchEvent(new Event("change", { bubbles: true }));
}

export function setSegmentedValue(input, value) {
  input.value = String(value);
  const segmented = document.querySelector(
    `[data-segmented-target="${input.id}"]`,
  );
  if (!segmented) return;
  for (const button of segmented.querySelectorAll("[data-segmented-value]")) {
    const selected = button.dataset.segmentedValue === input.value;
    button.classList.toggle("is-selected", selected);
    button.setAttribute("aria-pressed", String(selected));
  }
}

export function parseClock(value, fallback = "09:00") {
  const match = String(value || "").match(/^(\d{1,2}):(\d{2})$/);
  const source = match
    ? { hour: Number(match[1]), minute: Number(match[2]) }
    : (() => {
        const fallbackMatch = String(fallback).match(/^(\d{1,2}):(\d{2})$/);
        return {
          hour: Number(fallbackMatch?.[1] || 9),
          minute: Number(fallbackMatch?.[2] || 0),
        };
      })();
  return {
    hour: Math.max(0, Math.min(23, source.hour)),
    minute: Math.max(0, Math.min(59, source.minute)),
  };
}

export function pickerMinimumDate(trigger) {
  let minimum = null;
  if (trigger.dataset.minToday === "true") {
    const now = new Date();
    minimum = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }
  if (trigger.dataset.minTarget) {
    const targetDate = parseDateKey(
      document.getElementById(trigger.dataset.minTarget)?.value,
    );
    if (targetDate && (!minimum || targetDate > minimum)) minimum = targetDate;
  }
  return minimum;
}

export function showPickerPanel(panel) {
  for (const candidate of [
    elements.pickerDatePanel,
    elements.pickerTimePanel,
    elements.pickerChoicePanel,
  ]) {
    candidate.classList.toggle("hidden", candidate !== panel);
  }
}

const SVG_NS = "http://www.w3.org/2000/svg";

function ensureCalendarPool() {
  const grid = elements.calendarGrid;
  if (grid.dataset.built === "1") return;
  const fragment = document.createDocumentFragment();
  for (let i = 0; i < 6; i += 1) {
    const blank = document.createElement("span");
    blank.className = "calendar-blank";
    blank.setAttribute("aria-hidden", "true");
    fragment.append(blank);
  }
  for (let day = 1; day <= 31; day += 1) {
    const button = document.createElement("button");
    button.className = "calendar-day";
    button.type = "button";
    button.dataset.calendarDay = String(day);
    button.textContent = String(day);
    fragment.append(button);
  }
  grid.replaceChildren(fragment);
  grid.dataset.built = "1";
}

let lastCalendarMonthKey = "";
let lastSelectedCalendarBtn = null;

export function renderPickerCalendar() {
  if (!activePicker?.selectedDate) return;
  const { viewYear, viewMonth, selectedDate, minimumDate } = activePicker;
  const todayKey = localDateKey(new Date());
  const selectedKey = localDateKey(selectedDate);
  const minKey = minimumDate ? localDateKey(minimumDate) : "";
  const monthKey = `${viewYear}-${viewMonth}|${todayKey}|${minKey}`;
  ensureCalendarPool();
  const children = elements.calendarGrid.children;
  if (monthKey !== lastCalendarMonthKey) {
    lastCalendarMonthKey = monthKey;
    elements.calendarMonth.textContent = `${viewYear}年 ${viewMonth + 1}月`;
    const first = new Date(viewYear, viewMonth, 1);
    const leading = (first.getDay() + 6) % 7;
    const days = new Date(viewYear, viewMonth + 1, 0).getDate();
    for (let i = 0; i < 6; i += 1) {
      children[i].classList.toggle("hidden", i >= leading);
    }
    for (let day = 1; day <= 31; day += 1) {
      const button = children[6 + day - 1];
      if (day > days) {
        button.classList.add("hidden");
        continue;
      }
      button.classList.remove("hidden");
      const date = new Date(viewYear, viewMonth, day);
      const dateKey = localDateKey(date);
      const disabled = Boolean(minimumDate && date < minimumDate);
      button.classList.toggle("is-today", dateKey === todayKey);
      button.disabled = disabled;
      button.setAttribute("aria-label", formatPickerDate(date));
    }
  }
  const nextSelected =
    selectedDate.getFullYear() === viewYear && selectedDate.getMonth() === viewMonth
      ? children[6 + selectedDate.getDate() - 1]
      : null;
  if (lastSelectedCalendarBtn && lastSelectedCalendarBtn !== nextSelected) {
    lastSelectedCalendarBtn.classList.remove("is-selected");
    lastSelectedCalendarBtn.setAttribute("aria-pressed", "false");
  }
  if (nextSelected) {
    nextSelected.classList.add("is-selected");
    nextSelected.setAttribute("aria-pressed", "true");
  }
  lastSelectedCalendarBtn = nextSelected;
  elements.pickerSummary.textContent = formatPickerDate(selectedDate);
}

function ensureTimeWheelBuilt() {
  if (elements.hourStrip.dataset.built !== "1") {
    elements.hourStrip.innerHTML = Array.from({ length: 24 }, (_, value) => {
      return `<button class="time-choice" data-time-hour="${value}" type="button" aria-pressed="false">${String(value).padStart(2, "0")}</button>`;
    }).join("");
    elements.hourStrip.dataset.built = "1";
  }
  if (elements.minuteStrip.dataset.built !== "1") {
    elements.minuteStrip.innerHTML = Array.from({ length: 60 }, (_, value) => {
      return `<button class="time-choice" data-time-minute="${value}" type="button" aria-pressed="false">${String(value).padStart(2, "0")}</button>`;
    }).join("");
    elements.minuteStrip.dataset.built = "1";
  }
}

let lastSelectedHourBtn = null;
let lastSelectedMinuteBtn = null;

export function renderPickerTime() {
  const scroll = arguments[0]?.scroll !== false;
  if (!activePicker) return;
  const { hour, minute } = activePicker;
  const clockText = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
  elements.timePickerPreview.textContent = clockText;
  elements.pickerSummary.textContent = "滑动滚轮或点选上方常用时间";
  const quickChips = document.getElementById("time-quick-chips");
  if (quickChips) {
    for (const chip of quickChips.querySelectorAll("[data-quick-time]")) {
      chip.classList.toggle("is-selected", chip.dataset.quickTime === clockText);
    }
  }
  ensureTimeWheelBuilt();
  const nextHourBtn = elements.hourStrip.children[hour] || null;
  if (lastSelectedHourBtn && lastSelectedHourBtn !== nextHourBtn) {
    lastSelectedHourBtn.classList.remove("is-selected");
    lastSelectedHourBtn.setAttribute("aria-pressed", "false");
  }
  if (nextHourBtn) {
    nextHourBtn.classList.add("is-selected");
    nextHourBtn.setAttribute("aria-pressed", "true");
  }
  lastSelectedHourBtn = nextHourBtn;

  const nextMinuteBtn = elements.minuteStrip.children[minute] || null;
  if (lastSelectedMinuteBtn && lastSelectedMinuteBtn !== nextMinuteBtn) {
    lastSelectedMinuteBtn.classList.remove("is-selected");
    lastSelectedMinuteBtn.setAttribute("aria-pressed", "false");
  }
  if (nextMinuteBtn) {
    nextMinuteBtn.classList.add("is-selected");
    nextMinuteBtn.setAttribute("aria-pressed", "true");
  }
  lastSelectedMinuteBtn = nextMinuteBtn;

  if (scroll) {
    elements.hourStrip.scrollTop = hour * 40;
    elements.minuteStrip.scrollTop = minute * 40;
  }
}

function createChoiceButton() {
  const button = document.createElement("button");
  button.className = "picker-choice";
  button.type = "button";
  const label = document.createElement("span");
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("d", "m5 12 4 4L19 6");
  svg.append(path);
  button.append(label, svg);
  return button;
}

export function renderPickerChoices() {
  if (!activePicker) return;
  const list = elements.pickerChoiceList;
  const options = activePicker.options;
  while (list.children.length < options.length) {
    list.append(createChoiceButton());
  }
  for (let i = 0; i < list.children.length; i += 1) {
    const button = list.children[i];
    if (i >= options.length) {
      button.classList.add("hidden");
      continue;
    }
    const option = options[i];
    const selected = option.value === activePicker.selectedValue;
    button.classList.remove("hidden");
    button.classList.toggle("is-selected", selected);
    button.dataset.pickerChoice = option.value;
    button.setAttribute("aria-pressed", String(selected));
    button.firstElementChild.textContent = option.label;
  }
  const selected = activePicker.options.find(
    (option) => option.value === activePicker.selectedValue,
  );
  elements.pickerSummary.textContent =
    selected?.label ||
    (activePicker.trigger?.dataset?.pickerSource === "courses"
      ? activePicker.options.length
        ? "请选择一门课程"
        : "暂无课表课程"
      : "请选择一个节次");
}

function coursePickerOptions() {
  const names = [...new Set((state.courses || []).map((c) => c.name).filter(Boolean))];
  return names.map((name) => ({ value: name, label: name }));
}

export function openPicker(trigger) {
  const input = document.getElementById(trigger.dataset.pickerTarget);
  if (!input) return;
  const kind = trigger.dataset.pickerKind;
  const allowClear = trigger.dataset.allowClear === "true";
  activePicker = {
    input,
    trigger,
    kind,
    allowClear,
    selectedDate: null,
    viewYear: 0,
    viewMonth: 0,
    minimumDate: null,
    hour: 9,
    minute: 0,
    options: [],
    selectedValue: "",
  };

  elements.pickerKicker.textContent =
    trigger.dataset.pickerKicker || "应用内选择";
  elements.pickerTitle.textContent =
    trigger.dataset.pickerTitle || "选择一个选项";
  elements.pickerError.textContent = "";
  const showClear = allowClear && Boolean(input.value);
  elements.pickerClear.classList.toggle("hidden", !showClear);
  elements.pickerActions.classList.toggle("has-clear", showClear);

  if (kind === "date") {
    activePicker.minimumDate = pickerMinimumDate(trigger);
    const fallback =
      activePicker.minimumDate ||
      new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate());
    let selected = parseDateKey(input.value) || fallback;
    if (activePicker.minimumDate && selected < activePicker.minimumDate) {
      selected = activePicker.minimumDate;
    }
    activePicker.selectedDate = selected;
    activePicker.viewYear = selected.getFullYear();
    activePicker.viewMonth = selected.getMonth();
    showPickerPanel(elements.pickerDatePanel);
    renderPickerCalendar();
  } else if (kind === "time") {
    const clock = parseClock(
      input.value,
      trigger.dataset.defaultTime || "09:00",
    );
    activePicker.hour = clock.hour;
    activePicker.minute = clock.minute;
    showPickerPanel(elements.pickerTimePanel);
    renderPickerTime({ scroll: false });
  } else {
    const source = trigger.dataset.pickerSource || "";
    const isCourses = source === "courses";
    if (isCourses) {
      activePicker.options = coursePickerOptions();
    } else if (source === "campuses") {
      activePicker.options = CAMPUS_OPTIONS;
    } else if (source === "buildings") {
      const campusVal = document.getElementById("room-campus-input")?.value || "1";
      activePicker.options = buildingOptionsForCampus(campusVal);
    } else if (source === "weeks") {
      activePicker.options = Array.from({ length: 22 }, (_, i) => ({
        value: String(i + 1),
        label: `第 ${i + 1} 周`,
      }));
    } else if (source === "weekdays") {
      activePicker.options = WEEKDAY_CHOICE_OPTIONS;
    } else {
      activePicker.options = periodPickerOptions();
    }
    activePicker.selectedValue = isCourses
      ? input.value || ""
      : input.value || activePicker.options[0]?.value || "";
    showPickerPanel(elements.pickerChoicePanel);
    renderPickerChoices();
  }

  const stacked = [
    ...document.querySelectorAll(".dialog-backdrop:not(.hidden)"),
  ].some((dialog) => dialog !== elements.pickerDialog);
  elements.pickerDialog.classList.toggle("is-stacked", stacked);
  const targetScrollHour = kind === "time" ? activePicker.hour * 40 : 0;
  const targetScrollMin = kind === "time" ? activePicker.minute * 40 : 0;
  openDialog(elements.pickerDialog);
  if (kind === "time") {
    elements.hourStrip.scrollTop = targetScrollHour;
    elements.minuteStrip.scrollTop = targetScrollMin;
  }
  window.setTimeout(() => {
    if (!elements.pickerDialog.classList.contains("hidden")) {
      elements.pickerTitle.focus({ preventScroll: true });
    }
  }, 410);
}

export function closePicker({ restoreFocus = true } = {}) {
  activePicker = null;
  if (!restoreFocus) {
    elements.pickerDialog?.blur?.();
  }
  closeDialog(elements.pickerDialog);
}

export function confirmPicker() {
  if (!activePicker) return;
  const picker = activePicker;
  if (picker.kind === "date") {
    if (!picker.selectedDate) return;
    setPickerInputValue(picker.input, localDateKey(picker.selectedDate));
  } else if (picker.kind === "time") {
    setPickerInputValue(
      picker.input,
      `${String(picker.hour).padStart(2, "0")}:${String(picker.minute).padStart(2, "0")}`,
    );
  } else {
    setPickerInputValue(picker.input, picker.selectedValue);
  }
  closePicker();
}

export function clearPickerValue() {
  if (!activePicker) return;
  const input = activePicker.input;
  setPickerInputValue(input, "");
  closePicker();
}


export function bindPickerEvents() {
  const prebuildPickers = () => {
    ensureCalendarPool();
    ensureTimeWheelBuilt();
    const list = elements.pickerChoiceList;
    if (list && list.children.length === 0) {
      const options = periodPickerOptions();
      const fragment = document.createDocumentFragment();
      for (const option of options) {
        const button = createChoiceButton();
        button.dataset.pickerChoice = option.value;
        button.firstElementChild.textContent = option.label;
        button.setAttribute("aria-pressed", "false");
        fragment.append(button);
      }
      list.append(fragment);
    }
  };
  if (typeof window.requestIdleCallback === "function") {
    window.requestIdleCallback(prebuildPickers, { timeout: 2500 });
  } else {
    window.setTimeout(prebuildPickers, 1500);
  }
  elements.calendarPrevious.addEventListener("click", () => {
    if (!activePicker) return;
    const date = new Date(activePicker.viewYear, activePicker.viewMonth - 1, 1);
    activePicker.viewYear = date.getFullYear();
    activePicker.viewMonth = date.getMonth();
    renderPickerCalendar();
  });
  elements.calendarNext.addEventListener("click", () => {
    if (!activePicker) return;
    const date = new Date(activePicker.viewYear, activePicker.viewMonth + 1, 1);
    activePicker.viewYear = date.getFullYear();
    activePicker.viewMonth = date.getMonth();
    renderPickerCalendar();
  });
  elements.calendarGrid.addEventListener("click", (event) => {
    const button = event.target.closest("[data-calendar-day]");
    if (!activePicker || !button || button.disabled) return;
    activePicker.selectedDate = new Date(
      activePicker.viewYear,
      activePicker.viewMonth,
      Number(button.dataset.calendarDay),
    );
    renderPickerCalendar();
  });
  elements.hourStrip.addEventListener("click", (event) => {
    const button = event.target.closest("[data-time-hour]");
    if (!activePicker || !button) return;
    activePicker.hour = Number(button.dataset.timeHour);
    renderPickerTime();
  });
  elements.minuteStrip.addEventListener("click", (event) => {
    const button = event.target.closest("[data-time-minute]");
    if (!activePicker || !button) return;
    activePicker.minute = Number(button.dataset.timeMinute);
    renderPickerTime();
  });
  const syncWheelSelection = (strip, max, key) => {
    let timer = 0;
    strip.addEventListener(
      "scroll",
      () => {
        if (!activePicker || activePicker.kind !== "time") return;
        window.clearTimeout(timer);
        timer = window.setTimeout(() => {
          if (!activePicker || activePicker.kind !== "time") return;
          const idx = Math.max(0, Math.min(max, Math.round(strip.scrollTop / 40)));
          if (activePicker[key] !== idx) {
            activePicker[key] = idx;
            renderPickerTime({ scroll: false });
          }
        }, 80);
      },
      { passive: true },
    );
  };
  syncWheelSelection(elements.hourStrip, 23, "hour");
  syncWheelSelection(elements.minuteStrip, 59, "minute");
  document.getElementById("time-quick-chips")?.addEventListener("click", (event) => {
    const chip = event.target.closest("[data-quick-time]");
    if (!activePicker || !chip) return;
    const clock = parseClock(chip.dataset.quickTime, "09:00");
    activePicker.hour = clock.hour;
    activePicker.minute = clock.minute;
    renderPickerTime();
  });
  elements.pickerChoiceList.addEventListener("click", (event) => {
    const button = event.target.closest("[data-picker-choice]");
    if (!activePicker || !button) return;
    activePicker.selectedValue = button.dataset.pickerChoice;
    renderPickerChoices();
  });
  elements.pickerConfirm.addEventListener("click", confirmPicker);
  elements.pickerClear.addEventListener("click", clearPickerValue);
  elements.pickerCancel.addEventListener("click", () => closePicker());
  $("#close-picker").addEventListener("click", () => closePicker());
  elements.pickerDialog.addEventListener("click", (event) => {
    if (event.target === elements.pickerDialog) closePicker();
  });
}
