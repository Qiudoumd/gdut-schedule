import {
  PERIOD_TIMES,
  academicWeekForDate,
  coursesForWeek,
  escapeHtml,
} from "./schedule.js";
import { EXAM_REMINDER_AFTER_START_MINUTES } from "./exams.js";
import {
  BACKGROUND_STORAGE_KEY,
  DEFAULT_BACKGROUND_SETTINGS,
  DEFAULT_REMINDER_SETTINGS,
  REMINDER_STORAGE_KEY,
  appActions,
  clampInteger,
  closeDialog,
  elements,
  formatDate,
  mondayForWeek,
  openDialog,
  state,
  toast,
} from "./app-core.js";
import { syncPickerTrigger } from "./picker.js";

const backgroundPreviewPointers = new Map();
let backgroundPreviewGesture = null;

export function normalizeReminderTime(value, fallback = "18:00") {
  const match = String(value || "").match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return fallback;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return fallback;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

export function normalizeReminderSettings(raw) {
  return {
    leadMinutes: clampInteger(
      raw?.leadMinutes,
      0,
      60,
      DEFAULT_REMINDER_SETTINGS.leadMinutes,
    ),
    examLeadMinutes: clampInteger(
      raw?.examLeadMinutes,
      0,
      60,
      DEFAULT_REMINDER_SETTINGS.examLeadMinutes,
    ),
    afterStartMinutes: clampInteger(
      raw?.afterStartMinutes,
      0,
      15,
      DEFAULT_REMINDER_SETTINGS.afterStartMinutes,
    ),
    dailyReminderTime: normalizeReminderTime(
      raw?.dailyReminderTime,
      DEFAULT_REMINDER_SETTINGS.dailyReminderTime,
    ),
    dailyDisplayMinutes: clampInteger(
      raw?.dailyDisplayMinutes,
      1,
      30,
      DEFAULT_REMINDER_SETTINGS.dailyDisplayMinutes,
    ),
  };
}

export function clampBackgroundOffset(value, scale) {
  const maxOffset = Math.max(0, (Number(scale) - 100) / 2);
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.min(maxOffset, Math.max(-maxOffset, number));
}

export function normalizeBackgroundSettings(raw) {
  const type = raw?.type === "image" || raw?.type === "video" ? raw.type : "default";
  const uri = type !== "default" ? String(raw?.uri || "") : "";
  const scale = clampInteger(
    raw?.scale,
    100,
    250,
    DEFAULT_BACKGROUND_SETTINGS.scale,
  );
  return {
    type: uri ? type : "default",
    uri,
    scale,
    offsetX: clampBackgroundOffset(raw?.offsetX, scale),
    offsetY: clampBackgroundOffset(raw?.offsetY, scale),
    uiOpacity: clampInteger(
      raw?.uiOpacity,
      0,
      100,
      DEFAULT_BACKGROUND_SETTINGS.uiOpacity,
    ),
    durationMs: Math.max(0, Number(raw?.durationMs) || 0),
    displayName: String(raw?.displayName || ""),
  };
}

export function loadCustomizationSettings() {
  try {
    const savedReminder = JSON.parse(
      localStorage.getItem(REMINDER_STORAGE_KEY) || "null",
    );
    state.reminderSettings = normalizeReminderSettings(savedReminder);
  } catch {
    state.reminderSettings = { ...DEFAULT_REMINDER_SETTINGS };
  }
  try {
    const savedBackground = JSON.parse(
      localStorage.getItem(BACKGROUND_STORAGE_KEY) || "null",
    );
    state.backgroundSettings = normalizeBackgroundSettings(savedBackground);
  } catch {
    state.backgroundSettings = { ...DEFAULT_BACKGROUND_SETTINGS };
  }
  renderReminderControls();
  applyBackgroundSettings();
}

export function saveReminderSettings() {
  try {
    localStorage.setItem(
      REMINDER_STORAGE_KEY,
      JSON.stringify(state.reminderSettings),
    );
  } catch {
    // Local storage can be unavailable in an embedded preview.
  }
  appActions.syncFocusSchedule();
  renderReminderControls();
}

export function syncRangeProgress(input) {
  if (!input) return;
  const min = Number(input.min);
  const max = Number(input.max);
  const value = Number(input.value);
  const safeMin = Number.isFinite(min) ? min : 0;
  const safeMax = Number.isFinite(max) ? max : 100;
  const safeValue = Number.isFinite(value) ? value : safeMin;
  const ratio = safeMax > safeMin ? (safeValue - safeMin) / (safeMax - safeMin) : 0;
  const clamped = Math.max(0, Math.min(1, ratio));
  const shell = input.closest(".range-slider-shell");
  if (shell) {
    shell.style.setProperty("--range-percent", `${(clamped * 100).toFixed(2)}%`);
  }
  const settingRow = input.closest(".range-setting");
  if (settingRow) {
    for (const btn of settingRow.querySelectorAll(".range-step-btn")) {
      const delta = Number(btn.dataset.rangeStep) || 0;
      btn.disabled =
        (delta < 0 && safeValue <= safeMin) ||
        (delta > 0 && safeValue >= safeMax);
    }
  }
}

export function renderReminderControls() {
  if (!elements.reminderSummary) return;
  const settings = state.reminderSettings;
  if (elements.courseLeadMinutes) {
    elements.courseLeadMinutes.value = String(settings.leadMinutes);
    syncRangeProgress(elements.courseLeadMinutes);
  }
  if (elements.examLeadMinutes) {
    elements.examLeadMinutes.value = String(settings.examLeadMinutes);
    syncRangeProgress(elements.examLeadMinutes);
  }
  if (elements.courseAfterStartMinutes) {
    elements.courseAfterStartMinutes.value = String(settings.afterStartMinutes);
    syncRangeProgress(elements.courseAfterStartMinutes);
  }
  if (elements.dailyReminderTime) {
    elements.dailyReminderTime.value = settings.dailyReminderTime;
    syncPickerTrigger(elements.dailyReminderTime);
  }
  if (elements.dailyReminderDuration) {
    elements.dailyReminderDuration.value = String(settings.dailyDisplayMinutes);
    syncRangeProgress(elements.dailyReminderDuration);
  }
  elements.courseLeadValue.textContent = `${settings.leadMinutes} 分钟`;
  elements.examLeadValue.textContent = `${settings.examLeadMinutes} 分钟`;
  elements.courseAfterStartValue.textContent = `${settings.afterStartMinutes} 分钟`;
  elements.dailyReminderDurationValue.textContent = `${settings.dailyDisplayMinutes} 分钟`;
  elements.reminderSummary.textContent = `上课前 ${settings.leadMinutes} 分钟提醒，上课后 ${settings.afterStartMinutes} 分钟收起；当天考试前 ${settings.examLeadMinutes} 分钟提醒，开考后 ${EXAM_REMINDER_AFTER_START_MINUTES} 分钟收起；每天 ${settings.dailyReminderTime} 生成次日课程提醒，并显示 ${settings.dailyDisplayMinutes} 分钟。`;
  if (elements.focusReminderSummary) {
    elements.focusReminderSummary.textContent = `上课前 ${settings.leadMinutes} 分钟提醒；当天考试前 ${settings.examLeadMinutes} 分钟及前一天同一时刻提醒，开考后 ${EXAM_REMINDER_AFTER_START_MINUTES} 分钟收起；每天 ${settings.dailyReminderTime} 提醒次日课程。`;
  }
}

export function createBackgroundMedia(type, uri, { preview = false } = {}) {
  const element = document.createElement(type === "video" ? "video" : "img");
  if (type === "video") {
    element.muted = true;
    element.defaultMuted = true;
    element.loop = true;
    element.autoplay = true;
    element.playsInline = true;
    element.preload = preview ? "metadata" : "auto";
    element.src = uri;
    element.addEventListener(
      "canplay",
      () => {
        element.play().catch(() => {});
      },
      { once: true },
    );
  } else {
    element.alt = "";
    element.src = uri;
  }
  return element;
}

export function applyGlassOpacity(value = state.backgroundSettings.uiOpacity) {
  const opacity = clampInteger(value, 0, 100, 70) / 100;
  const hasMedia =
    state.backgroundSettings.type === "image" ||
    state.backgroundSettings.type === "video";
  const layers = {
    "--glass-card-alpha": opacity,
    "--glass-control-alpha": opacity,
    "--glass-hero-alpha": opacity,
    "--glass-rail-alpha": opacity,
    "--glass-dock-alpha": opacity,
    "--glass-scrim-alpha": opacity,
    "--glass-blur-card": `${(opacity * 14).toFixed(1)}px`,
    "--glass-blur-control": `${(opacity * 10).toFixed(1)}px`,
    "--glass-blur-rail": `${(opacity * 12).toFixed(1)}px`,
    "--glass-blur-dock": `${(opacity * 14).toFixed(1)}px`,
    "--glass-blur-preview": `${(opacity * 4).toFixed(1)}px`,
  };
  for (const [name, value] of Object.entries(layers)) {
    document.body.style.setProperty(
      name,
      typeof value === "number" ? value.toFixed(2) : value,
    );
  }
  document.body.classList.toggle("is-fully-transparent-ui", hasMedia && opacity === 0);
  document.body.classList.toggle("is-low-opacity-ui", hasMedia && opacity <= 0.45);
}

export function applyBackgroundTransform(
  scale = state.backgroundSettings.scale,
  offsetX = state.backgroundSettings.offsetX,
  offsetY = state.backgroundSettings.offsetY,
) {
  const nextScale = clampInteger(scale, 100, 250, 100);
  const nextOffsetX = clampBackgroundOffset(offsetX, nextScale);
  const nextOffsetY = clampBackgroundOffset(offsetY, nextScale);
  state.backgroundSettings.scale = nextScale;
  state.backgroundSettings.offsetX = nextOffsetX;
  state.backgroundSettings.offsetY = nextOffsetY;

  const scaleValue = String(nextScale / 100);
  const offsetXValue = `${nextOffsetX.toFixed(2)}%`;
  const offsetYValue = `${nextOffsetY.toFixed(2)}%`;
  elements.appBackgroundMedia?.style.setProperty("--background-scale", scaleValue);
  elements.appBackgroundMedia?.style.setProperty(
    "--background-offset-x",
    offsetXValue,
  );
  elements.appBackgroundMedia?.style.setProperty(
    "--background-offset-y",
    offsetYValue,
  );
  elements.appBackgroundBlur?.style.setProperty("--background-scale", scaleValue);
  elements.appBackgroundBlur?.style.setProperty(
    "--background-offset-x",
    offsetXValue,
  );
  elements.appBackgroundBlur?.style.setProperty(
    "--background-offset-y",
    offsetYValue,
  );
  elements.backgroundPreview?.style.setProperty(
    "--preview-background-scale",
    scaleValue,
  );
  elements.backgroundPreview?.style.setProperty(
    "--preview-background-x",
    offsetXValue,
  );
  elements.backgroundPreview?.style.setProperty(
    "--preview-background-y",
    offsetYValue,
  );
  if (elements.backgroundScale) {
    elements.backgroundScale.value = String(nextScale);
    syncRangeProgress(elements.backgroundScale);
  }
  if (elements.backgroundScaleValue) {
    elements.backgroundScaleValue.textContent = `${nextScale}%`;
  }
}

export function syncBackgroundPreviewRatio() {
  if (!elements.backgroundPreview) return;
  const screenWidth = Number(window.screen?.width) || 0;
  const screenHeight = Number(window.screen?.height) || 0;
  const viewportWidth =
    Number(window.visualViewport?.width) || Number(window.innerWidth) || 0;
  const viewportHeight =
    Number(window.visualViewport?.height) || Number(window.innerHeight) || 0;
  const width = screenWidth > 0 ? screenWidth : viewportWidth;
  const height = screenHeight > 0 ? screenHeight : viewportHeight;
  if (!(width > 0 && height > 0)) return;
  const ratio = Math.min(1, Math.max(0.3, width / height));
  elements.backgroundPreview.style.setProperty(
    "--device-preview-aspect",
    String(ratio),
  );
  elements.backgroundPreview.dataset.deviceAspect = ratio.toFixed(4);
}

export function renderBackgroundPreview() {
  if (!elements.backgroundPreviewTimetable) return;
  const currentWeek = academicWeekForDate(new Date(), state.anchor) ?? state.anchor?.week;
  const week = Number(state.selectedWeek) || currentWeek || 1;
  const weekCourses = state.currentWeekCourses || [];
  const days = appActions.weekDayMetadata(week);
  const monday = mondayForWeek(week);
  const weekRange = monday
    ? `${formatDate(monday)} - ${formatDate(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6))}`
    : "登录后自动定位";

  elements.backgroundPreviewWeek.textContent = `第 ${week} 周`;
  elements.backgroundPreviewRange.textContent = weekRange;
  elements.backgroundPreviewCourseCount.textContent = `${
    week === currentWeek ? "当前周" : `第 ${week} 周`
  } · ${weekCourses.length} 门课程`;

  const availableWeeks = [
    ...new Set(state.courses.map((course) => Number(course.week)).filter(Boolean)),
  ].sort((left, right) => left - right);
  const weekChoices = availableWeeks.length ? availableWeeks : [week];
  const selectedIndex = Math.max(0, weekChoices.indexOf(week));
  const startIndex = Math.max(
    0,
    Math.min(selectedIndex - 2, weekChoices.length - 5),
  );
  elements.backgroundPreviewWeekStrip.innerHTML = weekChoices
    .slice(startIndex, startIndex + 5)
    .map(
      (item) =>
        `<span class="${item === week ? "active" : ""}">${item}周</span>`,
    )
    .join("");

  const heads = days
    .map(
      (day) =>
        `<span class="${day.isToday ? "is-today" : ""}"><b>周${day.day}</b><small>${day.shortDate}</small></span>`,
    )
    .join("");
  const timeRail = PERIOD_TIMES.map(
    ({ period, start }) =>
      `<span><b>${period}</b><small>${start.slice(0, 2)}:${start.slice(3)}</small></span>`,
  ).join("");
  const columns = days
    .map((dayInfo, index) => {
      const weekday = index + 1;
      const dayCourses = weekCourses.filter(
        (course) => Number(course.weekday) === weekday,
      );
      const cells = PERIOD_TIMES.map(
        ({ period }) =>
          `<span class="background-mini-cell" data-grid-row="${period}"></span>`,
      ).join("");
      const blocks = dayCourses
        .map((course) => {
          const startPeriod = Math.max(1, Number(course.startPeriod) || 1);
          const endPeriod = Math.max(
            startPeriod,
            Math.min(12, Number(course.endPeriod) || startPeriod),
          );
          const span = endPeriod - startPeriod + 1;
          const classes = [
            "background-mini-course",
            dayInfo.isToday ? "is-today" : "",
            appActions.isCoursePast(course, dayInfo.date) ? "is-past" : "",
            course.source === "custom" ? "is-custom" : "",
          ]
            .filter(Boolean)
            .join(" ");
          return `<span class="${classes}" data-grid-row="${startPeriod} / span ${span}"><b>${escapeHtml(course.name || "课程")}</b></span>`;
        })
        .join("");
      return `<div class="background-mini-day${dayInfo.isToday ? " is-today" : ""}">${cells}${blocks}</div>`;
    })
    .join("");

  elements.backgroundPreviewTimetable.innerHTML = `
    <div class="background-mini-grid-head">
      <span>节</span>
      <div>${heads}</div>
    </div>
    <div class="background-mini-grid-body">
      <div class="background-mini-time-rail">${timeRail}</div>
      <div class="background-mini-days">${columns}</div>
    </div>
  `;
  for (const node of elements.backgroundPreviewTimetable.querySelectorAll("[data-grid-row]")) {
    node.style.gridRow = node.dataset.gridRow;
  }
}

export function releaseVideoElement(video) {
  if (!video) return;
  try {
    video.pause();
    video.removeAttribute("src");
    video.load();
  } catch {}
}

export function applyBackgroundSettings() {
  const settings = state.backgroundSettings;
  const hasMedia = settings.type === "image" || settings.type === "video";
  document.body.classList.toggle("has-custom-background", hasMedia);
  applyGlassOpacity(settings.uiOpacity);

  if (elements.appBackgroundMedia) {
    const existing = elements.appBackgroundMedia.firstElementChild;
    const sameMedia =
      hasMedia &&
      existing &&
      existing.dataset.mediaType === settings.type &&
      existing.dataset.mediaUri === settings.uri;
    if (!sameMedia) {
      for (const video of elements.appBackgroundMedia.querySelectorAll("video")) {
        releaseVideoElement(video);
      }
      elements.appBackgroundMedia.replaceChildren();
      if (hasMedia) {
        const media = createBackgroundMedia(settings.type, settings.uri);
        media.dataset.mediaType = settings.type;
        media.dataset.mediaUri = settings.uri;
        elements.appBackgroundMedia.append(media);
      }
    }
  }

  if (elements.appBackgroundBlur) {
    elements.appBackgroundBlur.classList.remove("is-prebaked", "is-video-tint");
    if (elements.appBackgroundBlur.childElementCount > 0) {
      elements.appBackgroundBlur.replaceChildren();
    }
  }

  if (elements.backgroundPreviewImage && elements.backgroundPreviewVideo) {
    elements.backgroundPreviewImage.hidden = !hasMedia || settings.type !== "image";
    elements.backgroundPreviewVideo.hidden = true;
    applyBackgroundTransform(settings.scale, settings.offsetX, settings.offsetY);
    if (hasMedia && settings.type === "image") {
      if (state.backgroundAdjusting && elements.backgroundPreviewImage.getAttribute("src") !== settings.uri) {
        elements.backgroundPreviewImage.src = settings.uri;
      }
      releaseVideoElement(elements.backgroundPreviewVideo);
    } else {
      elements.backgroundPreviewImage.removeAttribute("src");
      releaseVideoElement(elements.backgroundPreviewVideo);
    }
    elements.backgroundPreviewLabel.textContent =
      settings.type === "video"
        ? "实时 · 视频"
        : settings.type === "image"
          ? "实时 · 图片"
          : "实时 · 默认";
  }

  renderBackgroundControls();
  if (state.backgroundAdjusting) {
    renderBackgroundPreview();
  }
  try {
    window.GDUTSchedule?.setCustomBackgroundActive?.(hasMedia);
  } catch {}
}

export function renderBackgroundControls() {
  if (!elements.backgroundTypeStatus) return;
  const settings = state.backgroundSettings;
  const hasMedia = settings.type === "image" || settings.type === "video";
  elements.backgroundTypeStatus.textContent =
    settings.type === "video"
      ? "视频背景"
      : settings.type === "image"
        ? "图片背景"
        : "默认背景";
  elements.backgroundStatus.textContent = hasMedia
    ? settings.type === "image"
      ? `${settings.displayName || "已选择图片"} · 已应用到整个 App，可进入调整页修改位置与缩放。`
      : `${settings.displayName || "已选择视频"} · 已应用到整个 App。`
    : "未选择媒体，下面仍可使用默认 Google 原生背景。";
  elements.backgroundClear.disabled = !hasMedia;
  elements.backgroundAdjust.disabled = settings.type !== "image";
  elements.backgroundAdjust.hidden = settings.type !== "image";
  elements.uiOpacity.value = String(settings.uiOpacity);
  syncRangeProgress(elements.uiOpacity);
  elements.uiOpacityValue.textContent = `${settings.uiOpacity}%`;
  elements.backgroundScaleControl.classList.toggle(
    "hidden",
    settings.type !== "image",
  );
  elements.backgroundScale.value = String(settings.scale);
  syncRangeProgress(elements.backgroundScale);
  elements.backgroundScaleValue.textContent = `${settings.scale}%`;
}

export function stopBackgroundPreviewGesture() {
  backgroundPreviewPointers.clear();
  backgroundPreviewGesture = null;
  elements.backgroundPreview?.classList.remove("is-adjusting");
}

export function openBackgroundAdjustment() {
  if (
    state.backgroundAdjusting ||
    state.backgroundSettings.type !== "image"
  ) {
    return;
  }
  state.backgroundAdjustSnapshot = {
    scale: state.backgroundSettings.scale,
    offsetX: state.backgroundSettings.offsetX,
    offsetY: state.backgroundSettings.offsetY,
  };
  state.backgroundAdjusting = true;
  state.backgroundAdjustIgnorePop = false;
  if (
    elements.backgroundPreviewImage &&
    state.backgroundSettings.uri &&
    elements.backgroundPreviewImage.getAttribute("src") !== state.backgroundSettings.uri
  ) {
    elements.backgroundPreviewImage.src = state.backgroundSettings.uri;
  }
  openDialog(elements.backgroundAdjustDialog);
  try {
    history.pushState({ backgroundAdjust: true }, "", location.href);
  } catch {}
  renderBackgroundPreview();
  syncBackgroundPreviewRatio();
  window.requestAnimationFrame(() => {
    applyBackgroundTransform();
  });
  window.setTimeout(() => {
    if (!elements.backgroundAdjustDialog.classList.contains("hidden")) {
      elements.backgroundAdjustApply.focus({ preventScroll: true });
    }
  }, 410);
}

export function leaveBackgroundAdjustment({ save, fromHistory = false }) {
  if (!state.backgroundAdjusting) return;
  const snapshot = state.backgroundAdjustSnapshot;
  state.backgroundAdjusting = false;
  state.backgroundAdjustSnapshot = null;
  stopBackgroundPreviewGesture();
  if (save) {
    saveBackgroundSettings();
    toast("背景位置与缩放已保存");
  } else if (snapshot) {
    applyBackgroundTransform(
      snapshot.scale,
      snapshot.offsetX,
      snapshot.offsetY,
    );
  }
  closeDialog(elements.backgroundAdjustDialog);
  renderBackgroundControls();
  if (!fromHistory && history.state?.backgroundAdjust) {
    state.backgroundAdjustIgnorePop = true;
    history.back();
  }
}

export function saveBackgroundSettings() {
  let persisted = state.backgroundSettings;
  if (persisted.uri.startsWith("blob:") || persisted.uri.length > 1_500_000) {
    persisted = {
      ...DEFAULT_BACKGROUND_SETTINGS,
      uiOpacity: persisted.uiOpacity,
    };
  }
  try {
    localStorage.setItem(BACKGROUND_STORAGE_KEY, JSON.stringify(persisted));
  } catch {
    // A large image data URL can exceed the browser preview quota.
  }
}

export function setBackgroundSettings(nextSettings, { persist = true } = {}) {
  const previousUri = state.backgroundSettings.uri;
  const normalized = normalizeBackgroundSettings(nextSettings);
  if (
    previousUri &&
    previousUri.startsWith("blob:") &&
    previousUri !== normalized.uri
  ) {
    URL.revokeObjectURL(previousUri);
  }
  state.backgroundSettings = normalized;
  if (normalized.uri.startsWith("blob:")) {
    state.transientBackgroundUrl = normalized.uri;
  }
  if (persist) saveBackgroundSettings();
  applyBackgroundSettings();
  renderPersonalize();
}

export function renderPersonalize() {
  renderReminderControls();
  applyBackgroundSettings();
}

export function resetReminders() {
  state.reminderSettings = { ...DEFAULT_REMINDER_SETTINGS };
  saveReminderSettings();
  toast("提醒设置已恢复默认");
}

export function handleReminderRangeInput(event) {
  const target = event.target;
  syncRangeProgress(target);
  if (target === elements.courseLeadMinutes) {
    elements.courseLeadValue.textContent = `${target.value} 分钟`;
  } else if (target === elements.examLeadMinutes) {
    elements.examLeadValue.textContent = `${target.value} 分钟`;
  } else if (target === elements.courseAfterStartMinutes) {
    elements.courseAfterStartValue.textContent = `${target.value} 分钟`;
  } else if (target === elements.dailyReminderDuration) {
    elements.dailyReminderDurationValue.textContent = `${target.value} 分钟`;
  }
}

export function handleReminderRangeChange(event) {
  const target = event.target;
  if (target === elements.courseLeadMinutes) {
    state.reminderSettings.leadMinutes = clampInteger(target.value, 0, 60, 30);
  } else if (target === elements.examLeadMinutes) {
    state.reminderSettings.examLeadMinutes = clampInteger(
      target.value,
      0,
      60,
      30,
    );
  } else if (target === elements.courseAfterStartMinutes) {
    state.reminderSettings.afterStartMinutes = clampInteger(
      target.value,
      0,
      15,
      5,
    );
  } else if (target === elements.dailyReminderDuration) {
    state.reminderSettings.dailyDisplayMinutes = clampInteger(
      target.value,
      1,
      30,
      10,
    );
  } else {
    return;
  }
  saveReminderSettings();
}

export function handleDailyReminderTimeChange() {
  state.reminderSettings.dailyReminderTime = normalizeReminderTime(
    elements.dailyReminderTime.value,
  );
  saveReminderSettings();
}

export function resetBackgroundSettings({ silent = false } = {}) {
  if (state.backgroundSettings.uri.startsWith("blob:")) {
    URL.revokeObjectURL(state.backgroundSettings.uri);
  }
  setBackgroundSettings({ ...DEFAULT_BACKGROUND_SETTINGS });
  try {
    window.GDUTSchedule?.clearBackgroundMedia?.();
  } catch {}
  if (!silent) toast("已恢复默认背景");
}

export function openBackgroundPicker() {
  if (state.backgroundPickerPending) return;
  const api = window.GDUTSchedule;
  if (api?.pickBackgroundMedia) {
    const requestId = `background-${Date.now()}`;
    state.backgroundPickerPending = true;
    let pickerTimeout = null;
    const listener = (event) => {
      if (event.detail?.requestId !== requestId) return;
      clearTimeout(pickerTimeout);
      window.removeEventListener("gdut-background-media", listener);
      state.backgroundPickerPending = false;
      if (!event.detail.success) {
        toast(event.detail.message || "没有选择背景");
        return;
      }
      setBackgroundSettings({
        type: event.detail.mediaType,
        uri: event.detail.uri,
        scale: 100,
        uiOpacity: state.backgroundSettings.uiOpacity,
        durationMs: event.detail.durationMs,
        displayName: event.detail.displayName,
      });
      if (event.detail.mediaType === "image") {
        window.setTimeout(openBackgroundAdjustment, 0);
      }
      toast(
        event.detail.mediaType === "video"
          ? "视频背景已应用"
          : "图片已应用，请调整位置与缩放",
      );
    };
    window.addEventListener("gdut-background-media", listener);
    pickerTimeout = window.setTimeout(() => {
      if (!state.backgroundPickerPending) return;
      window.removeEventListener("gdut-background-media", listener);
      state.backgroundPickerPending = false;
      toast("背景选择等待超时");
    }, 120_000);
    try {
      api.pickBackgroundMedia(requestId);
    } catch {
      clearTimeout(pickerTimeout);
      window.removeEventListener("gdut-background-media", listener);
      state.backgroundPickerPending = false;
      toast("无法打开背景选择器");
    }
    return;
  }
  elements.backgroundFileInput.click();
}

let browserBgProbeSeq = 0;

export async function handleBrowserBackgroundFile(file) {
  if (!file) return;
  const mediaType = file.type.startsWith("video/")
    ? "video"
    : file.type.startsWith("image/")
      ? "image"
      : "";
  if (!mediaType) {
    toast("请选择图片或视频文件");
    return;
  }
  if (file.size > 80 * 1024 * 1024) {
    toast("文件过大，请选择 80 MB 以内的图片或视频");
    return;
  }
  const seq = ++browserBgProbeSeq;
  const uri = URL.createObjectURL(file);
  if (mediaType === "video") {
    const probe = document.createElement("video");
    probe.preload = "metadata";
    const duration = await new Promise((resolve) => {
      let settled = false;
      const done = (value) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        resolve(value);
      };
      const timer = window.setTimeout(() => done(0), 6000);
      probe.onloadedmetadata = () => done(probe.duration);
      probe.onerror = () => done(0);
      probe.src = uri;
    });
    releaseVideoElement(probe);
    if (seq !== browserBgProbeSeq) {
      URL.revokeObjectURL(uri);
      return;
    }
    if (!Number.isFinite(duration) || duration <= 0 || duration > 10.05) {
      URL.revokeObjectURL(uri);
      toast("视频时长需不超过 10 秒");
      return;
    }
    setBackgroundSettings({
      type: "video",
      uri,
      scale: 100,
      uiOpacity: state.backgroundSettings.uiOpacity,
      durationMs: Math.round(duration * 1000),
      displayName: file.name,
    });
  } else {
    setBackgroundSettings({
      type: "image",
      uri,
      scale: 100,
      uiOpacity: state.backgroundSettings.uiOpacity,
      durationMs: 0,
      displayName: file.name,
    });
    window.setTimeout(openBackgroundAdjustment, 0);
  }
}



function backgroundPreviewGestureMetrics() {
  const points = [...backgroundPreviewPointers.values()];
  if (!points.length) return null;
  const rect = elements.backgroundPreview.getBoundingClientRect();
  const centerX =
    points.reduce((total, point) => total + point.x, 0) / points.length;
  const centerY =
    points.reduce((total, point) => total + point.y, 0) / points.length;
  const distance =
    points.length >= 2
      ? Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y)
      : 0;
  return { rect, centerX, centerY, distance };
}

function beginBackgroundPreviewGesture() {
  const metrics = backgroundPreviewGestureMetrics();
  if (!metrics) {
    backgroundPreviewGesture = null;
    return;
  }
  backgroundPreviewGesture = {
    mode: backgroundPreviewPointers.size >= 2 ? "pinch" : "pan",
    startX: metrics.centerX,
    startY: metrics.centerY,
    startDistance: Math.max(1, metrics.distance),
    startScale: state.backgroundSettings.scale,
    startOffsetX: state.backgroundSettings.offsetX,
    startOffsetY: state.backgroundSettings.offsetY,
  };
}

function updateBackgroundPreviewGesture() {
  const gesture = backgroundPreviewGesture;
  const metrics = backgroundPreviewGestureMetrics();
  if (!gesture || !metrics) return;
  const width = Math.max(1, metrics.rect.width);
  const height = Math.max(1, metrics.rect.height);
  const deltaX = ((metrics.centerX - gesture.startX) / width) * 100;
  const deltaY = ((metrics.centerY - gesture.startY) / height) * 100;
  const pinchScale =
    gesture.mode === "pinch"
      ? gesture.startScale * (metrics.distance / gesture.startDistance)
      : gesture.startScale;
  applyBackgroundTransform(
    Math.round(pinchScale),
    gesture.startOffsetX + deltaX,
    gesture.startOffsetY + deltaY,
  );
}

function finishBackgroundPreviewGesture() {
  if (backgroundPreviewPointers.size) {
    beginBackgroundPreviewGesture();
    return;
  }
  backgroundPreviewGesture = null;
  elements.backgroundPreview.classList.remove("is-adjusting");
  renderBackgroundControls();
}

const RANGE_THUMB_RADIUS_PX = 11;
const RANGE_THUMB_HIT_RADIUS_PX = 28;
const RANGE_THUMB_DRAG_THRESHOLD_PX = 8;
const RANGE_TRACK_DRAG_THRESHOLD_PX = 20;
const RANGE_THUMB_HORIZONTAL_RATIO = 1.25;
const RANGE_TRACK_HORIZONTAL_RATIO = 2.0;

function snapRangeValue(rawValue, min, max, step) {
  const safeStep = step > 0 ? step : 1;
  const snapped = min + Math.round((rawValue - min) / safeStep) * safeStep;
  return Math.min(max, Math.max(min, snapped));
}

function bindSafeRangeSlider(input) {
  if (!input) return;
  const shell = input.closest(".range-slider-shell");
  if (!shell) return;
  const settingRow = shell.closest(".range-setting");
  let gesture = null;

  const setDraggingUi = (active) => {
    shell.classList.toggle("is-dragging", active);
    settingRow?.classList.toggle("is-dragging", active);
  };

  const applyValue = (nextValue) => {
    if (!gesture || nextValue === gesture.lastValue) return;
    gesture.lastValue = nextValue;
    input.value = String(nextValue);
    syncRangeProgress(input);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  };

  const valueFromClientX = (clientX, rect, usableWidth, min, max, step) => {
    const ratio = (clientX - (rect.left + RANGE_THUMB_RADIUS_PX)) / usableWidth;
    const clamped = Math.max(0, Math.min(1, ratio));
    return snapRangeValue(min + clamped * (max - min), min, max, step);
  };

  const cleanup = (pointerId) => {
    if (pointerId != null) {
      try {
        if (shell.hasPointerCapture?.(pointerId)) {
          shell.releasePointerCapture(pointerId);
        }
      } catch {}
    }
    setDraggingUi(false);
    gesture = null;
  };

  shell.addEventListener("pointerdown", (event) => {
    if (input.disabled) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const rect = shell.getBoundingClientRect();
    if (!(rect.width > 0)) return;
    const min = Number(input.min) || 0;
    const max = Number(input.max) || 100;
    const step = Number(input.step) || 1;
    const startValue = Number(input.value);
    const usableWidth = Math.max(1, rect.width - RANGE_THUMB_RADIUS_PX * 2);
    const ratio = max > min ? (startValue - min) / (max - min) : 0;
    const thumbX = rect.left + RANGE_THUMB_RADIUS_PX + ratio * usableWidth;
    const isMouse = event.pointerType === "mouse";

    gesture = {
      pointerId: event.pointerId,
      isMouse,
      startX: event.clientX,
      startY: event.clientY,
      anchorX: event.clientX,
      startValue,
      lastValue: startValue,
      startedOnThumb: Math.abs(event.clientX - thumbX) <= RANGE_THUMB_HIT_RADIUS_PX,
      dragging: isMouse,
      dragMode: "direct",
      aborted: false,
      rect,
      usableWidth,
      min,
      max,
      step,
    };

    if (isMouse) {
      event.preventDefault();
      setDraggingUi(true);
      try {
        shell.setPointerCapture(event.pointerId);
      } catch {}
      applyValue(
        valueFromClientX(event.clientX, rect, usableWidth, min, max, step),
      );
    }
  });

  shell.addEventListener("pointermove", (event) => {
    if (!gesture || gesture.pointerId !== event.pointerId || gesture.aborted) {
      return;
    }
    const dx = event.clientX - gesture.startX;
    const dy = event.clientY - gesture.startY;
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);

    if (!gesture.dragging) {
      if (absY >= 10 && absY >= absX) {
        gesture.aborted = true;
        return;
      }
      if (
        gesture.startedOnThumb &&
        absX >= RANGE_THUMB_DRAG_THRESHOLD_PX &&
        absX > absY * RANGE_THUMB_HORIZONTAL_RATIO
      ) {
        gesture.dragging = true;
        gesture.dragMode = "direct";
      } else if (
        !gesture.startedOnThumb &&
        absX >= RANGE_TRACK_DRAG_THRESHOLD_PX &&
        absX > absY * RANGE_TRACK_HORIZONTAL_RATIO
      ) {
        gesture.dragging = true;
        gesture.dragMode = "relative";
        gesture.anchorX = event.clientX;
      } else {
        return;
      }
      setDraggingUi(true);
      try {
        shell.setPointerCapture(event.pointerId);
      } catch {}
    }

    if (gesture.dragMode === "relative") {
      const deltaRatio = (event.clientX - gesture.anchorX) / gesture.usableWidth;
      const raw = gesture.startValue + deltaRatio * (gesture.max - gesture.min);
      applyValue(snapRangeValue(raw, gesture.min, gesture.max, gesture.step));
    } else {
      applyValue(
        valueFromClientX(
          event.clientX,
          gesture.rect,
          gesture.usableWidth,
          gesture.min,
          gesture.max,
          gesture.step,
        ),
      );
    }
  });

  shell.addEventListener("pointerup", (event) => {
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    const shouldCommit =
      gesture.dragging && gesture.lastValue !== gesture.startValue;
    cleanup(event.pointerId);
    if (shouldCommit) {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }
  });

  shell.addEventListener("pointercancel", (event) => {
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    if (gesture.dragging && gesture.lastValue !== gesture.startValue) {
      input.value = String(gesture.startValue);
      syncRangeProgress(input);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
    cleanup(event.pointerId);
  });

  shell.addEventListener("lostpointercapture", (event) => {
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    cleanup(null);
  });

  syncRangeProgress(input);
}

function bindRangeAccordionsAndSteppers() {
  const personalizeView = document.getElementById("personalize-view");
  if (!personalizeView) return;
  const accordions = [
    ...personalizeView.querySelectorAll(".range-setting.range-collapsible"),
  ];

  const setExpanded = (targetRow, expanded) => {
    for (const row of accordions) {
      const open = row === targetRow && expanded;
      row.classList.toggle("is-expanded", open);
      const toggle = row.querySelector(".range-setting-toggle");
      if (toggle) toggle.setAttribute("aria-expanded", open ? "true" : "false");
      if (open) {
        const input = row.querySelector('input[type="range"]');
        if (input) syncRangeProgress(input);
      }
    }
  };

  for (const row of accordions) {
    const toggle = row.querySelector(".range-setting-toggle");
    toggle?.addEventListener("click", () => {
      const nextOpen = !row.classList.contains("is-expanded");
      setExpanded(row, nextOpen);
    });
  }

  for (const btn of personalizeView.querySelectorAll(".range-step-btn")) {
    btn.addEventListener("click", () => {
      const targetId = btn.dataset.rangeTarget;
      const delta = Number(btn.dataset.rangeStep) || 0;
      const input = targetId ? document.getElementById(targetId) : null;
      if (!input || !delta) return;
      const min = Number(input.min) || 0;
      const max = Number(input.max) || 100;
      const step = Number(input.step) || 1;
      const current = Number(input.value);
      const next = snapRangeValue(current + delta * step, min, max, step);
      if (next === current) return;
      input.value = String(next);
      syncRangeProgress(input);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
  }
}

export function bindPersonalizeEvents() {
  bindRangeAccordionsAndSteppers();
  for (const rangeInput of [
    elements.uiOpacity,
    elements.courseLeadMinutes,
    elements.examLeadMinutes,
    elements.courseAfterStartMinutes,
    elements.dailyReminderDuration,
    elements.backgroundScale,
    elements.widgetPreviewScale,
    elements.widgetPreviewOpacity,
  ]) {
    bindSafeRangeSlider(rangeInput);
  }

  elements.backgroundPreview.addEventListener("pointerdown", (event) => {
    if (
      !state.backgroundAdjusting ||
      state.backgroundSettings.type !== "image" ||
      (event.pointerType === "mouse" && event.button !== 0)
    ) {
      return;
    }
    event.preventDefault();
    backgroundPreviewPointers.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    });
    elements.backgroundPreview.classList.add("is-adjusting");
    try {
      elements.backgroundPreview.setPointerCapture(event.pointerId);
    } catch {}
    beginBackgroundPreviewGesture();
  });

  elements.backgroundPreview.addEventListener("pointermove", (event) => {
    if (!backgroundPreviewPointers.has(event.pointerId)) return;
    event.preventDefault();
    backgroundPreviewPointers.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    });
    updateBackgroundPreviewGesture();
  });

  for (const eventName of ["pointerup", "pointercancel", "lostpointercapture"]) {
    elements.backgroundPreview.addEventListener(eventName, (event) => {
      if (!backgroundPreviewPointers.has(event.pointerId)) return;
      backgroundPreviewPointers.delete(event.pointerId);
      finishBackgroundPreviewGesture();
    });
  }

  elements.backgroundScale.addEventListener("input", () => {
    syncRangeProgress(elements.backgroundScale);
    const scale = clampInteger(elements.backgroundScale.value, 100, 250, 100);
    applyBackgroundTransform(scale);
  });
  elements.backgroundScale.addEventListener("change", () => {
    if (state.backgroundSettings.type !== "image") return;
    applyBackgroundTransform(elements.backgroundScale.value);
    renderBackgroundControls();
    if (!state.backgroundAdjusting) saveBackgroundSettings();
  });
  elements.uiOpacity.addEventListener("input", () => {
    syncRangeProgress(elements.uiOpacity);
    const opacity = clampInteger(elements.uiOpacity.value, 0, 100, 70);
    elements.uiOpacityValue.textContent = `${opacity}%`;
    applyGlassOpacity(opacity);
  });
  elements.uiOpacity.addEventListener("change", () => {
    state.backgroundSettings.uiOpacity = clampInteger(
      elements.uiOpacity.value,
      0,
      100,
      70,
    );
    saveBackgroundSettings();
    renderBackgroundControls();
    applyGlassOpacity(state.backgroundSettings.uiOpacity);
  });

  bindWidgetAppearanceControls();
}

function renderWidgetAppearanceState(info) {
  if (!elements.widgetBgTypeStatus) return;
  const hasImage = Boolean(info?.hasImage);
  const bgOpacity = clampInteger(info?.bgOpacity, 0, 100, 95);
  elements.widgetBgTypeStatus.textContent = hasImage ? "自定义图片" : "默认卡片";
  elements.widgetBgClear.disabled = !hasImage && bgOpacity === 95;
  elements.widgetBgStatus.textContent = hasImage
    ? `已启用自定义图片背景（不透明度 ${bgOpacity}%），5 款小组件已同步更新。`
    : `当前使用默认卡片底色（不透明度 ${bgOpacity}%），可在「调整位置与缩放」中调节。`;
}

function bindWidgetAppearanceControls() {
  if (!elements.widgetBgChoose) return;
  const loadAppearance = () => {
    try {
      const raw = window.GDUTSchedule?.getWidgetAppearance?.();
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  };
  let current = loadAppearance();
  let draftHasImage = false;
  let draftPreviewUrl = "";
  let draftScale = 100;
  let draftOffsetX = 0;
  let draftOffsetY = 0;
  let previewTemplateIdx = 0;
  const WIDGET_PREVIEW_TEMPLATES = [
    { id: "three-compact", name: "今明·DDL", sizeLabel: "2×4", sizeClass: "size-2x4" },
    { id: "three-large", name: "全景课表", sizeLabel: "3×4", sizeClass: "size-3x4" },
    { id: "week-grid-4x4", name: "周课表网格", sizeLabel: "4×4", sizeClass: "size-4x4" },
    { id: "daily-4x4", name: "每日课表", sizeLabel: "4×4", sizeClass: "size-4x4" },
    { id: "today-tomorrow", name: "今明课表", sizeLabel: "2×4", sizeClass: "size-2x4" },
    { id: "course-compact", name: "今日课表", sizeLabel: "2×2", sizeClass: "size-2x2" },
    { id: "todo-compact", name: "待办DDL", sizeLabel: "2×2", sizeClass: "size-2x2" },
  ];
  renderWidgetAppearanceState(current);

  const renderTemplateBody = (tplId) => {
    if (tplId === "three-compact") {
      return `<div class="widget-preview-top"><strong>第 15 周 · 周四</strong><span>今 2 · 明 1 · 待 2</span></div>
        <div class="widget-preview-cols">
          <div class="widget-preview-col"><span class="widget-preview-col-label">今日课程</span><div class="widget-preview-pill"><b>数字图像处理</b><small>1-2节 · 教2-527</small></div></div>
          <div class="widget-preview-col"><span class="widget-preview-col-label">事项 DDL</span><div class="widget-preview-pill"><b>○ 实验报告</b><small>今晚 23:59</small></div></div>
        </div>`;
    }
    if (tplId === "three-large") {
      return `<div class="widget-preview-top"><strong>第 15 周 · 周四</strong><span>全景三栏</span></div>
        <div class="widget-preview-cols-3">
          <div class="widget-preview-col"><span class="widget-preview-col-label">今日</span><div class="widget-preview-pill"><b>图像处理</b><small>08:30</small></div><div class="widget-preview-pill"><b>习概</b><small>10:25</small></div></div>
          <div class="widget-preview-col"><span class="widget-preview-col-label">明日</span><div class="widget-preview-pill"><b>形势政策</b><small>10:25</small></div><div class="widget-preview-pill"><b>软件工程</b><small>13:50</small></div></div>
          <div class="widget-preview-col"><span class="widget-preview-col-label">DDL</span><div class="widget-preview-pill"><b>○ 作业</b><small>明 20:00</small></div><div class="widget-preview-pill"><b>○ 汇报</b><small>周五</small></div></div>
        </div>`;
    }
    if (tplId === "week-grid-4x4") {
      return `<div class="widget-preview-top"><strong>第 15 周 · 周四</strong><span>周一–周四</span></div>
        <div class="wg-preview-mini">
          <div></div><div class="wg-preview-h">一</div><div class="wg-preview-h">二</div><div class="wg-preview-h">三</div><div class="wg-preview-h is-today">四</div>
          <div class="wg-preview-t">08:30</div>
          <div class="wg-preview-c wg-preview-cell-teal">图像处理</div>
          <div class="wg-preview-c wg-preview-cell-empty"></div>
          <div class="wg-preview-c wg-preview-cell-teal">形势政策</div>
          <div class="wg-preview-c wg-preview-cell-empty"></div>
          <div class="wg-preview-t">10:25</div>
          <div class="wg-preview-c wg-preview-cell-pink">习概</div>
          <div class="wg-preview-c wg-preview-cell-empty"></div>
          <div class="wg-preview-c wg-preview-cell-empty"></div>
          <div class="wg-preview-c wg-preview-cell-empty"></div>
          <div class="wg-preview-t">13:50</div>
          <div class="wg-preview-c wg-preview-cell-amber">毛概</div>
          <div class="wg-preview-c wg-preview-cell-empty"></div>
          <div class="wg-preview-c wg-preview-cell-empty"></div>
          <div class="wg-preview-c wg-preview-cell-empty"></div>
        </div>`;
    }
    if (tplId === "daily-4x4") {
      return `<div class="widget-preview-top"><strong>今天 / 星期四</strong><span>第 15 周</span></div>
        <div class="widget-preview-stack">
          <div class="widget-preview-pill"><b>08:30 · 数字图像处理</b><small>第1-2节 ｜ 教2-527</small></div>
          <div class="widget-preview-pill"><b>10:25 · 计算机网络</b><small>第3-4节 ｜ 教4-201</small></div>
          <div class="widget-preview-pill"><b>13:50 · 软件工程</b><small>第5-6节 ｜ 实验楼</small></div>
        </div>`;
    }
    if (tplId === "today-tomorrow") {
      return `<div class="widget-preview-top"><strong>今明课表</strong><span>第 15 周</span></div>
        <div class="widget-preview-cols">
          <div class="widget-preview-col"><span class="widget-preview-col-label">今天</span><div class="widget-preview-pill"><b>图像处理</b><small>1-2节 · 教2-527</small></div></div>
          <div class="widget-preview-col"><span class="widget-preview-col-label">明天</span><div class="widget-preview-pill"><b>软件工程</b><small>3-4节 · 教1-308</small></div></div>
        </div>`;
    }
    if (tplId === "course-compact") {
      return `<div class="widget-preview-top"><strong>今日课表</strong><span>2 节</span></div>
        <div class="widget-preview-stack">
          <div class="widget-preview-pill"><b>数字图像处理</b><small>08:30 · 教2-527</small></div>
          <div class="widget-preview-pill"><b>计算机网络</b><small>10:25 · 教4-201</small></div>
        </div>`;
    }
    return `<div class="widget-preview-top"><strong>待办 DDL</strong><span>2 项</span></div>
      <div class="widget-preview-stack">
        <div class="widget-preview-pill"><b>○ 实验报告</b><small>今晚 23:59</small></div>
        <div class="widget-preview-pill"><b>○ 组会汇报</b><small>明 14:00</small></div>
      </div>`;
  };

  const renderPreviewTemplateChrome = () => {
    const tpl = WIDGET_PREVIEW_TEMPLATES[previewTemplateIdx] || WIDGET_PREVIEW_TEMPLATES[0];
    if (elements.widgetPreviewCard) {
      elements.widgetPreviewCard.className = `widget-preview-card ${tpl.sizeClass}`;
    }
    if (elements.widgetPreviewContent) {
      elements.widgetPreviewContent.innerHTML = renderTemplateBody(tpl.id);
    }
    if (elements.widgetPreviewTplMeta) {
      elements.widgetPreviewTplMeta.innerHTML =
        `${tpl.name} <small>${tpl.sizeLabel} · ${previewTemplateIdx + 1} / ${WIDGET_PREVIEW_TEMPLATES.length}</small>`;
    }
    if (elements.widgetPreviewDots) {
      elements.widgetPreviewDots.innerHTML = WIDGET_PREVIEW_TEMPLATES.map(
        (item, index) =>
          `<button class="widget-preview-dot${index === previewTemplateIdx ? " is-active" : ""}" type="button" data-tpl-index="${index}" aria-label="预览${item.name}"></button>`,
      ).join("");
    }
  };

  const stepPreviewTemplate = (delta) => {
    const count = WIDGET_PREVIEW_TEMPLATES.length;
    previewTemplateIdx = (previewTemplateIdx + delta + count) % count;
    renderPreviewTemplateChrome();
    renderPreviewCard();
  };

  const renderPreviewCard = () => {
    if (!elements.widgetPreviewScrim) return;
    draftScale = clampInteger(elements.widgetPreviewScale?.value, 100, 250, 100);
    const opacity = clampInteger(elements.widgetPreviewOpacity.value, 0, 100, 95);
    if (elements.widgetPreviewScaleValue) {
      elements.widgetPreviewScaleValue.textContent = `${draftScale}%`;
      syncRangeProgress(elements.widgetPreviewScale);
    }
    elements.widgetPreviewOpacityValue.textContent = `${opacity}%`;
    syncRangeProgress(elements.widgetPreviewOpacity);
    const isDark = document.documentElement.dataset.theme === "dark";
    const pills = elements.widgetBgPreviewDialog?.querySelectorAll(".widget-preview-pill") || [];
    const cells = elements.widgetBgPreviewDialog?.querySelectorAll(".wg-preview-c") || [];
    if (draftHasImage && draftPreviewUrl) {
      elements.widgetPreviewImg.src = draftPreviewUrl;
      elements.widgetPreviewImg.classList.remove("hidden");
      elements.widgetPreviewImg.style.opacity = "1";
      elements.widgetPreviewImg.style.transform =
        `translate(${draftOffsetX * 0.35}%, ${draftOffsetY * 0.35}%) scale(${draftScale / 100})`;
      const veilAlpha = (opacity * 0.42) / 100;
      elements.widgetPreviewScrim.style.backgroundColor = isDark
        ? `rgba(16, 20, 26, ${veilAlpha})`
        : `rgba(255, 255, 255, ${veilAlpha})`;
      for (const pill of pills) {
        pill.style.backgroundColor = isDark
          ? `rgba(43, 52, 68, ${opacity / 100})`
          : `rgba(228, 237, 250, ${opacity / 100})`;
        pill.style.borderColor = opacity === 0 ? "transparent" : "";
      }
      for (const cell of cells) {
        cell.style.opacity = String(Math.max(0.18, opacity / 100));
      }
    } else {
      elements.widgetPreviewImg.classList.add("hidden");
      elements.widgetPreviewImg.removeAttribute("src");
      elements.widgetPreviewImg.style.transform = "";
      elements.widgetPreviewScrim.style.backgroundColor = isDark
        ? `rgba(20, 23, 29, ${opacity / 100})`
        : `rgba(255, 255, 255, ${opacity / 100})`;
      for (const pill of pills) {
        pill.style.backgroundColor = "";
        pill.style.borderColor = "";
      }
      for (const cell of cells) {
        cell.style.opacity = "";
      }
    }
  };

  const openWidgetPreviewDialog = ({
    hasImage,
    previewUrl,
    bgOpacity,
    scalePercent = 100,
    offsetX = 0,
    offsetY = 0,
  }) => {
    draftHasImage = Boolean(hasImage);
    draftPreviewUrl = previewUrl || "";
    draftScale = clampInteger(scalePercent, 100, 250, 100);
    draftOffsetX = clampInteger(offsetX, -100, 100, 0);
    draftOffsetY = clampInteger(offsetY, -100, 100, 0);
    if (elements.widgetPreviewScale) {
      elements.widgetPreviewScale.value = String(draftScale);
      elements.widgetPreviewScale.disabled = !draftHasImage;
    }
    elements.widgetPreviewOpacity.value = String(clampInteger(bgOpacity, 0, 100, 95));
    renderPreviewTemplateChrome();
    renderPreviewCard();
    openDialog(elements.widgetBgPreviewDialog);
  };

  let dragStart = null;
  elements.widgetPreviewCard?.addEventListener("pointerdown", (event) => {
    if (!draftHasImage) return;
    dragStart = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      ox: draftOffsetX,
      oy: draftOffsetY,
    };
    elements.widgetPreviewCard.setPointerCapture?.(event.pointerId);
  });
  elements.widgetPreviewCard?.addEventListener("pointermove", (event) => {
    if (!dragStart || dragStart.id !== event.pointerId) return;
    const dx = event.clientX - dragStart.x;
    const dy = event.clientY - dragStart.y;
    draftOffsetX = Math.max(-100, Math.min(100, Math.round(dragStart.ox + dx * 0.9)));
    draftOffsetY = Math.max(-100, Math.min(100, Math.round(dragStart.oy + dy * 0.9)));
    renderPreviewCard();
  });
  const endWidgetDrag = (event) => {
    if (dragStart && dragStart.id === event.pointerId) dragStart = null;
  };
  elements.widgetPreviewCard?.addEventListener("pointerup", endWidgetDrag);
  elements.widgetPreviewCard?.addEventListener("pointercancel", endWidgetDrag);

  elements.widgetPreviewTplPrev?.addEventListener("click", () => stepPreviewTemplate(-1));
  elements.widgetPreviewTplNext?.addEventListener("click", () => stepPreviewTemplate(1));
  elements.widgetPreviewDots?.addEventListener("click", (event) => {
    const dot = event.target.closest("[data-tpl-index]");
    if (!dot) return;
    const nextIdx = Number(dot.dataset.tplIndex);
    if (!Number.isInteger(nextIdx) || nextIdx < 0 || nextIdx >= WIDGET_PREVIEW_TEMPLATES.length) return;
    previewTemplateIdx = nextIdx;
    renderPreviewTemplateChrome();
    renderPreviewCard();
  });

  let stageSwipe = null;
  elements.widgetPreviewStage?.addEventListener("pointerdown", (event) => {
    if (event.target.closest("button")) return;
    if (draftHasImage && event.target.closest("#widget-preview-card")) return;
    stageSwipe = { id: event.pointerId, x: event.clientX, y: event.clientY };
  });
  const finishStageSwipe = (event) => {
    if (!stageSwipe || stageSwipe.id !== event.pointerId) return;
    const dx = event.clientX - stageSwipe.x;
    const dy = event.clientY - stageSwipe.y;
    stageSwipe = null;
    if (Math.abs(dx) >= 32 && Math.abs(dx) > Math.abs(dy)) {
      stepPreviewTemplate(dx < 0 ? 1 : -1);
    }
  };
  elements.widgetPreviewStage?.addEventListener("pointerup", finishStageSwipe);
  elements.widgetPreviewStage?.addEventListener("pointercancel", () => {
    stageSwipe = null;
  });

  elements.resetWidgetBgPreview?.addEventListener("click", () => {
    draftScale = 100;
    draftOffsetX = 0;
    draftOffsetY = 0;
    if (elements.widgetPreviewScale) elements.widgetPreviewScale.value = "100";
    renderPreviewCard();
  });

  const closeWidgetPreview = ({ discard }) => {
    if (discard) {
      window.GDUTSchedule?.discardWidgetBackgroundDraft?.();
    }
    closeDialog(elements.widgetBgPreviewDialog);
  };
  appActions.closeWidgetBgPreview = closeWidgetPreview;
  appActions.resetWidgetAppearanceUi = () => {
    current = { hasImage: false, bgOpacity: 95, scalePercent: 100, offsetX: 0, offsetY: 0 };
    renderWidgetAppearanceState(current);
  };

  elements.widgetPreviewScale?.addEventListener("input", renderPreviewCard);
  elements.widgetPreviewOpacity?.addEventListener("input", renderPreviewCard);
  elements.closeWidgetBgPreview?.addEventListener("click", () => closeWidgetPreview({ discard: true }));
  elements.cancelWidgetBgPreview?.addEventListener("click", () => closeWidgetPreview({ discard: true }));
  elements.widgetBgPreviewDialog?.addEventListener("click", (event) => {
    if (event.target === elements.widgetBgPreviewDialog) {
      closeWidgetPreview({ discard: true });
    }
  });
  elements.applyWidgetBgPreview?.addEventListener("click", () => {
    const bgOpacity = clampInteger(elements.widgetPreviewOpacity.value, 0, 100, 95);
    if (draftHasImage && window.GDUTSchedule?.commitWidgetBackgroundDraft) {
      window.GDUTSchedule.commitWidgetBackgroundDraft(
        bgOpacity,
        35,
        draftScale,
        draftOffsetX,
        draftOffsetY,
      );
      current = {
        hasImage: true,
        bgOpacity,
        scalePercent: draftScale,
        offsetX: draftOffsetX,
        offsetY: draftOffsetY,
      };
    } else {
      window.GDUTSchedule?.setWidgetAppearance?.(bgOpacity, 35);
      current = { ...current, bgOpacity };
    }
    renderWidgetAppearanceState(current);
    closeWidgetPreview({ discard: false });
    toast("小组件背景已应用");
  });

  elements.widgetBgPreviewBtn?.addEventListener("click", () => {
    current = { ...current, ...loadAppearance() };
    const previewUrl = current.hasImage
      ? window.GDUTSchedule?.getWidgetBackgroundPreview?.() || ""
      : "";
    openWidgetPreviewDialog({
      hasImage: Boolean(current.hasImage && previewUrl),
      previewUrl,
      bgOpacity: current.bgOpacity ?? 95,
      scalePercent: current.scalePercent ?? 100,
      offsetX: current.offsetX ?? 0,
      offsetY: current.offsetY ?? 0,
    });
  });

  elements.widgetBgClear.addEventListener("click", () => {
    window.GDUTSchedule?.clearWidgetBackgroundImage?.();
    window.GDUTSchedule?.setWidgetAppearance?.(95, 35);
    current = { hasImage: false, bgOpacity: 95, scalePercent: 100, offsetX: 0, offsetY: 0 };
    renderWidgetAppearanceState(current);
    toast("小组件已恢复默认背景");
  });

  let pendingWidgetBgCleanup = null;
  elements.widgetBgChoose.addEventListener("click", () => {
    const api = window.GDUTSchedule;
    if (!api?.pickWidgetBackgroundImage) {
      toast("请在 Android 手机端使用小组件背景设置");
      return;
    }
    pendingWidgetBgCleanup?.();
    const requestId = `widgetbg-${Date.now()}`;
    let timer = null;
    const cleanup = () => {
      window.removeEventListener("gdut-widget-background", onResult);
      if (timer) window.clearTimeout(timer);
      timer = null;
      if (pendingWidgetBgCleanup === cleanup) pendingWidgetBgCleanup = null;
    };
    const onResult = (event) => {
      const detail = event.detail;
      if (detail?.requestId !== requestId) return;
      cleanup();
      if (detail.success) {
        openWidgetPreviewDialog({
          hasImage: true,
          previewUrl: detail.previewDataUrl || "",
          bgOpacity: current.bgOpacity ?? 75,
          scalePercent: 100,
          offsetX: 0,
          offsetY: 0,
        });
      } else if (detail.message && detail.message !== "未选择图片") {
        toast(detail.message);
      }
    };
    pendingWidgetBgCleanup = cleanup;
    timer = window.setTimeout(cleanup, 120_000);
    window.addEventListener("gdut-widget-background", onResult);
    try {
      api.pickWidgetBackgroundImage(requestId);
    } catch {
      cleanup();
      toast("无法打开系统相册，请稍后重试");
    }
  });
}
