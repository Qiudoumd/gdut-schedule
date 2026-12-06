import {
  buildCourseEvents,
  buildDailyCourseReminderEvents,
  buildVisibleCourseOccurrences,
  coursesForWeek,
  describeCourseConflict,
  detectCurrentWeek,
  escapeHtml,
  expandCustomCourseRule,
  findCustomCourseConflicts,
  formatCourseTime,
  getWeekAnchor,
  localDateKey,
  materializeSchoolCourses,
  mergeSemesterWithWeek,
  normalizeCourses,
  parseApiResponse,
  parseDateKey,
  PERIOD_TIMES,
  serializeCourses,
  swipeWeekDelta,
} from "./schedule.js";
import {
  buildExamReminderEvents,
  EXAM_REMINDER_AFTER_START_MINUTES,
  examCountdown,
  examPeriodRange,
  mergeExamLists,
  normalizeCustomExams,
  normalizeExams,
  parseExamResponse,
  sortExams,
} from "./exams.js";
import {
  formatGradeCredit,
  formatGradeGpa,
  gradesTowardGpa,
  normalizeGrades,
  parseGradeResponse,
  summarizeGradeData,
} from "./grades.js";
import {
  buildTaskReminderEvents,
  buildUpcomingScheduleSummary,
  sortTasks,
  taskCountdown,
} from "./tasks.js";
import {
  handleTaskListClick,
  handleTaskSubmit,
  loadTasksFromStorage,
  openTaskDialog,
  renderTasks,
  switchScheduleSubTab,
  syncNativeCompletedTasks,
  updateScheduleSubTabBadges,
} from "./tasks-view.js";

import {
  AUTO_REFRESH_MS,
  BASE_URL,
  EXAM_AUTO_REFRESH_MS,
  EXAM_STORAGE_KEY,
  EXAM_STORAGE_VERSION,
  GRADE_AUTO_REFRESH_MS,
  GRADE_STORAGE_KEY,
  SEMESTER,
  SEMESTER_START_MONDAY,
  STORAGE_KEY,
  STORAGE_VERSION,
  VIEW_NAV_ORDER,
  WEEKEND_STORAGE_KEY,
  $,
  appActions,
  applyThemeMode,
  clearError,
  closeDialog,
  elements,
  finishLoading,
  formatDate,
  initializeTheme,
  mondayForDate,
  mondayForWeek,
  openDialog,
  requestConfirmation,
  safeStorageSet,
  settleConfirmation,
  showError,
  showLoading,
  state,
  toast,
  updateSyncButton,
} from "./app-core.js";
import {
  bindPickerEvents,
  closePicker,
  openPicker,
  setPickerInputValue,
  setSegmentedValue,
  syncAllPickerTriggers,
} from "./picker.js";
import {
  applyBackgroundTransform,
  bindPersonalizeEvents,
  handleBrowserBackgroundFile,
  handleDailyReminderTimeChange,
  handleReminderRangeChange,
  handleReminderRangeInput,
  leaveBackgroundAdjustment,
  loadCustomizationSettings,
  openBackgroundAdjustment,
  openBackgroundPicker,
  renderBackgroundPreview,
  renderPersonalize,
  resetBackgroundSettings,
  resetReminders,
  syncBackgroundPreviewRatio,
} from "./personalize.js";
import {
  confirmDeleteCustomWeeks,
  confirmRestorePendingSchoolCourses,
  coursePeriodLabel,
  deleteActiveCourseOccurrence,
  deleteCustomRule,
  ensurePeriodSelects,
  handleCustomCourseSubmit,
  openCustomCourseDialog,
  openDeleteWeeksDialog,
  openRestoreSchoolDialog,
  reconcileHiddenSchoolCourses,
  renderCustomSchedule,
  restoreAllHiddenCourses,
  restoreHiddenCourse,
  updateCustomCoursePeriodHint,
} from "./custom-schedule.js";
import {
  deleteCustomExam,
  handleExamListAction,
  handleExamSubmit,
  openExamDetailsFromSchedule,
  openExamDialog,
  renderExams,
} from "./exams-view.js";
import { renderGrades } from "./grades-view.js";

function setView(view) {
  const previousView = state.view;
  state.view = ["schedule", "custom", "exams", "grades", "mine", "personalize"].includes(view)
    ? view
    : "schedule";
  const panels = [
    elements.scheduleView,
    elements.customView,
    elements.examsView,
    elements.gradesView,
    elements.mineView,
    elements.personalizeView,
  ];
  for (const panel of panels) {
    panel.classList.remove("md-nav-forward", "md-nav-backward");
  }
  let activePanel = null;
  let navigationDirection = "";
  if (previousView !== state.view) {
    navigationDirection =
      (VIEW_NAV_ORDER[state.view] ?? 0) >= (VIEW_NAV_ORDER[previousView] ?? 0)
        ? "md-nav-forward"
        : "md-nav-backward";
    activePanel = {
      schedule: elements.scheduleView,
      custom: elements.customView,
      exams: elements.examsView,
      grades: elements.gradesView,
      mine: elements.mineView,
      personalize: elements.personalizeView,
    }[state.view];
  }
  const isSchedule = state.view === "schedule";
  const isCustom = state.view === "custom";
  const isExams = state.view === "exams";
  const isGrades = state.view === "grades";
  const isMine = state.view === "mine";
  const isPersonalize = state.view === "personalize";
  elements.scheduleView.classList.toggle("hidden", !isSchedule);
  elements.customView.classList.toggle("hidden", !isCustom);
  elements.examsView.classList.toggle("hidden", !isExams);
  elements.gradesView.classList.toggle("hidden", !isGrades);
  elements.mineView.classList.toggle("hidden", !isMine);
  elements.personalizeView.classList.toggle("hidden", !isPersonalize);
  elements.syncBtn.classList.toggle(
    "hidden",
    isCustom || isExams || isGrades || isPersonalize,
  );
  elements.backBtn.classList.toggle("hidden", !isCustom);
  elements.pageTitle.textContent =
    state.view === "schedule"
      ? "课表"
      : state.view === "custom"
        ? "自定义课表"
      : state.view === "exams"
        ? "日程"
        : state.view === "grades"
          ? "成绩"
          : state.view === "personalize"
            ? "自定义"
          : "我的";
  elements.syncBtn.setAttribute(
    "aria-label",
    isExams ? "刷新考试安排" : "刷新课表",
  );
  elements.syncBtn.title = isExams ? "刷新考试安排" : "刷新课表";
  const dockButtons = [...document.querySelectorAll(".dock-item")];
  let activeDockIndex = 0;
  for (const [index, button] of dockButtons.entries()) {
    const active =
      button.dataset.view === state.view ||
      (isCustom && button.dataset.view === "schedule");
    if (active) activeDockIndex = index;
    button.classList.toggle("active", active);
    button.setAttribute("aria-current", active ? "page" : "false");
  }
  const dockNav = document.querySelector(".dock");
  dockNav?.style.setProperty("--dock-index", String(activeDockIndex));
  if (isCustom) {
    ensurePeriodSelects();
    renderCustomSchedule();
  }
  if (isMine) {
    loadGradeState();
    renderAccount();
    requestAnimationFrame(() => refreshFocusStatus());
  }
  if (isExams) {
    loadExamState();
    renderExams();
    renderTasks();
    maybeSyncExams();
  }
  if (isGrades) {
    loadGradeState();
    renderGrades();
    maybeSyncGrades();
  }
  if (isPersonalize) {
    renderPersonalize();
  }
  if (previousView !== state.view) {
    window.scrollTo({ top: 0, behavior: "auto" });
    if (activePanel && navigationDirection) {
      if (typeof window.startPageRise === "function") {
        window.startPageRise(activePanel, navigationDirection);
      } else {
        activePanel.classList.add(navigationDirection);
      }
    }
  }
}


function fallbackCourseAnchor() {
  const monday = mondayForDate(new Date());
  const base = { week: 1, monday: new Date(SEMESTER_START_MONDAY) };
  const week =
    Math.floor((monday.getTime() - base.monday.getTime()) / 86_400_000 / 7) + 1;
  return { week: Math.max(1, week), monday };
}

function ensureCourseAnchor() {
  if (!state.anchor && (state.customCourseRules.length || state.schoolCourses.length)) {
    state.anchor = fallbackCourseAnchor();
  }
}

function normalizeCustomRule(rule) {
  if (!rule || typeof rule !== "object") return null;
  const startDate = parseDateKey(rule.startDate);
  const repeat = Boolean(rule.repeat);
  const endDate = parseDateKey(rule.endDate || rule.startDate);
  const startPeriod = Math.max(1, Math.min(12, Number(rule.startPeriod) || 1));
  const endPeriod = Math.max(
    startPeriod,
    Math.min(12, Number(rule.endPeriod) || startPeriod),
  );
  if (
    !startDate ||
    !endDate ||
    endDate < startDate ||
    !String(rule.name || "").trim()
  ) {
    return null;
  }
  return {
    id: String(rule.id || `custom-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`),
    name: String(rule.name).trim(),
    room: String(rule.room || "").trim(),
    startDate: localDateKey(startDate),
    endDate: localDateKey(endDate),
    repeat,
    startPeriod,
    endPeriod,
    excludedDates: [
      ...new Set(
        (Array.isArray(rule.excludedDates) ? rule.excludedDates : [])
          .filter((value) => parseDateKey(value))
          .map(String),
      ),
    ],
    createdAt: Number(rule.createdAt) || Date.now(),
  };
}

function normalizeHiddenCourse(entry) {
  const key =
    typeof entry === "string"
      ? entry
      : entry?.key || entry?.schoolOccurrenceKey || "";
  if (!key) return null;
  return {
    key: String(key),
    name: String(entry?.name || entry?.courseName || "学校课程"),
    dateKey: String(entry?.dateKey || ""),
    timeLabel: String(entry?.timeLabel || ""),
    room: String(entry?.room || ""),
    hiddenAt: Number(entry?.hiddenAt) || Date.now(),
  };
}

function refreshCourseOccurrences() {
  ensureCourseAnchor();
  state.courses = buildVisibleCourseOccurrences(
    state.schoolCourses,
    state.customCourseRules,
    state.hiddenSchoolCourses,
    state.anchor,
  );
}


function persistedState() {
  return {
    schemaVersion: STORAGE_VERSION,
    // Keep one course representation so reload does not parse duplicate rows.
    rawSchoolCourses: serializeCourses(state.schoolCourses),
    customCourseRules: state.customCourseRules,
    hiddenSchoolCourses: state.hiddenSchoolCourses,
    anchor:
      state.anchor?.monday && !Number.isNaN(state.anchor.monday.getTime())
        ? { week: state.anchor.week, monday: localDateKey(state.anchor.monday) }
        : null,
    selectedWeek: state.selectedWeek,
    fetchedAt: state.fetchedAt,
    authenticated: state.authenticated,
  };
}

function saveState() {
  refreshCourseOccurrences();
  safeStorageSet(STORAGE_KEY, JSON.stringify(persistedState()));
  syncFocusSchedule();
}

function persistSelection() {
  safeStorageSet(STORAGE_KEY, JSON.stringify(persistedState()));
}

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (!saved) return false;
    const schoolRecords =
      saved.rawSchoolCourses ||
      saved.schoolCourses ||
      saved.rawCourses ||
      saved.courses ||
      [];
    state.schoolCourses = Array.isArray(schoolRecords)
      ? normalizeCourses(schoolRecords)
      : [];
    state.customCourseRules = (
      Array.isArray(saved.customCourseRules) ? saved.customCourseRules : []
    )
      .map(normalizeCustomRule)
      .filter(Boolean);
    state.hiddenSchoolCourses = (
      Array.isArray(saved.hiddenSchoolCourses) ? saved.hiddenSchoolCourses : []
    )
      .map(normalizeHiddenCourse)
      .filter(Boolean);
    // A stale manually selected week must not override the school's current week.
    state.selectedWeek = null;
    state.fetchedAt = saved.fetchedAt;
    const savedMonday = saved.anchor?.monday
      ? parseDateKey(saved.anchor.monday) || new Date(saved.anchor.monday)
      : null;
    state.anchor =
      saved.anchor &&
      Number(saved.anchor.week) > 0 &&
      savedMonday &&
      !Number.isNaN(savedMonday.getTime())
        ? { week: Number(saved.anchor.week), monday: savedMonday }
        : null;
    state.authenticated = Boolean(saved.authenticated);
    refreshCourseOccurrences();
    state.hasSynced = state.schoolCourses.length > 0 || state.customCourseRules.length > 0;
    state.autoRefreshPending =
      state.schoolCourses.length > 0 &&
      (Number(saved.schemaVersion || 0) < STORAGE_VERSION ||
        !Number(saved.fetchedAt) ||
        Date.now() - Number(saved.fetchedAt) > AUTO_REFRESH_MS);
    return state.hasSynced;
  } catch {
    return false;
  }
}

function persistedExamState() {
  return {
    schemaVersion: EXAM_STORAGE_VERSION,
    officialExams: state.officialExams,
    customExams: state.customExams,
    fetchedAt: state.examFetchedAt,
    authenticated: state.examAuthenticated,
  };
}

function saveExamState() {
  state.exams = mergeExamLists(state.officialExams, state.customExams, new Date());
  safeStorageSet(EXAM_STORAGE_KEY, JSON.stringify(persistedExamState()));
}

function loadExamState() {
  if (state.examStateLoaded) return state.examHasSynced;
  state.examStateLoaded = true;
  try {
    const saved = JSON.parse(localStorage.getItem(EXAM_STORAGE_KEY));
    if (!saved) return false;
    const hadRows = Array.isArray(saved.officialExams) || Array.isArray(saved.exams);
    state.officialExams = normalizeExams(
      Array.isArray(saved.officialExams)
        ? saved.officialExams
        : Array.isArray(saved.exams)
          ? saved.exams
          : [],
      new Date(),
    );
    state.customExams = normalizeCustomExams(
      Array.isArray(saved.customExams) ? saved.customExams : [],
      new Date(),
    );
    state.exams = mergeExamLists(state.officialExams, state.customExams, new Date());
    state.examFetchedAt = Number(saved.fetchedAt) || null;
    state.examAuthenticated = Boolean(saved.authenticated);
    state.examHasSynced = hadRows;
    return hadRows || state.customExams.length > 0;
  } catch {
    return false;
  }
}

function persistedGradeState() {
  return {
    schemaVersion: 1,
    grades: state.grades,
    fetchedAt: state.gradeFetchedAt,
    authenticated: state.gradeAuthenticated,
  };
}

function saveGradeState() {
  safeStorageSet(GRADE_STORAGE_KEY, JSON.stringify(persistedGradeState()));
}

function loadGradeState() {
  if (state.gradeStateLoaded) return state.gradeHasSynced;
  state.gradeStateLoaded = true;
  try {
    const saved = JSON.parse(localStorage.getItem(GRADE_STORAGE_KEY));
    if (!saved) return false;
    const hadRows = Array.isArray(saved.grades);
    state.grades = normalizeGrades(hadRows ? saved.grades : []);
    state.gradeFetchedAt = Number(saved.fetchedAt) || null;
    state.gradeAuthenticated = Boolean(saved.authenticated);
    state.gradeHasSynced = hadRows;
    return hadRows;
  } catch {
    return false;
  }
}

function focusEvents() {
  const now = new Date();
  const courseEvents = buildCourseEvents(state.courses, state.anchor, now, {
    leadMinutes: state.reminderSettings.leadMinutes,
    afterStartMinutes: state.reminderSettings.afterStartMinutes,
  }).slice(0, 620);
  const examEvents = buildExamReminderEvents(state.exams, now, {
    leadMinutes: state.reminderSettings.examLeadMinutes,
  });
  const taskEvents = buildTaskReminderEvents(state.tasks, now, {
    nodeTime: "09:00",
    nodeMinutes: 30,
  });
  const dailyCourseEvents = buildDailyCourseReminderEvents(
    state.courses,
    state.anchor,
    now,
    90,
    {
      reminderTime: state.reminderSettings.dailyReminderTime,
      displayMinutes: state.reminderSettings.dailyDisplayMinutes,
      upcomingSummaryForDate: (targetDate) =>
        buildUpcomingScheduleSummary(state.exams, state.tasks, targetDate, 7),
    },
  );
  return [...courseEvents, ...examEvents, ...taskEvents, ...dailyCourseEvents]
    .sort(
      (left, right) =>
        Number(left.notifyAt || left.startAt) -
        Number(right.notifyAt || right.startAt),
    )
    .slice(0, 900);
}

function buildWidgetSnapshot() {
  const now = new Date();
  const todayKey = localDateKey(now);
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const tomorrowKey = localDateKey(tomorrow);
  const courses = Array.isArray(state.courses) ? state.courses : [];
  const currentWeek =
    detectCurrentWeek(courses, now, state.anchor) || state.selectedWeek;
  const formatWidgetCourses = (list) =>
    list.slice(0, 12).map((c) => ({
      name: c.name,
      room: c.room || "",
      period:
        Number(c.startPeriod) === Number(c.endPeriod)
          ? `${c.startPeriod}节`
          : `${c.startPeriod}-${c.endPeriod}节`,
    }));

  const todayList = formatWidgetCourses(
    courses
      .filter((c) => c.dateKey === todayKey)
      .sort((a, b) => Number(a.startPeriod) - Number(b.startPeriod)),
  );
  const tomorrowList = formatWidgetCourses(
    courses
      .filter((c) => c.dateKey === tomorrowKey)
      .sort((a, b) => Number(a.startPeriod) - Number(b.startPeriod)),
  );

  const pendingTasks = sortTasks(state.tasks || [], now)
    .filter((t) => !t.done)
    .slice(0, 20)
    .map((t) => {
      const cd = taskCountdown(t, now);
      return {
        id: t.id,
        title: t.title,
        course: t.course || "",
        due: `${t.dueDate.slice(5)} ${t.dueTime}`,
        badge: cd.label,
        level: cd.level,
      };
    });

  const weekdays = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
  const headerWeek = currentWeek ? `第 ${currentWeek} 周` : "当前学期";
  return {
    updatedAt: Date.now(),
    weekLabel: `${headerWeek} · ${weekdays[now.getDay()]}`,
    courseHeader: "今日课程",
    courses: todayList,
    todayCourses: todayList,
    tomorrowCourses: tomorrowList,
    pendingCount: (state.tasks || []).filter((t) => !t.done).length,
    tasks: pendingTasks,
  };
}

let lastWidgetPayloadJson = "";

function syncWidgetSnapshot() {
  const api = window.GDUTSchedule;
  if (!api?.syncWidgetData) return;
  try {
    const payload = JSON.stringify(buildWidgetSnapshot());
    if (payload === lastWidgetPayloadJson) return;
    lastWidgetPayloadJson = payload;
    api.syncWidgetData(payload);
  } catch {
    // Non-Android browser preview
  }
}

let focusSyncTimer = null;
let lastFocusPayloadJson = "";
const FOCUS_SYNC_DELAY_MS = 300;

function flushFocusSchedule() {
  focusSyncTimer = null;
  const api = window.GDUTSchedule;
  syncWidgetSnapshot();
  if (!api?.syncFocusEvents) return;
  try {
    const payload = JSON.stringify(focusEvents());
    if (payload === lastFocusPayloadJson) return;
    lastFocusPayloadJson = payload;
    api.syncFocusEvents(payload);
  } catch {
    // Browser preview and non-Android shells do not have the native bridge.
  }
}

function syncFocusSchedule() {
  if (!window.GDUTSchedule?.syncFocusEvents) return;
  if (focusSyncTimer !== null) clearTimeout(focusSyncTimer);
  focusSyncTimer = setTimeout(flushFocusSchedule, FOCUS_SYNC_DELAY_MS);
}

function renderFocusStatus(status) {
  if (!status) return;
  state.focusStatus = status;
  const ready = Boolean(status.ready);
  const vendorMode = status.vendorMode || "standard";
  const xiaomi = vendorMode === "xiaomi";
  elements.focusSupport.classList.toggle("ready", ready);
  elements.focusSupport.textContent =
    status.conclusionLabel || (ready ? "系统条件通过，等待上岛确认" : "尚未就绪");

  elements.focusAppVersion.textContent = status.appVersion || "未知版本";

  const device = [status.manufacturer, status.brand, status.model]
    .filter((value, index, values) => value && values.indexOf(value) === index)
    .join(" / ");
  elements.focusDevice.textContent = [
    device || "未知机型",
    status.androidRelease ? `Android ${status.androidRelease} (SDK ${status.sdkInt})` : "",
  ]
    .filter(Boolean)
    .join(" · ");

  elements.focusProtocol.textContent = xiaomi
    ? status.protocol >= 3
      ? `OS3 (${status.protocol})，支持超级岛模板`
      : status.protocol > 0
        ? `OS${status.protocol}，不支持超级岛`
        : "未读取到（0）"
    : "小米专用协议，当前机型不适用";

  elements.focusIslandFeature.textContent =
    !xiaomi
      ? "由当前厂商 SystemUI 决定"
      : status.islandQuerySucceeded === false
      ? "读取失败"
      : status.islandFeature === true
        ? "persist.sys.feature.island = true"
        : status.islandFeature === false
          ? "persist.sys.feature.island = false"
          : "未知";

  elements.focusPermission.textContent =
    !xiaomi
      ? status.sdkInt >= 36
        ? status.promotedNotificationsAllowed === true
          ? "Android promoted ongoing 已允许"
          : status.promotedNotificationsAllowed === false
            ? "Android promoted ongoing 未允许"
            : "Android 实时通知权限读取失败"
        : vendorMode === "originos"
          ? "OriginOS 原子通知字段（场景与系统决定能否上岛）"
          : "当前系统不提供原生实时通知权限"
      : status.focusQuerySucceeded === false
      ? `读取失败 (${status.focusQueryState || "query-failed"}${status.focusQueryError ? `: ${status.focusQueryError}` : ""})`
      : status.permission
        ? "canShowFocus = true"
        : "canShowFocus = false";

  elements.focusCustomPermission.textContent =
    !xiaomi
      ? "不适用"
      : status.customFocusQuerySucceeded === false
      ? `未开放 (${status.customFocusQueryState || "query-failed"}${status.customFocusQueryError ? `: ${status.customFocusQueryError}` : ""})`
      : status.customFocusAllowed === true
        ? "canCustomFocus = true"
        : "canCustomFocus = false";

  elements.focusTemplate.textContent =
    status.focusTemplate === "param_v2"
      ? "小米超级岛 param_v2（v1.7 同款写法）"
      : status.focusTemplate === "originos-superx"
        ? "OriginOS notification.superx（官方字段，需场景/合作）"
        : status.focusTemplate === "coloros-live-update"
          ? "ColorOS 原生 Live Update（API 36）"
      : status.focusTemplate === "native-live-updates"
        ? "原生 Live Updates（API 36）"
        : status.focusTemplate === "standard-notification"
          ? "普通高优先级通知"
          : status.focusTemplate || "未知";

  elements.focusChannel.textContent = !status.notifications
    ? "通知总开关未开启"
    : status.channelEnabled === false
      ? "课程通道已关闭"
      : `${status.channel || "上课焦点提醒"} 可用`;

  elements.focusExactAlarm.textContent =
    status.exactAlarmAllowed === false
      ? "未授权，提醒可能延迟"
      : status.exactAlarmAllowed === true
        ? "已允许精确提醒"
        : "系统版本无需单独授权";

  elements.focusBattery.textContent =
    status.batteryUnrestricted === true
      ? "已允许后台运行"
      : status.batteryUnrestricted === false
        ? "受电池优化限制"
        : "未知";

  elements.focusTestState.textContent =
    status.testNotificationActive === true
      ? "测试通知仍在通知栏；请检查缩小岛与展开岛的自定义内容"
      : "测试通知已收起或已消失";

  const nextEventLabels = {
    course: "课程",
    "exam-day": "考试",
    "exam-soon": "考试",
    "course-day": "明日课程",
  };
  elements.focusNext.textContent = status.nextEvent
    ? `${new Date(status.nextEvent.notifyAt || status.nextEvent.startAt).toLocaleString("zh-CN")} · ${
        nextEventLabels[status.nextEvent.kind] || "提醒"
      } · ${status.nextEvent.content}`
    : "没有尚未结束的课程、考试或次日课程提醒";
  elements.focusNotice.textContent = status.notice || "";
}

function refreshFocusStatus() {
  const api = window.GDUTSchedule;
  if (!api?.requestFocusStatus) {
    renderFocusStatus({
      supported: false,
      ready: false,
      conclusionLabel: "浏览器预览环境",
      protocol: 0,
      permission: false,
      islandFeature: null,
      islandQuerySucceeded: false,
      focusQuerySucceeded: false,
      appVersion: "浏览器预览",
      nextEvent: null,
      notice: "厂商灵动岛/实时通知适配仅在 Android App 内生效。",
    });
    return;
  }

  const requestId = `focus-${Date.now()}`;
  let timeoutId = null;
  const listener = (event) => {
    if (event.detail?.requestId !== requestId) return;
    clearTimeout(timeoutId);
    window.removeEventListener("gdut-focus-status", listener);
    renderFocusStatus(event.detail);
  };
  window.addEventListener("gdut-focus-status", listener);
  timeoutId = window.setTimeout(() => {
    window.removeEventListener("gdut-focus-status", listener);
  }, 15_000);
  try {
    api.requestFocusStatus(requestId);
  } catch {
    clearTimeout(timeoutId);
    window.removeEventListener("gdut-focus-status", listener);
  }
}

function renderAccount() {
  const hasData = state.courses.length > 0;
  const signedIn =
    state.authenticated ||
    state.schoolCourses.length > 0 ||
    state.examAuthenticated ||
    state.gradeAuthenticated;
  elements.accountStatus.textContent = signedIn ? "学校教务已连接" : "未连接学校教务";
  elements.syncStatus.classList.toggle("ready", signedIn);
  elements.loginBtn.textContent = signedIn ? "重新登录学校教务" : "连接学校教务";
  elements.lastSync.textContent =
    hasData && state.fetchedAt
      ? `最近同步：${new Date(state.fetchedAt).toLocaleString("zh-CN")}`
      : "尚未同步课表。";
  elements.clearData.disabled =
    !hasData &&
    !state.exams.length &&
    !state.grades.length &&
    !state.customCourseRules.length;
  elements.mineError.textContent = state.error;
}

function updateFocusWeekChip() {
  for (const button of elements.focusWeekStrip.querySelectorAll("[data-week]")) {
    const active = Number(button.dataset.week) === state.selectedWeek;
    button.classList.toggle("active", active);
    button.setAttribute("aria-current", active ? "true" : "false");
  }
}

function mondayForDisplayWeek(week) {
  const anchoredMonday = mondayForWeek(week);
  if (anchoredMonday) {
    return new Date(
      anchoredMonday.getFullYear(),
      anchoredMonday.getMonth(),
      anchoredMonday.getDate(),
    );
  }
  const monday = new Date(SEMESTER_START_MONDAY);
  monday.setDate(monday.getDate() + (Number(week || 1) - 1) * 7);
  return monday;
}

function weekDayMetadata(week) {
  const weekdays = ["一", "二", "三", "四", "五", "六", "日"];
  const monday = mondayForDisplayWeek(week);
  const todayKey = localDateKey(new Date());
  return weekdays.map((day, index) => {
    const date = new Date(
      monday.getFullYear(),
      monday.getMonth(),
      monday.getDate() + index,
    );
    const dateKey = localDateKey(date);
    return {
      day,
      date,
      dateKey,
      isToday: dateKey === todayKey,
      shortDate: `${date.getMonth() + 1}/${date.getDate()}`,
    };
  });
}

function weekContainingDateKey(dateKey) {
  const target = parseDateKey(dateKey);
  if (!target) return null;
  const targetDay = new Date(
    target.getFullYear(),
    target.getMonth(),
    target.getDate(),
  );
  for (let week = 1; week <= 30; week += 1) {
    const monday = mondayForDisplayWeek(week);
    const nextMonday = new Date(
      monday.getFullYear(),
      monday.getMonth(),
      monday.getDate() + 7,
    );
    if (targetDay >= monday && targetDay < nextMonday) return week;
  }
  return null;
}

function examWeekNumbers(exams = state.exams) {
  return [
    ...new Set(
      exams
        .map((exam) => weekContainingDateKey(exam.date))
        .filter((week) => Number.isInteger(week) && week > 0),
    ),
  ].sort((left, right) => left - right);
}

function examsForDays(exams, days) {
  const dateKeys = new Set(days.map((day) => day.dateKey));
  return (exams || [])
    .filter((exam) => dateKeys.has(exam.date))
    .sort(
      (left, right) =>
        Number(left.startAt ?? Number.POSITIVE_INFINITY) -
          Number(right.startAt ?? Number.POSITIVE_INFINITY) ||
        String(left.course || "").localeCompare(String(right.course || ""), "zh-CN"),
    );
}

function renderDayHeads(metadata, examsByDate = new Map(), tasksByDate = new Map()) {
  return metadata
    .map((day) => {
      const dayExams = examsByDate.get(day.dateKey) || [];
      const dayTasks = tasksByDate.get(day.dateKey) || [];
      const examLabel = dayExams.map((exam) => exam.course).filter(Boolean).join("、");
      const taskLabel = dayTasks.map((task) => task.title).filter(Boolean).join("、");
      const titles = [
        examLabel ? `考试：${examLabel}` : "",
        taskLabel ? `DDL：${taskLabel}` : "",
      ].filter(Boolean);
      return `<div class="day-head${day.isToday ? " is-today" : ""}${dayExams.length ? " has-exam" : ""}${dayTasks.length ? " has-task" : ""}" data-date-key="${day.dateKey}"${titles.length ? ` title="${escapeHtml(titles.join(" · "))}"` : ""}><strong>周${day.day}</strong><span>${day.shortDate}</span>${dayExams.length ? `<small class="exam-day-badge" aria-label="${escapeHtml(`当天有 ${dayExams.length} 场考试`)}">${dayExams.length > 1 ? dayExams.length : "考"}</small>` : ""}${dayTasks.length ? `<small class="task-day-badge" aria-label="${escapeHtml(`当天有 ${dayTasks.length} 项截止`)}">${dayTasks.length > 1 ? `DDL×${dayTasks.length}` : "DDL"}</small>` : ""}</div>`;
    })
    .join("");
}

function courseEndForDate(course, date) {
  if (!date) return null;
  const endClock =
    PERIOD_TIMES.find((item) => item.period === Number(course.endPeriod))?.end ||
    "";
  const match = endClock.match(/^(\d{2}):(\d{2})$/);
  if (!match) return null;
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
    Number(match[1]),
    Number(match[2]),
  );
}

function isCoursePast(course, date, now = new Date()) {
  const end = courseEndForDate(course, date);
  return Boolean(end && end.getTime() < now.getTime());
}

function refreshScheduleTemporalStyles() {
  const todayKey = localDateKey(new Date());
  for (const element of elements.timetableGrid.querySelectorAll("[data-date-key]")) {
    element.classList.toggle("is-today", element.dataset.dateKey === todayKey);
  }
  const now = new Date();
  for (const block of elements.timetableGrid.querySelectorAll(".course-block")) {
    const column = block.closest(".day-column");
    const date = parseDateKey(column?.dataset.dateKey);
    const endPeriod = Number(block.dataset.endPeriod);
    block.classList.toggle(
      "is-past",
      isCoursePast({ endPeriod }, date, now),
    );
  }
  for (const block of elements.timetableGrid.querySelectorAll(".exam-block")) {
    const endAt = Number(block.dataset.endAt);
    const ended = Number.isFinite(endAt) && endAt > 0 && endAt <= now.getTime();
    block.classList.toggle("is-past", ended);
  }
}

function examGridEntries(dayExams) {
  return (dayExams || [])
    .map((exam, index) => {
      const range = examPeriodRange(exam, PERIOD_TIMES);
      return range ? { exam, range, index } : null;
    })
    .filter(Boolean);
}

function stackCardMeta(stackIndex, stackSize, kind, name) {
  if (!Number.isInteger(stackIndex) || stackSize < 2) {
    return { className: "", attrs: "" };
  }
  const front = stackIndex === 0;
  return {
    className: ` stack-card ${front ? "is-stack-front" : "is-stack-back"}`,
    attrs: ` data-stack-index="${stackIndex}" data-stack-kind="${kind}" data-stack-name="${escapeHtml(name)}" aria-hidden="${front ? "false" : "true"}" tabindex="${front ? "0" : "-1"}"`,
  };
}

function courseBlockMarkup(course, courseIndex, options = {}) {
  const periodCount = Math.max(course.endPeriod - course.startPeriod + 1, 1);
  const compact = periodCount <= 1;
  const stacked = Number.isInteger(options.stackIndex);
  const stackMeta = stackCardMeta(
    options.stackIndex,
    options.stackSize,
    "course",
    course.name,
  );
  const label = `${course.name}，${course.room || "地点待定"}，${formatCourseTime(course)}`;
  const past = options.past ?? false;
  return `<article class="course-block${compact ? " compact" : ""}${course.source === "custom" ? " custom-course" : ""}${past ? " is-past" : ""}${stackMeta.className}" data-course-order="${Math.min(courseIndex, 8)}" data-course-index="${courseIndex}" data-start-period="${course.startPeriod}" data-end-period="${course.endPeriod}" data-period-count="${periodCount}" role="button"${stackMeta.attrs || ' tabindex="0"'} aria-label="${escapeHtml(label)}">
    ${stacked ? `<span class="stack-kind-badge course-stack-kind">课程</span>` : ""}
    <strong>${escapeHtml(course.name)}</strong>
    <span class="course-room">${escapeHtml(course.room || "地点待定")}</span>
    ${course.source === "custom" ? `<span class="course-source-mark">自定义</span>` : ""}
  </article>`;
}

function examBlockMarkup(exam, range, examIndex, options = {}) {
  const countdown = examCountdown(exam, new Date());
  const periodCount = Math.max(range.endPeriod - range.startPeriod + 1, 1);
  const stackMeta = stackCardMeta(
    options.stackIndex,
    options.stackSize,
    "exam",
    exam.course,
  );
  const label = [
    exam.course,
    "考试",
    exam.time || "时间待定",
    exam.location || "地点待定",
  ].join("，");
  return `<article class="course-block exam-block${periodCount <= 1 ? " compact" : ""}${countdown.ended ? " is-past" : ""}${exam.source === "custom" ? " custom-exam" : ""}${stackMeta.className}" data-course-order="${Math.min(examIndex, 8)}" data-exam-id="${escapeHtml(exam.id)}" data-start-period="${range.startPeriod}" data-end-period="${range.endPeriod}" data-period-count="${periodCount}" data-end-at="${Number(exam.endAt) || 0}" role="button"${stackMeta.attrs || ' tabindex="0"'} aria-label="${escapeHtml(label)}">
    <span class="exam-block-label stack-kind-badge">考试</span>
    <strong>${escapeHtml(exam.course)}</strong>
    <span class="exam-block-time">${escapeHtml(exam.time || "时间待定")}</span>
  </article>`;
}

function setTimetableStackFront(stack, requestedIndex) {
  const cards = [...stack.querySelectorAll(":scope > .stack-card")];
  if (cards.length < 2) return;
  const count = cards.length;
  const frontIndex = ((Number(requestedIndex) % count) + count) % count;
  cards.forEach((card, index) => {
    const distance = (index - frontIndex + count) % count;
    const front = distance === 0;
    card.classList.toggle("is-stack-front", front);
    card.classList.toggle("is-stack-back", !front);
    card.style.setProperty("--stack-offset-y", `${Math.min(distance, 3) * 5}px`);
    card.style.setProperty(
      "--stack-scale",
      String(Math.max(1 - Math.min(distance, 3) * 0.035, 0.88)),
    );
    card.style.setProperty("--stack-z", String(12 - distance));
    card.dataset.stackDistance = String(distance);
    card.setAttribute("aria-hidden", front ? "false" : "true");
    card.tabIndex = front ? 0 : -1;
  });

  const frontCard = cards[frontIndex];
  const periodCount = Math.max(Number(frontCard.dataset.periodCount) || 1, 1);
  stack.style.setProperty("--stack-height", `${periodCount * 54 - 6}px`);
  stack.dataset.frontIndex = String(frontIndex);
  stack.dataset.frontKind = frontCard.dataset.stackKind || "";
  stack.setAttribute(
    "aria-label",
    `重叠安排，当前显示${frontCard.dataset.stackKind === "exam" ? "考试" : "课程"}：${frontCard.dataset.stackName || ""}`,
  );

  const next = cards[(frontIndex + 1) % count];
  const cycleButton = stack.querySelector('[data-stack-direction="cycle"]');
  const describe = (card) =>
    `${card.dataset.stackKind === "exam" ? "考试" : "课程"}“${card.dataset.stackName || ""}”`;
  if (cycleButton) {
    cycleButton.setAttribute("aria-label", `将${describe(next)}移到上层`);
    cycleButton.title = `切换到${describe(next)}`;
  }
}

function switchTimetableStack(stack) {
  const current = Number(stack?.dataset.frontIndex) || 0;
  setTimetableStackFront(stack, current + 1);
}

function loadWeekendMode() {
  try {
    const saved = localStorage.getItem(WEEKEND_STORAGE_KEY);
    if (saved === "auto" || saved === "show" || saved === "hide") return saved;
  } catch {}
  return "auto";
}

function saveWeekendMode(mode) {
  state.weekendMode = mode;
  try {
    localStorage.setItem(WEEKEND_STORAGE_KEY, mode);
  } catch {}
}

function weekHasWeekendActivity(weekCourses, days, examsByDate) {
  if ((weekCourses || []).some((course) => Number(course.weekday) >= 6)) {
    return true;
  }
  const sat = days[5];
  const sun = days[6];
  if (sat?.isToday || sun?.isToday) return true;
  if (sat && (examsByDate.get(sat.dateKey) || []).length > 0) return true;
  if (sun && (examsByDate.get(sun.dateKey) || []).length > 0) return true;
  return false;
}

function shouldCollapseWeekend(weekCourses, days, examsByDate) {
  if (state.weekendMode === "show") return false;
  if (state.weekendMode === "hide") return true;
  return !weekHasWeekendActivity(weekCourses, days, examsByDate);
}

function courseStartForDate(course, date) {
  const period = PERIOD_TIMES.find(
    (item) => item.period === Number(course?.startPeriod),
  );
  if (!period || !date) return null;
  const [hour, minute] = period.start.split(":").map(Number);
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
    hour,
    minute,
    0,
    0,
  ).getTime();
}

function buildTodayFocusItems(now = new Date()) {
  const todayKey = localDateKey(now);
  const todayDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const nowMs = now.getTime();
  const items = [];

  for (const course of state.courses) {
    if (course.dateKey !== todayKey) continue;
    const startAt = courseStartForDate(course, todayDate);
    const endAt = courseEndForDate(course, todayDate);
    const startClock =
      PERIOD_TIMES.find((p) => p.period === Number(course.startPeriod))?.start || "";
    const status =
      endAt != null && nowMs >= endAt
        ? "past"
        : startAt != null && nowMs >= startAt
          ? "live"
          : "upcoming";
    items.push({
      kind: "course",
      course,
      title: course.name,
      time: startClock,
      room: course.room || "地点待定",
      startAt: startAt ?? Number.POSITIVE_INFINITY,
      status,
    });
  }

  for (const exam of state.exams) {
    if (exam.date !== todayKey) continue;
    const countdown = examCountdown(exam, now);
    const startAt = Number.isFinite(exam.startAt)
      ? Number(exam.startAt)
      : Number.POSITIVE_INFINITY;
    const status = countdown.ended
      ? "past"
      : Number.isFinite(exam.startAt) && nowMs >= Number(exam.startAt)
        ? "live"
        : "upcoming";
    items.push({
      kind: "exam",
      exam,
      title: `${exam.course}（考试）`,
      time: (exam.time || "").split("-")[0] || "今日",
      room: exam.location || "考场待定",
      startAt,
      status,
    });
  }

  for (const task of state.tasks || []) {
    if (task.done || task.dueDate !== todayKey) continue;
    items.push({
      kind: "task",
      task,
      title: `${task.title}（DDL）`,
      time: task.dueTime || "23:59",
      room: task.course || "今日截止",
      startAt: Number.isFinite(task.dueAt) ? Number(task.dueAt) : Number.POSITIVE_INFINITY,
      status: Number.isFinite(task.dueAt) && nowMs >= Number(task.dueAt) ? "past" : "upcoming",
    });
  }

  return items.sort((a, b) => a.startAt - b.startAt);
}

function nextTomorrowPeek(now = new Date()) {
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const tomorrowKey = localDateKey(tomorrow);
  const tomorrowCourses = state.courses
    .filter((course) => course.dateKey === tomorrowKey)
    .sort((a, b) => Number(a.startPeriod) - Number(b.startPeriod));
  if (tomorrowCourses.length) {
    const first = tomorrowCourses[0];
    const startClock =
      PERIOD_TIMES.find((p) => p.period === Number(first.startPeriod))?.start || "";
    const prefix = tomorrowCourses.length > 1 ? `明天共 ${tomorrowCourses.length} 节 · 首节` : "明天";
    return `${prefix} ${startClock} ${first.name}${first.room ? ` · ${first.room}` : ""}`;
  }
  const tomorrowExams = state.exams.filter((exam) => exam.date === tomorrowKey);
  if (tomorrowExams.length) {
    const first = tomorrowExams[0];
    return `明天考试 ${first.time || ""} ${first.course}`.trim();
  }
  return "明天也暂无安排，好好休息";
}

function renderTodayBanner(hasData) {
  if (!hasData) {
    state.todayItems = [];
    elements.todayBanner.classList.add("hidden");
    elements.todayBanner.innerHTML = "";
    return;
  }

  const now = new Date();
  const items = buildTodayFocusItems(now);
  state.todayItems = items;
  elements.todayBanner.classList.remove("hidden");

  if (!items.length) {
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const tomorrowKey = localDateKey(tomorrow);
    const tomorrowCourses = state.courses
      .filter((course) => course.dateKey === tomorrowKey)
      .sort((a, b) => Number(a.startPeriod) - Number(b.startPeriod));
    if (tomorrowCourses.length) {
      const tomorrowChips = tomorrowCourses
        .map((course) => {
          const startClock =
            PERIOD_TIMES.find((p) => p.period === Number(course.startPeriod))?.start || "";
          return `<span class="today-focus-chip" role="listitem"><small>${escapeHtml(startClock)}</small><strong>${escapeHtml(course.name)}</strong></span>`;
        })
        .join("");
      const stripClass = tomorrowCourses.length > 2 ? "today-focus-strip is-scrollable" : "today-focus-strip";
      elements.todayBanner.innerHTML = `
        <div class="${stripClass}" role="list">
          <span class="today-focus-badge is-done">今日无课</span>
          <span class="today-focus-chip is-tomorrow-tag"><small>明日</small></span>
          ${tomorrowChips}
        </div>
      `;
    } else {
      elements.todayBanner.innerHTML = `
        <div class="today-focus-head">
          <div class="today-focus-lead">
            <span class="today-focus-badge is-done">今日无课</span>
            <span class="today-focus-summary">${escapeHtml(nextTomorrowPeek(now))}</span>
          </div>
        </div>
      `;
    }
    bindTodayStripFade();
    return;
  }

  const liveItem = items.find((item) => item.status === "live");
  const nextItem = items.find((item) => item.status === "upcoming");
  const remainingCount = items.filter((item) => item.status !== "past").length;
  const focus = liveItem || nextItem;

  let badgeClass = "today-focus-badge";
  let badgeText = "今日安排";
  let summaryText = "";
  let countText = "";

  if (liveItem) {
    badgeClass += liveItem.kind === "exam" ? " is-exam" : " is-live";
    badgeText = liveItem.kind === "exam" ? "考试中" : "上课中";
    summaryText = `${liveItem.title} · ${liveItem.room}`;
    countText = remainingCount > 1 ? `剩余 ${remainingCount} 项` : "当前进行";
  } else if (nextItem) {
    if (nextItem.kind === "exam") badgeClass += " is-exam";
    badgeText = nextItem.time ? `下节 ${nextItem.time}` : "待进行";
    summaryText = `${nextItem.title} · ${nextItem.room}`;
    countText = `今日剩 ${remainingCount} / ${items.length}`;
  } else {
    badgeClass += " is-done";
    badgeText = "今日已完成";
    summaryText = `今天 ${items.length} 项安排已全部结束`;
    countText = nextTomorrowPeek(now).startsWith("明天 ") ? "明天有课" : "";
  }

  const chips = items
    .map((item, idx) => {
      const classes = [
        "today-focus-chip",
        item.status === "live" ? "is-live" : "",
        item.status === "past" ? "is-past" : "",
        item.kind === "exam" ? "is-exam" : "",
        item.kind === "task" ? "is-task" : "",
      ]
        .filter(Boolean)
        .join(" ");
      return `<button class="${classes}" type="button" data-today-index="${idx}">
        <small>${escapeHtml(item.time || "—")}</small>
        <strong>${escapeHtml(item.title)}</strong>
        <small>${escapeHtml(item.room)}</small>
      </button>`;
    })
    .join("");

  const stripClass = items.length > 3 ? "today-focus-strip is-scrollable" : "today-focus-strip";
  elements.todayBanner.innerHTML = `
    <div class="today-focus-head">
      <div class="today-focus-lead">
        <span class="${badgeClass}">${escapeHtml(badgeText)}</span>
        <span class="today-focus-summary">${escapeHtml(summaryText)}</span>
      </div>
      ${countText ? `<span class="today-focus-count">${escapeHtml(countText)}</span>` : ""}
    </div>
    <div class="${stripClass}" role="list">${chips}</div>
  `;
  bindTodayStripFade();
}

function bindTodayStripFade() {
  const strip = elements.todayBanner?.querySelector(".today-focus-strip.is-scrollable");
  if (!strip) return;
  const syncFade = () => {
    const sl = strip.scrollLeft;
    const max = strip.scrollWidth - strip.clientWidth;
    strip.classList.toggle("is-scrolled", sl > 4 && sl < max - 4);
    strip.classList.toggle("at-end", sl >= max - 4 && max > 4);
  };
  strip.addEventListener("scroll", syncFade, { passive: true });
  requestAnimationFrame(syncFade);
}

function renderTimetableGrid(weekCourses, days, examsByDate = new Map(), { collapseWeekend = false } = {}) {
  const visibleDays = collapseWeekend ? days.slice(0, 5) : days;
  elements.timetableGrid.classList.toggle("is-weekdays-only", collapseWeekend);
  let rows = `<div class="time-rail">`;
  for (const { period, start, end } of PERIOD_TIMES) {
    rows += `<div class="time-cell"><strong>${period}</strong><span>${start}</span><span>${end}</span></div>`;
  }
  rows += `</div>`;
  let dayColumns = `<div class="day-columns">`;
  for (const [index, dayInfo] of visibleDays.entries()) {
    const weekday = index + 1;
    const dayCourses = (weekCourses || []).filter(
      (course) => course.weekday === weekday,
    );
    const dayExamEntries = examGridEntries(examsByDate.get(dayInfo.dateKey) || []);
    dayColumns += `<div class="day-column${dayInfo.isToday ? " is-today" : ""}" data-date-key="${dayInfo.dateKey}">`;
    for (const { period } of PERIOD_TIMES) {
      const coveringCourses = dayCourses.filter(
        (item) => item.startPeriod <= period && item.endPeriod >= period,
      );
      const startingCourses = coveringCourses.filter(
        (item) => item.startPeriod === period,
      );
      const hasCourse = coveringCourses.length > 0;
      const startsHere = startingCourses.length > 0;
      const covered = hasCourse && !startsHere;
      const startingExams = dayExamEntries.filter(
        ({ range }) => range.startPeriod === period,
      );
      const stackSize = startingExams.length + startingCourses.length;
      dayColumns += `<div class="grid-cell${hasCourse ? " has-course" : ""}${startsHere ? " course-start" : ""}${covered ? " covered" : ""}${startingExams.length ? " has-exam" : ""}" data-day="${dayInfo.day}" data-period="${period}">`;
      if (stackSize >= 2) {
        const firstIsExam = startingExams.length > 0;
        const firstLabel = firstIsExam
          ? `考试：${startingExams[0].exam.course}`
          : `课程：${startingCourses[0].name}`;
        const stackName = [
          ...startingExams.map(({ exam }) => `考试 ${exam.course}`),
          ...startingCourses.map((item) => `课程 ${item.name}`),
        ].join("、");
        dayColumns += `<div class="block-stack" data-stack-key="${dayInfo.dateKey}-${period}" data-stack-size="${stackSize}" data-front-index="0" data-front-kind="${firstIsExam ? "exam" : "course"}" role="group" aria-label="${escapeHtml(`重叠安排，当前显示${firstLabel}`)}" title="${escapeHtml(stackName)}">`;
        startingExams.forEach((entry, stackIndex) => {
          dayColumns += examBlockMarkup(entry.exam, entry.range, entry.index, {
            stackIndex,
            stackSize,
          });
        });
        startingCourses.forEach((courseItem, offset) => {
          const courseIndex = (weekCourses || []).indexOf(courseItem);
          dayColumns += courseBlockMarkup(courseItem, courseIndex, {
            stackIndex: startingExams.length + offset,
            stackSize,
            past: isCoursePast(courseItem, dayInfo.date),
          });
        });
        dayColumns += `<div class="stack-controls" role="group" aria-label="切换重叠安排">
          <button data-stack-direction="cycle" type="button" aria-label="切换重叠卡片">↻</button>
        </div></div>`;
      } else if (startsHere) {
        const courseItem = startingCourses[0];
        const courseIndex = (weekCourses || []).indexOf(courseItem);
        dayColumns += courseBlockMarkup(courseItem, courseIndex, {
          past: isCoursePast(courseItem, dayInfo.date),
        });
      } else if (startingExams.length === 1) {
        const entry = startingExams[0];
        dayColumns += examBlockMarkup(entry.exam, entry.range, entry.index);
      }
      dayColumns += `</div>`;
    }
    dayColumns += `</div>`;
  }
  dayColumns += `</div>`;
  const tasksByDate = new Map();
  for (const task of state.tasks || []) {
    if (task.done || !task.dueDate) continue;
    if (!tasksByDate.has(task.dueDate)) tasksByDate.set(task.dueDate, []);
    tasksByDate.get(task.dueDate).push(task);
  }
  elements.timetableGrid.innerHTML = `
    <div class="timetable-head">
      <div class="time-label">节次</div>
      <div class="day-heads">${renderDayHeads(visibleDays, examsByDate, tasksByDate)}</div>
    </div>
    <div class="timetable-body">${rows}${dayColumns}</div>
  `;
  for (const block of elements.timetableGrid.querySelectorAll("[data-course-order]")) {
    block.style.setProperty("--course-order", block.dataset.courseOrder);
  }
  for (const stack of elements.timetableGrid.querySelectorAll(".block-stack")) {
    setTimetableStackFront(stack, 0);
  }
}

function renderEmptyGrid(days = weekDayMetadata(state.selectedWeek || 1), examsByDate = new Map(), options = {}) {
  renderTimetableGrid([], days, examsByDate, options);
}

function showCourseDialog(course) {
  if (!course) return;
  const weekdayLabels = ["", "周一", "周二", "周三", "周四", "周五", "周六", "周日"];
  const monday = mondayForWeek(course.week);
  const courseDate = monday
    ? new Date(
        monday.getFullYear(),
        monday.getMonth(),
        monday.getDate() + course.weekday - 1,
      )
    : null;
  const start = PERIOD_TIMES.find((item) => item.period === course.startPeriod);
  const end = PERIOD_TIMES.find((item) => item.period === course.endPeriod);

  elements.courseDay.textContent = [
    `第 ${course.week} 周`,
    weekdayLabels[course.weekday] || "",
    course.dateKey ? course.dateKey : courseDate ? formatDate(courseDate) : "",
    course.source === "custom"
      ? course.recurring
        ? "自定义 · 每周重复"
        : "自定义 · 单次"
      : "",
  ]
    .filter(Boolean)
    .join(" · ");
  elements.courseTitle.textContent = course.name || "未命名课程";
  elements.courseRoom.textContent = course.room || "地点待定";
  elements.courseTime.textContent = [
    formatCourseTime(course),
    start && end ? `${start.start} - ${end.end}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  elements.courseTeacher.textContent = course.teacher || "未填写";
  elements.courseClasses.textContent = course.classes || "未填写";
  elements.courseContent.textContent = course.content || "";
  elements.courseContentRow.classList.toggle("hidden", !course.content);
  state.activeCourseOccurrence = course;
  const todayKey = localDateKey(new Date());
  const occurrenceDate =
    course.dateKey ||
    (courseDate ? localDateKey(courseDate) : "");
  const canDelete = Boolean(occurrenceDate && occurrenceDate >= todayKey);
  elements.deleteCourseOccurrence.classList.toggle("hidden", !canDelete);
  elements.deleteCourseOccurrence.textContent =
    course.source === "custom" ? "删除本次自定义课程" : "删除本次学校课程";
  openDialog(elements.courseDialog);
}

function render() {
  const courseWeeks = [
    ...new Set(state.courses.map((course) => course.week).filter(Boolean)),
  ].sort((a, b) => a - b);
  const availableWeeks = [
    ...new Set([...courseWeeks, ...examWeekNumbers(state.exams)]),
  ].sort((a, b) => a - b);
  const hasCourseData = courseWeeks.length > 0;
  const hasData = availableWeeks.length > 0;
  state.availableWeeks = availableWeeks;

  if (!state.selectedWeek || (hasData && !availableWeeks.includes(state.selectedWeek))) {
    const candidate =
      (hasCourseData &&
        detectCurrentWeek(state.courses, new Date(), state.anchor)) ||
      weekContainingDateKey(localDateKey(new Date())) ||
      availableWeeks[0] ||
      9;
    state.selectedWeek =
      hasData && !availableWeeks.includes(candidate)
        ? availableWeeks.reduce((nearest, week) =>
            Math.abs(week - candidate) < Math.abs(nearest - candidate) ? week : nearest,
          )
        : candidate;
  }

  const weekCourses = hasCourseData
    ? coursesForWeek(state.courses, state.selectedWeek)
    : [];
  const days = weekDayMetadata(state.selectedWeek);
  const weekExams = examsForDays(state.exams, days);
  const examsByDate = new Map();
  for (const exam of weekExams) {
    if (!examsByDate.has(exam.date)) examsByDate.set(exam.date, []);
    examsByDate.get(exam.date).push(exam);
  }
  state.currentWeekCourses = weekCourses;
  const monday = mondayForDisplayWeek(state.selectedWeek);
  elements.weekHeading.textContent = `第 ${state.selectedWeek} 周`;
  elements.weekRange.textContent = `${formatDate(monday)} - ${formatDate(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6))}`;
  elements.recordCount.textContent = hasData
    ? [
        hasCourseData ? `${state.courses.length} 条课程` : "",
        state.exams.length ? `${state.exams.length} 场考试` : "",
      ]
        .filter(Boolean)
        .join(" · ")
    : "尚未同步";
  const hasWeekend = weekHasWeekendActivity(weekCourses, days, examsByDate);
  const collapseWeekend = hasData && shouldCollapseWeekend(weekCourses, days, examsByDate);
  if (elements.timetableModeHint) {
    elements.timetableModeHint.textContent = collapseWeekend
      ? "工作日 5 天视图（周末已折叠）"
      : "7 天同屏显示";
  }
  if (elements.weekendToggle) {
    elements.weekendToggle.classList.toggle("hidden", !hasData);
    elements.weekendToggle.classList.toggle("is-collapsed", collapseWeekend);
    elements.weekendToggle.textContent = collapseWeekend
      ? "显示周末"
      : hasWeekend && state.weekendMode === "auto"
        ? "收起周末"
        : "仅看工作日";
  }
  renderTodayBanner(hasData);

  if (!hasData) {
    elements.scheduleState.textContent =
      "课表尚未同步。你可以前往“我的”登录学校教务，或进入“自定义课表”先添加本地课程。";
    elements.scheduleState.classList.remove("hidden");
    renderEmptyGrid(days, examsByDate, { collapseWeekend: false });
  } else {
    const weekPrefix =
      state.selectedWeek === state.anchor?.week
        ? "当前周"
        : `第 ${state.selectedWeek} 周`;
    elements.scheduleState.textContent = [
      weekPrefix,
      weekCourses.length ? `${weekCourses.length} 门课程` : "",
      weekExams.length ? `${weekExams.length} 场考试` : "",
    ]
      .filter(Boolean)
      .join(" · ");
    elements.scheduleState.classList.remove("hidden");
    renderTimetableGrid(weekCourses, days, examsByDate, { collapseWeekend });
  }

  if (hasData) {
    elements.focusWeekStrip.innerHTML = availableWeeks
      .map(
        (week) =>
          `<button class="week-chip${week === state.selectedWeek ? " active" : ""}" data-week="${week}" type="button">${week}周</button>`,
      )
      .join("");
    const activeChip = elements.focusWeekStrip.querySelector(
      `[data-week="${state.selectedWeek}"]`,
    );
    if (activeChip) {
      const strip = elements.focusWeekStrip;
      strip.scrollLeft = activeChip.offsetLeft - strip.clientWidth / 2 + activeChip.clientWidth / 2;
    }
  } else {
    elements.focusWeekStrip.innerHTML = "";
  }

  renderBackgroundPreview();
  renderAccount();
  finishLoading();
}


function consumeApiPayload(payload, { preserveView = false } = {}) {
  const [records, calendarRows, anchorMetadata] = payload;
  const courses = normalizeCourses(records || []);
  if (!courses.length) throw new Error("接口没有返回任何课程。");

  const anchoredWeek =
    Number(anchorMetadata?.week ?? anchorMetadata?.zc ?? anchorMetadata) || null;
  const selectedWeek = anchoredWeek || null;
  const monday = getWeekAnchor(calendarRows || []);
  state.schoolCourses = courses;
  state.anchor = monday && selectedWeek ? { week: selectedWeek, monday } : null;
  ensureCourseAnchor();
  refreshCourseOccurrences();
  const hiddenReconcile = reconcileHiddenSchoolCourses();
  state.selectedWeek = null;
  state.fetchedAt = Date.now();
  state.authenticated = true;
  state.hasSynced = true;
  state.error = "";
  saveState();
  render();
  if (!preserveView) setView("schedule");
  if (hiddenReconcile.present.length) {
    setTimeout(() => openRestoreSchoolDialog(hiddenReconcile.present), 80);
  } else {
    state.pendingRestoreHidden = [];
  }
  if (hiddenReconcile.removed > 0) {
    toast(`已清理 ${hiddenReconcile.removed} 条学校已不存在的隐藏记录`);
  }
}

function consumeApiText(text, options) {
  return consumeApiPayload(parseApiResponse(text), options);
}

function consumeBridgeResponse(text, options) {
  const envelope = JSON.parse(text);
  const merged = mergeSemesterWithWeek(envelope.full, envelope.calendar);
  const week = Number(envelope.week) || merged.week || 9;
  return consumeApiPayload([merged.records, merged.calendarRows, week], options);
}

function requestTimetableViaBridge() {
  const api = window.GDUTSchedule;
  if (!api?.fetchTimetable) return null;
  const requestId = `schedule-${Date.now()}`;

  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      window.removeEventListener("gdut-timetable", listener);
      reject(new Error("读取课表超时，请重新登录。"));
    }, 35_000);

    const listener = (event) => {
      const detail = event.detail;
      if (detail?.requestId !== requestId) return;
      clearTimeout(timeout);
      window.removeEventListener("gdut-timetable", listener);
      if (detail.success) resolve(detail.text);
      else reject(new Error(detail.message || "课表读取失败。"));
    };

    window.addEventListener("gdut-timetable", listener);
    try {
      api.fetchTimetable(SEMESTER, requestId);
    } catch (error) {
      clearTimeout(timeout);
      window.removeEventListener("gdut-timetable", listener);
      reject(error);
    }
  });
}

function requestExamsViaBridge() {
  const api = window.GDUTSchedule;
  if (!api?.fetchExams) return null;
  const requestId = `exams-${Date.now()}`;

  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      window.removeEventListener("gdut-exams", listener);
      reject(new Error("读取考试安排超时，请重新登录。"));
    }, 35_000);

    const listener = (event) => {
      const detail = event.detail;
      if (detail?.requestId !== requestId) return;
      clearTimeout(timeout);
      window.removeEventListener("gdut-exams", listener);
      if (detail.success) resolve(detail.text);
      else reject(new Error(detail.message || "考试安排读取失败。"));
    };

    window.addEventListener("gdut-exams", listener);
    try {
      api.fetchExams(SEMESTER, requestId);
    } catch (error) {
      clearTimeout(timeout);
      window.removeEventListener("gdut-exams", listener);
      reject(error);
    }
  });
}

function consumeExamText(text) {
  state.officialExams = parseExamResponse(text, new Date());
  state.exams = mergeExamLists(
    state.officialExams,
    state.customExams,
    new Date(),
  );
  state.examFetchedAt = Date.now();
  state.examAuthenticated = true;
  state.examHasSynced = true;
  state.examError = "";
  state.authenticated = true;
  saveExamState();
  syncFocusSchedule();
  renderAccount();
  render();
  renderExams();
}

async function fetchExamsFromWebView() {
  const epoch = state.dataEpoch;
  const bridgeResult = requestExamsViaBridge();
  if (!bridgeResult) {
    throw new Error("当前环境没有学校登录会话，请使用 Android 安装包。");
  }
  const text = await bridgeResult;
  if (epoch !== state.dataEpoch) return;
  consumeExamText(text);
}

async function syncExams({ silent = false } = {}) {
  if (state.examSyncing) return;
  state.examSyncing = true;
  state.examError = "";
  renderExams();
  try {
    await fetchExamsFromWebView();
    if (!silent) toast("考试安排已更新");
  } catch (error) {
    state.examError = error.message || String(error);
    if (/登录|认证|会话/.test(state.examError)) {
      state.examAuthenticated = false;
    }
    if (!silent) toast(state.examError);
  } finally {
    state.examSyncing = false;
    renderExams();
  }
}

async function maybeSyncExams() {
  if (
    state.view !== "exams" ||
    state.examSyncing ||
    state.examError ||
    !window.GDUTSchedule?.fetchExams
  ) {
    return;
  }
  const connected =
    state.authenticated || state.examAuthenticated || state.courses.length > 0;
  const stale =
    !state.examHasSynced ||
    !state.examFetchedAt ||
    Date.now() - Number(state.examFetchedAt) > EXAM_AUTO_REFRESH_MS;
  if (connected && stale) {
    await syncExams({ silent: true });
  }
}

async function refreshExamRemindersOnLaunch() {
  if (state.examSyncing || !window.GDUTSchedule?.fetchExams) return;
  const connected =
    state.authenticated || state.examAuthenticated || state.courses.length > 0;
  if (!connected) return;
  const stale =
    !state.examHasSynced ||
    !state.examFetchedAt ||
    Date.now() - Number(state.examFetchedAt) > EXAM_AUTO_REFRESH_MS;
  if (stale) {
    await syncExams({ silent: true });
  } else {
    syncFocusSchedule();
  }
}

function requestGradesViaBridge() {
  const api = window.GDUTSchedule;
  if (!api?.fetchGrades) return null;
  const requestId = `grades-${Date.now()}`;

  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      window.removeEventListener("gdut-grades", listener);
      reject(new Error("读取全学期成绩超时，请重新登录。"));
    }, 90_000);

    const listener = (event) => {
      const detail = event.detail;
      if (detail?.requestId !== requestId) return;
      clearTimeout(timeout);
      window.removeEventListener("gdut-grades", listener);
      if (detail.success) resolve(detail.text);
      else reject(new Error(detail.message || "成绩读取失败。"));
    };

    window.addEventListener("gdut-grades", listener);
    try {
      api.fetchGrades(requestId);
    } catch (error) {
      clearTimeout(timeout);
      window.removeEventListener("gdut-grades", listener);
      reject(error);
    }
  });
}

function consumeGradeText(text) {
  const result = parseGradeResponse(text);
  state.grades = normalizeGrades(result.grades);
  state.gradeFetchedAt = Date.now();
  state.gradeAuthenticated = true;
  state.gradeHasSynced = true;
  state.gradeError = "";
  state.authenticated = true;
  saveGradeState();
  renderAccount();
  renderGrades();
}

async function fetchGradesFromWebView() {
  const epoch = state.dataEpoch;
  const bridgeResult = requestGradesViaBridge();
  if (!bridgeResult) {
    throw new Error("当前环境没有学校登录会话，请使用 Android 安装包。");
  }
  const text = await bridgeResult;
  if (epoch !== state.dataEpoch) return;
  consumeGradeText(text);
}

async function syncGrades({ silent = false } = {}) {
  if (state.gradeSyncing) return;
  state.gradeSyncing = true;
  state.gradeError = "";
  renderGrades();
  try {
    await fetchGradesFromWebView();
    if (!silent) toast("成绩已更新");
  } catch (error) {
    state.gradeError = error.message || String(error);
    if (/登录|认证|会话/.test(state.gradeError)) {
      state.gradeAuthenticated = false;
    }
    if (!silent) toast(state.gradeError);
  } finally {
    state.gradeSyncing = false;
    renderGrades();
  }
}

async function maybeSyncGrades() {
  if (
    state.view !== "grades" ||
    state.gradeSyncing ||
    state.gradeError ||
    !window.GDUTSchedule?.fetchGrades
  ) {
    return;
  }
  const connected =
    state.authenticated ||
    state.gradeAuthenticated ||
    state.exams.length > 0 ||
    state.courses.length > 0;
  const stale =
    !state.gradeHasSynced ||
    !state.gradeFetchedAt ||
    Date.now() - Number(state.gradeFetchedAt) > GRADE_AUTO_REFRESH_MS;
  if (connected && stale) {
    await syncGrades({ silent: true });
  }
}

async function fetchFromWebView(options = {}) {
  const epoch = state.dataEpoch;
  const bridgeResult = requestTimetableViaBridge();
  if (bridgeResult) {
    const text = await bridgeResult;
    if (epoch !== state.dataEpoch) return;
    consumeBridgeResponse(text, options);
    return;
  }

  if (location.protocol === "https:" && !location.pathname.endsWith("/public/index.html")) {
    const response = await fetch(
      `${BASE_URL}/xsgrkbcx!getKbRq.action?xnxqdm=${SEMESTER}`,
      { credentials: "include", cache: "no-store" },
    );
    if (!response.ok) throw new Error(`教务系统返回 HTTP ${response.status}`);
    const text = await response.text();
    if (epoch !== state.dataEpoch) return;
    consumeApiText(text, options);
    return;
  }

  throw new Error("当前预览环境没有登录会话。请先使用 Android 安装包连接学校。");
}

async function login() {
  if (state.loginPending) return;
  const destination = state.view;
  if (window.GDUTSchedule?.openLogin) {
    state.loginPending = true;
    try {
      showLoading("请在学校统一认证页完成登录…");
      await new Promise((resolve, reject) => {
        const cleanup = () => {
          window.removeEventListener("gdut-login-success", listener);
          window.removeEventListener("gdut-login-cancel", cancelListener);
          window.removeEventListener("gdut-login-error", errorListener);
        };

        const timeout = setTimeout(() => {
          cleanup();
          reject(new Error("登录等待超时。请检查网络后重试。"));
        }, 5 * 60 * 1000);

        const listener = () => {
          clearTimeout(timeout);
          cleanup();
          resolve();
        };

        const cancelListener = () => {
          clearTimeout(timeout);
          cleanup();
          reject(new Error("已取消学校登录。"));
        };

        const errorListener = (event) => {
          clearTimeout(timeout);
          cleanup();
          reject(new Error(event.detail?.message || "登录页打开失败。"));
        };

        window.addEventListener("gdut-login-success", listener);
        window.addEventListener("gdut-login-cancel", cancelListener);
        window.addEventListener("gdut-login-error", errorListener);
        try {
          window.GDUTSchedule.openLogin();
        } catch (error) {
          clearTimeout(timeout);
          cleanup();
          reject(error);
        }
      });
      showLoading("登录成功，正在读取课表…");
      loadExamState();
      loadGradeState();
      const hadPreviousExamSync = Boolean(
        state.examHasSynced || state.officialExams.length > 0,
      );
      const hadPreviousGradeSync = Boolean(
        state.gradeHasSynced || state.grades.length > 0,
      );
      const prevExamKeys = new Set(state.officialExams.map(examDiffKey));
      const prevGradeKeys = new Set(state.grades.map(gradeDiffKey));
      const loginEpoch = state.dataEpoch;
      // Campus APIs are independent after authentication. Start them together
      // so the schedule no longer waits for exams or grades to finish first.
      const schedulePromise = fetchFromWebView();
      const examPromise = syncExams({ silent: true });
      const gradePromise = syncGrades({ silent: true });
      await schedulePromise;
      if (destination === "exams") setView("exams");
      if (destination === "grades") setView("grades");
      Promise.allSettled([examPromise, gradePromise]).then(() => {
        if (loginEpoch !== state.dataEpoch) return;
        const addedExams = hadPreviousExamSync
          ? state.officialExams.filter((exam) => !prevExamKeys.has(examDiffKey(exam)))
          : [];
        const addedGrades = hadPreviousGradeSync
          ? state.grades.filter((grade) => !prevGradeKeys.has(gradeDiffKey(grade)))
          : [];
        if (addedExams.length > 0 || addedGrades.length > 0) {
          openSyncUpdateDialog({ exams: addedExams, grades: addedGrades });
        }
      });
      return;
    } finally {
      state.loginPending = false;
    }
  }

  showError("浏览器预览无法直接登录学校。请先在 Android 手机安装 App；或者复制课表接口 JSON，使用“从剪贴板导入”。");
  setView("mine");
}

function examDiffKey(exam) {
  return [
    String(exam?.course || "").trim(),
    String(exam?.date || "").trim(),
    String(exam?.time || "").trim(),
  ].join("|");
}

function gradeDiffKey(grade) {
  return [
    String(grade?.termCode || grade?.termName || "").trim(),
    String(grade?.course || "").trim(),
    String(grade?.score || "").trim(),
  ].join("|");
}

function openSyncUpdateDialog({ exams = [], grades = [] } = {}) {
  const hasExams = exams.length > 0;
  const hasGrades = grades.length > 0;
  if (!hasExams && !hasGrades) return;

  elements.syncUpdateTitle.textContent =
    hasExams && hasGrades
      ? "读取到新的考试安排与成绩"
      : hasExams
        ? "读取到新的考试安排"
        : "读取到新的课程成绩";

  elements.syncUpdatePills.innerHTML = [
    hasExams
      ? `<span class="sync-update-pill is-exam">新增 ${exams.length} 场考试</span>`
      : "",
    hasGrades
      ? `<span class="sync-update-pill is-grade">新增 ${grades.length} 门成绩</span>`
      : "",
  ].join("");

  const sections = [];
  if (hasExams) {
    const visible = exams.slice(0, 4);
    const items = visible
      .map((exam) => {
        const meta = [exam.date, exam.time, exam.location].filter(Boolean).join(" · ");
        const badge = exam.countdownLabel || exam.date || "新安排";
        return `<div class="sync-update-item">
          <div class="sync-update-item-main">
            <div class="sync-update-item-name">${escapeHtml(exam.course || "未命名考试")}</div>
            <div class="sync-update-item-meta">${escapeHtml(meta || "时间地点待定")}</div>
          </div>
          <span class="sync-update-badge">${escapeHtml(badge)}</span>
        </div>`;
      })
      .join("");
    const more =
      exams.length > visible.length
        ? `<p class="sync-update-more">其余 ${exams.length - visible.length} 场请前往考试列表查看</p>`
        : "";
    sections.push(
      `<div><p class="sync-update-group-title">新增考试安排</p><div class="sync-update-list">${items}</div>${more}</div>`,
    );
  }

  if (hasGrades) {
    const visible = grades.slice(0, 4);
    const items = visible
      .map((grade) => {
        const creditText = Number.isFinite(grade.credit) ? `${grade.credit} 学分` : "";
        const gpaText = Number.isFinite(grade.gpa) ? `绩点 ${grade.gpa}` : "";
        const meta = [creditText, gpaText, grade.termName].filter(Boolean).join(" · ");
        return `<div class="sync-update-item">
          <div class="sync-update-item-main">
            <div class="sync-update-item-name">${escapeHtml(grade.course || "未命名课程")}</div>
            <div class="sync-update-item-meta">${escapeHtml(meta || "已出成绩")}</div>
          </div>
          <span class="sync-update-badge">${escapeHtml(grade.score || "已出")}</span>
        </div>`;
      })
      .join("");
    const more =
      grades.length > visible.length
        ? `<p class="sync-update-more">其余 ${grades.length - visible.length} 门请前往成绩列表查看</p>`
        : "";
    sections.push(
      `<div><p class="sync-update-group-title">新增课程成绩</p><div class="sync-update-list">${items}</div>${more}</div>`,
    );
  }

  elements.syncUpdateBody.innerHTML = sections.join("");
  elements.syncUpdateGoExams.classList.toggle("hidden", !hasExams);
  elements.syncUpdateGoGrades.classList.toggle("hidden", !hasGrades);
  openDialog(elements.syncUpdateDialog);
}

async function sync() {
  if (state.syncing) return;
  state.syncing = true;
  try {
    showLoading("正在同步学校课表…");
    setView("schedule");
    await fetchFromWebView();
    toast("课表已更新");
  } catch (error) {
    showError(error.message || String(error), "同步失败");
    setView("mine");
  } finally {
    state.syncing = false;
    finishLoading();
  }
}

async function refreshCurrentView() {
  if (state.view === "exams") {
    await syncExams();
    return;
  }
  if (state.view === "grades") {
    await syncGrades();
    return;
  }
  await sync();
}

async function refreshStaleSchedule() {
  if (
    !state.autoRefreshPending ||
    !state.schoolCourses.length ||
    state.syncing ||
    !window.GDUTSchedule?.fetchTimetable
  ) {
    return;
  }

  state.autoRefreshPending = false;
  state.syncing = true;
  try {
    showLoading("正在按学校当前周校准课表…");
    await fetchFromWebView({ preserveView: true });
    toast("课表已校准到学校当前周");
  } catch {
    toast("自动校准失败，已继续显示本地课表");
  } finally {
    state.syncing = false;
    finishLoading();
  }
}

function changeWeek(delta) {
  const weeks = state.availableWeeks.length
    ? state.availableWeeks
    : [...new Set(state.courses.map((course) => course.week).filter(Boolean))].sort(
        (a, b) => a - b,
      );
  if (!weeks.length) return;
  const currentIndex = weeks.indexOf(state.selectedWeek);
  const baseIndex =
    currentIndex >= 0
      ? currentIndex
      : weeks.reduce(
          (best, week, idx) =>
            Math.abs(week - Number(state.selectedWeek || 1)) <
            Math.abs(weeks[best] - Number(state.selectedWeek || 1))
              ? idx
              : best,
          0,
        );
  const next = weeks[Math.min(Math.max(baseIndex + delta, 0), weeks.length - 1)];
  if (next && next !== state.selectedWeek) {
    elements.scheduleView.classList.remove("md-nav-forward", "md-nav-backward");
    state.selectedWeek = next;
    render();
    playWeekSlide(delta);
    updateFocusWeekChip();
    persistSelection();
  }
}

let weekSwipe = null;

function playWeekSlide(direction) {
  void direction;
}

function startWeekSwipe(event) {
  if (event.pointerType === "mouse" && event.button !== 0) return;
  if (!state.availableWeeks.length) return;
  weekSwipe = { id: event.pointerId, x: event.clientX, y: event.clientY, at: Date.now() };
}

function finishWeekSwipe(event) {
  const start = weekSwipe;
  weekSwipe = null;
  if (!start || start.id !== event.pointerId) return;
  const dx = event.clientX - start.x;
  const dy = event.clientY - start.y;
  // Only a deliberate horizontal drag switches weeks; taps and vertical
  // scrolling must keep working exactly as before.
  const direction = swipeWeekDelta({ dx, dy, duration: Date.now() - start.at });
  if (!direction) return;
  changeWeek(direction);
}

function handleImport() {
  const text = elements.importTextarea.value.trim();
  elements.importError.textContent = "";
  try {
    consumeApiText(text);
    closeDialog(elements.importDialog);
    elements.importTextarea.value = "";
    toast("导入成功，已保存到本机");
  } catch (error) {
    elements.importError.textContent = `无法解析：${error.message}`;
  }
}

async function loginFromUi() {
  const wasExamView = state.view === "exams";
  const wasGradeView = state.view === "grades";
  try {
    showLoading("正在打开学校统一认证…");
    await login();
  } catch (error) {
    const message = error.message || String(error);
    if (wasExamView) {
      state.examError = message;
      renderExams();
    } else if (wasGradeView) {
      state.gradeError = message;
      renderGrades();
    } else {
      showError(message, "登录未完成");
    }
  } finally {
    finishLoading();
  }
}

elements.loginBtn.addEventListener("click", loginFromUi);
elements.examLogin.addEventListener("click", loginFromUi);
elements.gradeLogin.addEventListener("click", loginFromUi);
elements.backBtn.addEventListener("click", () => setView("schedule"));
elements.syncBtn.addEventListener("click", refreshCurrentView);
elements.examRefresh.addEventListener("click", () => syncExams());
elements.examAdd.addEventListener("click", () => openExamDialog());
elements.examList.addEventListener("click", handleExamListAction);
elements.subtabExam?.addEventListener("click", () => switchScheduleSubTab("exams"));
elements.subtabTask?.addEventListener("click", () => switchScheduleSubTab("tasks"));
elements.taskAdd?.addEventListener("click", () => openTaskDialog());
elements.taskList?.addEventListener("click", handleTaskListClick);
elements.taskForm?.addEventListener("submit", handleTaskSubmit);
elements.closeTaskDialog?.addEventListener("click", () => {
  state.editingTaskId = null;
  closeDialog(elements.taskDialog);
});
elements.taskMilestoneChips?.addEventListener("click", (event) => {
  const btn = event.target.closest(".task-milestone-chip");
  if (!btn) return;
  const active = !btn.classList.contains("active");
  btn.classList.toggle("active", active);
  btn.setAttribute("aria-pressed", String(active));
});
elements.gradeRefresh.addEventListener("click", () => syncGrades());
elements.customScheduleBtn.addEventListener("click", () => setView("custom"));
for (const control of [
  elements.courseLeadMinutes,
  elements.examLeadMinutes,
  elements.courseAfterStartMinutes,
  elements.dailyReminderDuration,
]) {
  control.addEventListener("input", handleReminderRangeInput);
  control.addEventListener("change", handleReminderRangeChange);
}
elements.dailyReminderTime.addEventListener(
  "change",
  handleDailyReminderTimeChange,
);
elements.resetReminders.addEventListener("click", resetReminders);
elements.backgroundChoose.addEventListener("click", openBackgroundPicker);
elements.backgroundAdjust.addEventListener("click", openBackgroundAdjustment);
elements.backgroundClear.addEventListener("click", resetBackgroundSettings);
elements.backgroundAdjustClose.addEventListener("click", () =>
  leaveBackgroundAdjustment({ save: false }),
);
elements.backgroundAdjustCancel.addEventListener("click", () =>
  leaveBackgroundAdjustment({ save: false }),
);
elements.backgroundAdjustApply.addEventListener("click", () =>
  leaveBackgroundAdjustment({ save: true }),
);
elements.backgroundAdjustReset.addEventListener("click", () => {
  if (!state.backgroundAdjusting) return;
  applyBackgroundTransform(state.backgroundSettings.scale, 0, 0);
});
elements.backgroundFileInput.addEventListener("change", () => {
  const [file] = elements.backgroundFileInput.files || [];
  elements.backgroundFileInput.value = "";
  void handleBrowserBackgroundFile(file);
});
window.addEventListener("popstate", () => {
  if (state.backgroundAdjustIgnorePop) {
    state.backgroundAdjustIgnorePop = false;
    return;
  }
  if (state.backgroundAdjusting) {
    leaveBackgroundAdjustment({ save: false, fromHistory: true });
    return;
  }
});


Object.assign(appActions, {
  ensureCourseAnchor,
  isCoursePast,
  mondayForDisplayWeek,
  render,
  saveExamState,
  saveState,
  setView,
  syncFocusSchedule,
  syncWidgetSnapshot,
  updateScheduleSubTabBadges,
  weekDayMetadata,
});

bindPersonalizeEvents();
bindPickerEvents();

elements.addCustomCourse.addEventListener("click", openCustomCourseDialog);
elements.customCourseForm.addEventListener("submit", handleCustomCourseSubmit);
for (const segmented of document.querySelectorAll("[data-segmented-target]")) {
  segmented.addEventListener("click", (event) => {
    const button = event.target.closest("[data-segmented-value]");
    if (!button) return;
    const input = document.getElementById(segmented.dataset.segmentedTarget);
    if (!input) return;
    setSegmentedValue(input, button.dataset.segmentedValue);
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
}
elements.customCourseRepeat.addEventListener("change", () => {
  const weekly = elements.customCourseRepeat.value === "weekly";
  elements.customCourseEndRow.classList.toggle("hidden", !weekly);
  elements.customCourseEndDate.required = weekly;
});
elements.customCourseStartPeriod.addEventListener(
  "change",
  updateCustomCoursePeriodHint,
);
elements.customCourseEndPeriod.addEventListener(
  "change",
  updateCustomCoursePeriodHint,
);
elements.customCourseList.addEventListener("click", (event) => {
  const button = event.target.closest("[data-rule-action]");
  if (!button) return;
  if (button.dataset.ruleAction === "delete-weeks") {
    openDeleteWeeksDialog(button.dataset.ruleId);
  }
  if (button.dataset.ruleAction === "delete-all") {
    deleteCustomRule(button.dataset.ruleId);
  }
});
elements.hiddenSchoolList.addEventListener("click", (event) => {
  const button = event.target.closest("[data-restore-hidden]");
  if (button) restoreHiddenCourse(button.dataset.restoreHidden);
});
elements.restoreAllSchool.addEventListener("click", restoreAllHiddenCourses);
elements.confirmDeleteCourse.addEventListener("click", confirmDeleteCustomWeeks);
elements.confirmRestoreSchool.addEventListener(
  "click",
  confirmRestorePendingSchoolCourses,
);
elements.keepHiddenSchool.addEventListener("click", () => {
  state.pendingRestoreHidden = [];
  closeDialog(elements.restoreSchoolDialog);
});
elements.examForm.addEventListener("submit", handleExamSubmit);
elements.deleteCourseOccurrence.addEventListener(
  "click",
  deleteActiveCourseOccurrence,
);
elements.weekendToggle?.addEventListener("click", () => {
  const collapsed = elements.timetableGrid.classList.contains("is-weekdays-only");
  if (collapsed) {
    saveWeekendMode("show");
  } else {
    const days = weekDayMetadata(state.selectedWeek);
    const weekExams = examsForDays(state.exams, days);
    const examsByDate = new Map();
    for (const exam of weekExams) {
      if (!examsByDate.has(exam.date)) examsByDate.set(exam.date, []);
      examsByDate.get(exam.date).push(exam);
    }
    const hasWeekend = weekHasWeekendActivity(state.currentWeekCourses, days, examsByDate);
    saveWeekendMode(hasWeekend ? "hide" : "auto");
  }
  render();
});
elements.todayBanner?.addEventListener("click", (event) => {
  const chip = event.target.closest("[data-today-index]");
  if (!chip) return;
  const item = state.todayItems[Number(chip.dataset.todayIndex)];
  if (!item) return;
  if (item.kind === "exam" && item.exam) {
    openExamDetailsFromSchedule(item.exam.id);
  } else if (item.kind === "task") {
    switchScheduleSubTab("tasks");
    setView("exams");
  } else if (item.kind === "course" && item.course) {
    showCourseDialog(item.course);
  }
});
elements.timetableCard.addEventListener("pointerdown", startWeekSwipe);
elements.timetableCard.addEventListener("pointerup", finishWeekSwipe);
elements.timetableCard.addEventListener("pointercancel", () => {
  weekSwipe = null;
});
elements.focusWeekStrip.addEventListener("click", (event) => {
  const button = event.target.closest("[data-week]");
  if (!button) return;
  state.selectedWeek = Number(button.dataset.week);
  render();
  updateFocusWeekChip();
  persistSelection();
});
elements.focusTest.addEventListener("click", () => {
  const api = window.GDUTSchedule;
  if (!api?.showFocusTest) {
    toast("当前预览环境没有超级岛接口");
    return;
  }
  try {
    const ok = api.showFocusTest();
    const status = state.focusStatus;
    toast(
      ok
        ? status && !status.ready
          ? `当前未满足上岛条件（${status.conclusionLabel || "权限未开放"}），测试会显示为普通通知`
          : "测试通知已发出；请看上方“测试通知”状态与手机状态栏"
        : "系统拒绝发送测试通知，请检查通知权限",
    );
    setTimeout(refreshFocusStatus, 350);
  } catch {
    toast("测试通知发送失败");
  }
});
elements.focusExamTest.addEventListener("click", () => {
  try {
    const ok = window.GDUTSchedule?.showExamFocusTest?.();
    toast(
      ok
        ? "考试岛测试已发送；缩小态应显示“明日有考试安排”"
        : "当前环境无法发送考试岛测试",
    );
    setTimeout(refreshFocusStatus, 350);
  } catch {
    toast("考试岛测试发送失败");
  }
});
elements.focusCourseDayTest.addEventListener("click", () => {
  try {
    const ok = window.GDUTSchedule?.showCourseDayFocusTest?.();
    toast(
      ok
        ? "明日课程岛测试已发送；缩小态右侧应显示“明天有课程安排”"
        : "当前环境无法发送明日课程岛测试",
    );
    setTimeout(refreshFocusStatus, 350);
  } catch {
    toast("明日课程岛测试发送失败");
  }
});
elements.focusTestDelay.addEventListener("click", () => {
  const api = window.GDUTSchedule;
  if (!api?.scheduleFocusTest) {
    toast("当前预览环境不支持模拟提醒");
    return;
  }
  try {
    const ok = api.scheduleFocusTest();
    toast(ok ? "10 秒后会弹出模拟上课提醒" : "无法安排测试，请检查通知权限");
  } catch {
    toast("模拟提醒安排失败");
  }
});
elements.focusCancel.addEventListener("click", () => {
  try {
    window.GDUTSchedule?.cancelFocusTest?.();
    toast("测试焦点通知已收起");
    setTimeout(refreshFocusStatus, 350);
  } catch {
    toast("无法收起测试通知");
  }
});
elements.focusOpenSettings.addEventListener("click", () => {
  try {
    const opened = window.GDUTSchedule?.openFocusSettings?.();
    toast(opened ? "已打开本应用的系统通知设置" : "无法打开系统通知设置");
  } catch {
    toast("无法打开系统通知设置");
  }
});
elements.focusBackgroundSettings.addEventListener("click", () => {
  try {
    const opened = window.GDUTSchedule?.openBackgroundSettings?.();
    toast(opened ? "请在系统页面允许“自启动”" : "无法打开自启动设置");
  } catch {
    toast("无法打开自启动设置");
  }
});
elements.focusExactSettings.addEventListener("click", () => {
  try {
    const opened = window.GDUTSchedule?.openExactAlarmSettings?.();
    toast(opened ? "请在系统页面允许“闹钟和提醒”" : "无法打开精确提醒设置");
  } catch {
    toast("无法打开精确提醒设置");
  }
});
elements.focusBatterySettings.addEventListener("click", () => {
  try {
    const opened = window.GDUTSchedule?.openBatterySettings?.();
    toast(opened ? "请在系统页面选择“不限制”或“允许后台运行”" : "无法打开电池设置");
  } catch {
    toast("无法打开电池设置");
  }
});
window.addEventListener("focus", () => {
  if (state.view === "mine") refreshFocusStatus();
});
elements.timetableGrid.addEventListener("click", (event) => {
  const stackButton = event.target.closest("[data-stack-direction]");
  if (stackButton) {
    event.preventDefault();
    event.stopPropagation();
    switchTimetableStack(stackButton.closest(".block-stack"));
    return;
  }
  const taskHead = event.target.closest(".day-head.has-task");
  if (taskHead) {
    switchScheduleSubTab("tasks");
    setView("exams");
    return;
  }
  const examBlock = event.target.closest(".exam-block[data-exam-id]");
  if (examBlock) {
    openExamDetailsFromSchedule(examBlock.dataset.examId);
    return;
  }
  const block = event.target.closest(".course-block[data-course-index]");
  if (!block) return;
  showCourseDialog(state.currentWeekCourses[Number(block.dataset.courseIndex)]);
});
elements.timetableGrid.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" && event.key !== " ") return;
  if (event.target.closest("[data-stack-direction]")) return;
  const taskHead = event.target.closest(".day-head.has-task");
  if (taskHead) {
    switchScheduleSubTab("tasks");
    setView("exams");
    return;
  }
  const examBlock = event.target.closest(".exam-block[data-exam-id]");
  if (examBlock) {
    event.preventDefault();
    openExamDetailsFromSchedule(examBlock.dataset.examId);
    return;
  }
  const block = event.target.closest(".course-block[data-course-index]");
  if (!block) return;
  event.preventDefault();
  showCourseDialog(state.currentWeekCourses[Number(block.dataset.courseIndex)]);
});
elements.clearData.addEventListener("click", async () => {
  const confirmed = await requestConfirmation({
    kicker: "清除本地数据",
    title: "清除这台设备上的全部数据？",
    message:
      "课表、自定义课程、考试和成绩都会从本机移除。学校教务系统中的数据不会改变。",
    detailTitle: "清除后无法撤销",
    detailMeta: "如需恢复课表，可重新登录学校教务同步",
    confirmLabel: "清除本地数据",
  });
  if (!confirmed) return;
  state.dataEpoch += 1;
  localStorage.removeItem(STORAGE_KEY);
  localStorage.removeItem(EXAM_STORAGE_KEY);
  localStorage.removeItem(GRADE_STORAGE_KEY);
  state.schoolCourses = [];
  state.customCourseRules = [];
  state.hiddenSchoolCourses = [];
  state.courses = [];
  state.anchor = null;
  state.selectedWeek = null;
  state.fetchedAt = null;
  state.authenticated = false;
  state.hasSynced = false;
  state.autoRefreshPending = false;
  state.error = "";
  state.officialExams = [];
  state.customExams = [];
  state.exams = [];
  state.expandedExamIds.clear();
  state.examFetchedAt = null;
  state.examAuthenticated = false;
  state.examHasSynced = false;
  state.examError = "";
  state.grades = [];
  state.gradeFetchedAt = null;
  state.gradeAuthenticated = false;
  state.gradeHasSynced = false;
  state.gradeError = "";
  state.examStateLoaded = true;
  state.gradeStateLoaded = true;
  syncFocusSchedule();
  render();
  renderExams();
  renderGrades();
  renderCustomSchedule();
  toast("本地课表、自定义课程、考试与成绩已清除");
});
elements.importBtn.addEventListener("click", () => openDialog(elements.importDialog));
$("#close-course").addEventListener("click", () => closeDialog(elements.courseDialog));
$("#course-confirm").addEventListener("click", () => closeDialog(elements.courseDialog));
$("#close-import").addEventListener("click", () => closeDialog(elements.importDialog));
$("#confirm-import").addEventListener("click", handleImport);
$("#close-custom-course").addEventListener("click", () =>
  closeDialog(elements.customCourseDialog),
);
$("#close-delete-weeks").addEventListener("click", () =>
  closeDialog(elements.deleteWeeksDialog),
);
$("#close-restore-school").addEventListener("click", () => {
  state.pendingRestoreHidden = [];
  closeDialog(elements.restoreSchoolDialog);
});
$("#close-exam-dialog").addEventListener("click", () => {
  state.editingExamId = null;
  closeDialog(elements.examDialog);
});
$("#about-btn").addEventListener("click", () => openDialog(elements.aboutDialog));
$("#close-about").addEventListener("click", () => closeDialog(elements.aboutDialog));
$("#about-confirm").addEventListener("click", () => closeDialog(elements.aboutDialog));
$("#close-sync-update")?.addEventListener("click", () =>
  closeDialog(elements.syncUpdateDialog),
);
elements.syncUpdateDismiss?.addEventListener("click", () =>
  closeDialog(elements.syncUpdateDialog),
);
elements.syncUpdateGoExams?.addEventListener("click", () => {
  closeDialog(elements.syncUpdateDialog);
  setView("exams");
});
elements.syncUpdateGoGrades?.addEventListener("click", () => {
  closeDialog(elements.syncUpdateDialog);
  setView("grades");
});

elements.confirmCancel.addEventListener("click", () => settleConfirmation(false));
elements.confirmAccept.addEventListener("click", () => settleConfirmation(true));
elements.confirmDialog.addEventListener("click", (event) => {
  if (event.target === elements.confirmDialog) settleConfirmation(false);
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    if (!elements.confirmDialog.classList.contains("hidden")) {
      event.preventDefault();
      settleConfirmation(false);
      return;
    }
    if (!elements.pickerDialog.classList.contains("hidden")) {
      event.preventDefault();
      closePicker();
      return;
    }
    if (!elements.backgroundAdjustDialog.classList.contains("hidden")) {
      event.preventDefault();
      leaveBackgroundAdjustment({ save: false });
      return;
    }
    const openDialogs = [...document.querySelectorAll(".dialog-backdrop:not(.hidden)")];
    if (openDialogs.length) {
      event.preventDefault();
      closeDialog(openDialogs[openDialogs.length - 1]);
    }
  }
});
document.addEventListener("click", (event) => {
  const trigger = event.target.closest("[data-picker-target]");
  if (!trigger) return;
  event.preventDefault();
  openPicker(trigger);
});

for (const backdrop of [
  elements.courseDialog,
  elements.customCourseDialog,
  elements.deleteWeeksDialog,
  elements.restoreSchoolDialog,
  elements.examDialog,
  elements.taskDialog,
  elements.importDialog,
  elements.aboutDialog,
  elements.backgroundAdjustDialog,
  elements.widgetBgPreviewDialog,
  elements.syncUpdateDialog,
]) {
  backdrop.addEventListener("click", (event) => {
    if (event.target !== backdrop) return;
    if (backdrop === elements.backgroundAdjustDialog) {
      leaveBackgroundAdjustment({ save: false });
      return;
    }
    if (backdrop === elements.examDialog) state.editingExamId = null;
    if (backdrop === elements.taskDialog) state.editingTaskId = null;
    if (backdrop === elements.restoreSchoolDialog) state.pendingRestoreHidden = [];
    closeDialog(backdrop);
  });
}

for (const button of document.querySelectorAll(".dock-item")) {
  button.addEventListener("click", () => setView(button.dataset.view));
}

function runAfterFirstPaint(callback) {
  const scheduleIdle = () => {
    if (typeof window.requestIdleCallback === "function") {
      window.requestIdleCallback(callback, { timeout: 1200 });
    } else {
      window.setTimeout(callback, 80);
    }
  };
  if (typeof window.requestAnimationFrame === "function") {
    window.requestAnimationFrame(scheduleIdle);
  } else {
    window.setTimeout(scheduleIdle, 0);
  }
}

function hydrateStartupState() {
  state.tasks = loadTasksFromStorage();
  syncNativeCompletedTasks();
  updateScheduleSubTabBadges();
  if (loadExamState() && state.exams.length) {
    const visibleDates = new Set(
      weekDayMetadata(state.selectedWeek || 1)
        .map((day) => day.dateKey)
        .filter(Boolean),
    );
    const hasVisibleWeekExam = state.exams.some((exam) =>
      visibleDates.has(exam.date),
    );
    if (hasVisibleWeekExam) render();
  }
  syncFocusSchedule();
  if (!window.GDUTSchedule?.syncFocusEvents) {
    syncWidgetSnapshot();
  }
  if (state.autoRefreshPending) {
    setTimeout(refreshStaleSchedule, 1200);
  }
  setTimeout(refreshExamRemindersOnLaunch, 1800);
}

window.onNativeTasksUpdated = () => {
  if (syncNativeCompletedTasks()) {
    renderTasks();
    syncFocusSchedule();
    syncWidgetSnapshot();
  }
};

document.addEventListener("visibilitychange", () => {
  const bgVideo = elements.appBackgroundMedia?.querySelector("video");
  if (document.hidden) {
    if (bgVideo && !bgVideo.paused) bgVideo.pause();
    syncWidgetSnapshot();
    return;
  }
  if (bgVideo && bgVideo.paused) {
    bgVideo.play?.().catch?.(() => {});
  }
  if (syncNativeCompletedTasks()) {
    renderTasks();
    syncFocusSchedule();
    syncWidgetSnapshot();
  }
});

initializeTheme();
state.weekendMode = loadWeekendMode();
syncBackgroundPreviewRatio();
loadState();
loadCustomizationSettings();
render();
setView("schedule");
for (const eventName of ["resize", "orientationchange"]) {
  window.addEventListener(eventName, syncBackgroundPreviewRatio, {
    passive: true,
  });
}
window.visualViewport?.addEventListener("resize", syncBackgroundPreviewRatio, {
  passive: true,
});
runAfterFirstPaint(hydrateStartupState);
window.setInterval(() => {
  if (state.view === "schedule" && !document.hidden) {
    refreshScheduleTemporalStyles();
    renderTodayBanner(state.availableWeeks.length > 0);
  }
}, 60_000);

window.__gdutHandleBack = () => {
  const openDialogs = Array.from(
    document.querySelectorAll(".dialog-backdrop:not(.hidden)"),
  );
  if (openDialogs.length > 0) {
    const topDialog =
      openDialogs.find((el) => el.classList.contains("is-stacked")) ||
      openDialogs[openDialogs.length - 1];
    closeDialog(topDialog);
    return true;
  }
  if (state.view === "custom") {
    setView("schedule");
    return true;
  }
  if (state.view === "personalize") {
    setView("mine");
    return true;
  }
  return false;
};


