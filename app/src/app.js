import { mergeAcademicRows, cetHistory, studyPlans } from "./academic.js";
import {
  academicWeekForDate,
  buildCalendarSyncEvents,
  buildCourseEvents,
  buildDailyCourseReminderEvents,
  buildVisibleCourseOccurrences,
  clockForPeriod,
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
  sharedBounds,
  sharedSegments,
  serializeCourses,
  swipeWeekDelta,
  toIcs,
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
  reconcileGrades,
  summarizeGradeData,
} from "./grades.js";
import {
  buildAutoDndWindows,
  buildBackupPayload,
  parseBackupPayload,
} from "./backup.js";
import {
  TASKS_STORAGE_KEY,
  buildTaskReminderEvents,
  buildUpcomingScheduleSummary,
  normalizeTasks,
  sortTasks,
  taskCountdown,
} from "./tasks.js";
import {
  ensureTasksLoaded,
  handleTaskListClick,
  handleTaskSubmit,
  initTaskParseFeatures,
  loadTasksFromStorage,
  openTaskDialog,
  renderTasks,
  switchScheduleSubTab,
  syncNativeCompletedTasks,
  updateScheduleSubTabBadges,
} from "./tasks-view.js";
import {
  PARTNER_COLORS,
  PARTNER_STORAGE_KEY,
  decodeTimetableShareCode,
  encodeTimetableShareCode,
} from "./social-ddl.js";
import {
  CLASSROOM_CACHE_STORAGE_KEY,
  COURSE_NOTES_STORAGE_KEY,
  CREDIT_AUDIT_STORAGE_KEY,
  buildClassroomAvailability,
  buildingOptionsForCampus,
  diffSchoolCourses,
  normalizeCourseNotes,
  parseCreditAuditResponse,
} from "./phase4.js";

import {
  AUTO_REFRESH_MS,
  AUTOMATION_STORAGE_KEY,
  BACKGROUND_STORAGE_KEY,
  BASE_URL,
  DEFAULT_AUTOMATION_SETTINGS,
  DEFAULT_REMINDER_SETTINGS,
  EXAM_AUTO_REFRESH_MS,
  EXAM_STORAGE_KEY,
  EXAM_STORAGE_VERSION,
  GRADE_AUTO_REFRESH_MS,
  GRADE_STORAGE_KEY,
  REMINDER_STORAGE_KEY,
  SEMESTER,
  fallbackSemesterStartMonday, SEMESTER_START_MONDAY, refreshSemester, detectDefaultSemester,
  STORAGE_KEY,
  STORAGE_VERSION,
  VIEW_NAV_ORDER,
  WEEKEND_STORAGE_KEY, THEME_STORAGE_KEY,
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
  normalizeReminderSettings,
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
  if (view !== "grades") appActions.cancelAcademicWait?.();
  appActions.leaveNotificationFocus?.();
  appActions.leaveHistory?.();
  document.body.classList.remove("is-keyboard-open");
  if (view !== "grades" && elements.gradeTools) {
    elements.gradeTools.hidden = true;
    if (!elements.gradeMenu.hidden) elements.gradeMore.click();
  }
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
    panel.classList.add("md-nav-settled");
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
  document.getElementById("news-bell").hidden = !isSchedule;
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
          ? "学业"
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
    loadExamState();
    ensureTasksLoaded();
    loadGradeState();
    renderAccount();
    renderCalendarSyncCard();
    requestAnimationFrame(() => {
      refreshFocusStatus();
      refreshCalendarSyncStatus();
    });
  }
  if (isExams) {
    loadExamState();
    renderExams();
    renderTasks();
  }
  if (isGrades) {
    loadGradeState();
    renderGrades();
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
  const startMonday = fallbackSemesterStartMonday(state.semester || SEMESTER);
  const monday = mondayForDate(new Date());
  const week = academicWeekForDate(monday, {
    week: 1,
    monday: startMonday,
  });
  if (!Number.isFinite(week) || week < 1) {
    return {
      week: 1,
      monday: new Date(
        startMonday.getFullYear(),
        startMonday.getMonth(),
        startMonday.getDate(),
      ),
    };
  }
  return { week, monday };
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
    semester: state.semester || SEMESTER,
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
    state.semester =
      typeof saved.semester === "string" && /^\d{6}$/.test(saved.semester)
        ? saved.semester
        : null;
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
    // Campus session cookies are short-lived; keep cached login snapshot without auto-refreshing on launch.
    state.autoRefreshPending = false;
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
    owner: localStorage.getItem("gdut-school-owner-v1") || "",
    partial: Boolean(state.gradePartial),
    completeAt: state.gradeCompleteAt || null,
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
    if (saved.owner && saved.owner !== localStorage.getItem("gdut-school-owner-v1")) return false;
    state.gradePartial = Boolean(saved.partial || state.grades.some(g=>g.scoreFromCache||g.unverifiedAttempt));
    state.gradeCompleteAt = Number(saved.completeAt) || null;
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

function isCalendarPrimaryDedupActive() {
  if (state.calendarSync?.status?.hasPermission === false) {
    return false;
  }
  const syncedTotal =
    state.calendarSync?.status != null
      ? Number(state.calendarSync.status.syncedTotal || 0)
      : Number(state.calendarSync?.lastKnownSyncedTotal || 0);
  return (
    state.permissionGuide?.deliveryMode === "calendar" &&
    state.permissionGuide?.dedupNativeWhenCalendar !== false &&
    syncedTotal > 0 && confirmedCalendarPayload !== "" &&
    confirmedCalendarPayload === buildCalendarPayloadSnapshot().payload
  );
}

function focusEvents() {
  const now = new Date();
  const covered = isCalendarPrimaryDedupActive();
  const skipSyncedCourses = covered && state.calendarSync.includeCourses !== false;
  const skipSyncedExams = covered && state.calendarSync.includeExams !== false;
  const skipSyncedTasks = covered && state.calendarSync.includeTasks !== false;
  const courseEvents = skipSyncedCourses
    ? []
    : buildCourseEvents(state.courses, state.anchor, now, {
        leadMinutes: state.reminderSettings.leadMinutes,
        afterStartMinutes: state.reminderSettings.afterStartMinutes,
      }).slice(0, 620);
  const examEvents = skipSyncedExams
    ? []
    : buildExamReminderEvents(state.exams, now, {
        leadMinutes: state.reminderSettings.examLeadMinutes,
      });
  const taskEvents = skipSyncedTasks
    ? []
    : buildTaskReminderEvents(state.tasks, now, {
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
    list.slice(0, 12).map((c) => {
      const startPeriod = Number(c.startPeriod) || 1;
      const endPeriod = Number(c.endPeriod) || startPeriod;
      return {
        name: c.name,
        room: c.room || "",
        teacher: c.teacher || "",
        startPeriod,
        endPeriod,
        startTime: c.startTime || clockForPeriod(startPeriod, "start") || "",
        endTime: c.endTime || clockForPeriod(endPeriod, "end") || "",
        period:
          startPeriod === endPeriod
            ? `${startPeriod}节`
            : `${startPeriod}-${endPeriod}节`,
      };
    });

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

  const allPendingTasks = sortTasks(state.tasks || [], now).filter((t) => !t.done);
  const pendingTasks = allPendingTasks
    .slice(0, 20)
    .map((t) => {
      const cd = taskCountdown(t, now);
      return {
        id: t.id,
        title: t.title,
        course: t.course || "",
        due: `${t.dueDate.slice(5)} ${t.dueTime}`,
        dueDate: t.dueDate,
        dueAt: t.dueAt,
        badge: cd.label,
        level: cd.level,
      };
    });

  const weekdays = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
  const headerWeek = currentWeek ? `第 ${currentWeek} 周` : "当前学期";
  const tomorrowWeek =
    detectCurrentWeek(courses, tomorrow, state.anchor) || currentWeek;
  const tomorrowHeaderWeek = tomorrowWeek ? `第 ${tomorrowWeek} 周` : "当前学期";
  const mondayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const dow = mondayStart.getDay() || 7;
  mondayStart.setDate(mondayStart.getDate() - dow + 1);
  const weekStartKey = localDateKey(mondayStart);
  const coursesByDate = {};
  for (const c of courses) {
    if (!c?.dateKey || c.dateKey < weekStartKey) continue;
    if (!coursesByDate[c.dateKey]) coursesByDate[c.dateKey] = [];
    coursesByDate[c.dateKey].push(c);
  }
  const compactCoursesByDate = {};
  for (const [dateKey, list] of Object.entries(coursesByDate)) {
    compactCoursesByDate[dateKey] = formatWidgetCourses(
      list.sort((a, b) => Number(a.startPeriod) - Number(b.startPeriod)),
    );
  }
  const widgetAnchor = state.anchor || (courses.length ? fallbackCourseAnchor() : null);
  const anchorDateKey = widgetAnchor?.monday ? localDateKey(widgetAnchor.monday) : "";
  const anchorWeek = widgetAnchor?.week ? Number(widgetAnchor.week) : 0;

  return {
    updatedAt: Date.now(),
    dateKey: todayKey,
    tomorrowDateKey: tomorrowKey,
    weekLabel: `${headerWeek} · ${weekdays[now.getDay()]}`,
    tomorrowWeekLabel: `${tomorrowHeaderWeek} · ${weekdays[tomorrow.getDay()]}`,
    anchorDateKey,
    anchorWeek,
    courseHeader: "今日课程",
    courses: todayList,
    todayCourses: todayList,
    tomorrowCourses: tomorrowList,
    coursesByDate: compactCoursesByDate,
    pendingCount: allPendingTasks.length,
    tasksTruncated: allPendingTasks.length > pendingTasks.length,
    tasks: pendingTasks,
  };
}

let lastWidgetPayloadJson = "";

function syncWidgetSnapshot() {
  const api = window.GDUTSchedule;
  if (!api?.syncWidgetData) return;
  try {
    const snapshot=buildWidgetSnapshot();
    const signature=JSON.stringify({...snapshot,updatedAt:undefined});
    if(signature===lastWidgetPayloadJson)return;
    let payload=JSON.stringify(snapshot);
    if(payload.length>500000){
      // Preserve today and tomorrow, trim the furthest dates first.
      const dates=Object.keys(snapshot.coursesByDate||{}).sort().reverse();
      const sunday=mondayForDate(new Date());
      sunday.setDate(sunday.getDate()+6);
      const keepThrough=localDateKey(sunday);
      while(payload.length>500000&&dates.length){
        for(const key of dates.splice(0,14)){
          if(key>keepThrough&&key!==snapshot.dateKey&&key!==snapshot.tomorrowDateKey)delete snapshot.coursesByDate[key];
        }
        payload=JSON.stringify(snapshot);
      }
      if(payload.length>500000)return;
    }
    api.syncWidgetData(payload);
    lastWidgetPayloadJson=signature;
  } catch {
    // Non-Android browser preview
  }
}

let focusSyncTimer = null;
let lastFocusPayloadJson = "";
const FOCUS_SYNC_DELAY_MS = 300;

function compactFocusPayload(events, maxLength = 460_000) {
  const slim = (events || []).map((event) => {
    const { courses: _courses, courseNames: _courseNames, ...rest } = event;
    if(event.kind==="course" && _courses?.length>1){
      rest.courseTarget={startPeriod:_courses[0].startPeriod,name:"",room:"",teacher:"",group:true};
    }else if (event.kind === "course" && _courses?.length === 1) {
      const {name, room, teacher, startPeriod} = _courses[0];
      rest.courseTarget = {name, room, teacher, startPeriod};
    }
    return rest;
  });
  let payload = JSON.stringify(slim);
  if (payload.length <= maxLength) return payload;
  let low = 0;
  let high = slim.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (JSON.stringify(slim.slice(0, mid)).length <= maxLength) {
      low = mid;
    } else {
      high = mid - 1;
    }
  }
  return JSON.stringify(slim.slice(0, low));
}

function flushFocusSchedule() {
  focusSyncTimer = null;
  const api = window.GDUTSchedule;
  syncWidgetSnapshot();
  syncAutoDndSchedule();
  if (!api?.syncFocusEvents) return;
  try {
    const payload = compactFocusPayload(focusEvents());
    if (payload === lastFocusPayloadJson) return;
    api.syncFocusEvents(payload);
    lastFocusPayloadJson = payload;
  } catch {
    // Browser preview and non-Android shells do not have the native bridge.
  }
}

function syncFocusSchedule({ skipCalendarAutoSync = false } = {}) {
  if (!window.GDUTSchedule?.syncFocusEvents) return;
  if (focusSyncTimer !== null) clearTimeout(focusSyncTimer);
  focusSyncTimer = setTimeout(flushFocusSchedule, FOCUS_SYNC_DELAY_MS);
  if (!skipCalendarAutoSync) {
    scheduleAutoCalendarSync();
  }
}

const PERMISSION_GUIDE_STORAGE_KEY = "gdut-permission-guide-v1";
const DELIVERY_WIZARD_VERSION = 1;

function loadPermissionGuideState() {
  try {
    const raw = JSON.parse(
      localStorage.getItem(PERMISSION_GUIDE_STORAGE_KEY) || "null",
    );
    state.permissionGuide = {
      autostartConfirmed: Boolean(raw?.autostartConfirmed),
      islandConfirmed: Boolean(raw?.islandConfirmed),
      firstSyncPrompted: Boolean(raw?.firstSyncPrompted),
      deliveryMode:
        raw?.deliveryMode === "calendar" || raw?.deliveryMode === "native"
          ? raw.deliveryMode
          : "",
      dedupNativeWhenCalendar: raw?.dedupNativeWhenCalendar !== false,
      deliveryWizardVersion: Number(raw?.deliveryWizardVersion) || 0,
    };
  } catch {
    state.permissionGuide = {
      autostartConfirmed: false,
      islandConfirmed: false,
      firstSyncPrompted: false,
      deliveryMode: "",
      dedupNativeWhenCalendar: true,
      deliveryWizardVersion: 0,
    };
  }
}

function savePermissionGuideState() {
  try {
    localStorage.setItem(
      PERMISSION_GUIDE_STORAGE_KEY,
      JSON.stringify(state.permissionGuide),
    );
  } catch {
    // Ignore storage quota errors
  }
}

function resolveBrandGuide(status) {
  const vendorMode = status?.vendorMode || "standard";
  const sdkInt = Number(status?.sdkInt || 0);
  const rawIdentity = `${status?.manufacturer || ""} ${status?.brand || ""}`.toLowerCase();
  const brandFamily =
    status?.brandFamily ||
    (vendorMode === "xiaomi"
      ? "xiaomi"
      : vendorMode === "coloros"
        ? "coloros"
        : vendorMode === "originos"
          ? "originos"
          : rawIdentity.includes("honor")
            ? "honor"
            : rawIdentity.includes("huawei") || rawIdentity.includes("harmony")
              ? "huawei"
              : rawIdentity.includes("samsung")
                ? "samsung"
                : "standard");

  if (brandFamily === "coloros") {
    if (brandFamily === "samsung") {
    const hasNativeLive = sdkInt >= 36;
    return {
      family: "samsung",
      label: "三星（One UI）",
      autostartPath:
        "路径：设置 → 应用程序 → 广工课表 → 电池 → 选择「不受限制」，防止休眠拦截提醒。",
      islandGroupTitle: hasNativeLive
        ? "二、实时通知与 Now Bar（Samsung One UI）"
        : "二、横幅提醒与锁屏日程（Samsung One UI）",
      islandTitle: hasNativeLive ? "开启实时通知权限" : "开启锁屏与横幅通知",
      islandTag: hasNativeLive ? "系统策略" : "横幅必看",
      islandDesc:
        "三星锁屏 Now Bar 原生接入三星日历日程；同步到系统日历即可在锁屏实时窗展示下节课，并联动 Galaxy Watch。",
      islandPath:
        "路径：优先推荐上方「同步到系统日历」；若仅用 App 提醒，请开启通知与不受限电池。",
      expectIsland: "Now Bar / 系统日历",
      supportsIsland: hasNativeLive,
      canDetectIsland: hasNativeLive,
      usePromotedIntent: hasNativeLive,
    };
  }

  const hasNativeLive = sdkInt >= 36;
    return {
      family: "coloros",
      label: hasNativeLive ? "ColorOS 16（OPPO / 一加 / 真我）" : "ColorOS（OPPO / 一加 / 真我）",
      autostartPath:
        "路径：应用管理 → 广工课表 → 耗电管理 → 开启「允许完全后台行为」和「允许应用自启动」。",
      islandGroupTitle: hasNativeLive
        ? "二、开启流体云 / 实时通知（OPPO / 一加 / 真我）"
        : "二、本机提醒样式说明（OPPO / 一加 / 真我）",
      islandTitle: hasNativeLive ? "开启流体云 / 实时通知权限" : "高优先级横幅提醒",
      islandTag: hasNativeLive ? "上岛必开" : "无需开岛",
      islandDesc: hasNativeLive
        ? "Android 16 需单独开启实时通知授权，否则只会显示普通横幅，不会在顶部显示流体云胶囊。"
        : "当前系统版本低于 Android 16，提醒将以高优先级顶部横幅和锁屏通知展示，无需额外开启流体云。",
      islandPath: hasNativeLive
        ? "路径：点「去开启」优先直达实时通知页；若未看到，请到「系统设置 → 通知与控制中心 → 流体云」开启广工课表。"
        : "路径：确保通知管理中已允许「横幅通知」与「锁屏通知」。",
      expectIsland: "流体云胶囊",
      supportsIsland: hasNativeLive,
      canDetectIsland: hasNativeLive,
      usePromotedIntent: hasNativeLive,
    };
  }

  if (brandFamily === "xiaomi") {
    const islandCapable = Boolean(status?.islandFeature === true && Number(status?.protocol || 0) >= 3);
    return {
      family: "xiaomi",
      label: "小米 / Redmi（HyperOS）",
      autostartPath:
        "路径：点「去开启」直达「自启动管理」勾选广工课表；同时在省电策略中选择「无限制」，避免划掉后台或重启后漏推。",
      islandGroupTitle: islandCapable
        ? "二、开启小米超级岛（焦点通知）"
        : "二、本机提醒样式说明（小米 / Redmi）",
      islandTitle: islandCapable ? "开启焦点通知权限" : "高优先级横幅提醒",
      islandTag: islandCapable ? "上岛必开" : "无需开岛",
      islandDesc: islandCapable
        ? "开启后，课前倒计时、考试安排和明日课程会以超级岛胶囊形式常驻状态栏顶部。"
        : "当前系统未提供 HyperOS 3 超级岛能力，提醒会以高优先级通知栏与锁屏横幅展示。",
      islandPath: islandCapable
        ? "路径：点「去开启」→ 打开「焦点通知」开关；若侧载安装包未显示该开关，受系统白名单限制会自动退回高优先级横幅提醒。"
        : "路径：在系统通知设置中保持「允许通知」与「悬浮通知」开启即可。",
      expectIsland: "小米超级岛",
      supportsIsland: islandCapable,
      canDetectIsland: islandCapable,
      usePromotedIntent: false,
    };
  }

  if (brandFamily === "originos") {
    if (brandFamily === "samsung") {
    const hasNativeLive = sdkInt >= 36;
    return {
      family: "samsung",
      label: "三星（One UI）",
      autostartPath:
        "路径：设置 → 应用程序 → 广工课表 → 电池 → 选择「不受限制」，防止休眠拦截提醒。",
      islandGroupTitle: hasNativeLive
        ? "二、实时通知与 Now Bar（Samsung One UI）"
        : "二、横幅提醒与锁屏日程（Samsung One UI）",
      islandTitle: hasNativeLive ? "开启实时通知权限" : "开启锁屏与横幅通知",
      islandTag: hasNativeLive ? "系统策略" : "横幅必看",
      islandDesc:
        "三星锁屏 Now Bar 原生接入三星日历日程；同步到系统日历即可在锁屏实时窗展示下节课，并联动 Galaxy Watch。",
      islandPath:
        "路径：优先推荐上方「同步到系统日历」；若仅用 App 提醒，请开启通知与不受限电池。",
      expectIsland: "Now Bar / 系统日历",
      supportsIsland: hasNativeLive,
      canDetectIsland: hasNativeLive,
      usePromotedIntent: hasNativeLive,
    };
  }

  const hasNativeLive = sdkInt >= 36;
    return {
      family: "originos",
      label: hasNativeLive ? "OriginOS 6（vivo / iQOO）" : "vivo / iQOO（OriginOS）",
      autostartPath:
        "路径：i管家 → 应用管理 → 权限管理 → 自启动，开启「广工课表」防止划掉后台卡片或重启后失效。",
      islandGroupTitle: hasNativeLive
        ? "二、开启原子岛 / 实时通知（vivo / iQOO）"
        : "二、OriginOS 原子岛与后台高耗电",
      islandTitle: hasNativeLive
        ? "开启实时通知（原子岛）权限"
        : "确认原子通知与后台高耗电",
      islandTag: hasNativeLive ? "上岛必开" : "系统策略",
      islandDesc: hasNativeLive
        ? "OriginOS 6（Android 16）需开启实时通知权限才能投射到顶部原子岛；未开启时自动以高优先级横幅提醒。"
        : "当前系统低于 Android 16，OriginOS 私有原子通知受系统白名单限制；已按官方字段尝试，未上岛时自动显示高优先级顶部横幅。",
      islandPath: hasNativeLive
        ? "路径：点「去开启」优先直达实时通知授权页并允许「广工课表」；若未看到，请前往「系统设置 → 通知与状态栏 → 原子岛」开启。"
        : "路径：系统设置 → 通知与状态栏 → 原子通知，确认未屏蔽广工课表；并在电池中开启「允许后台高耗电」。",
      expectIsland: hasNativeLive ? "原子岛胶囊" : "原子岛 / 横幅",
      supportsIsland: true,
      canDetectIsland: hasNativeLive,
      usePromotedIntent: hasNativeLive,
    };
  }

  if (brandFamily === "honor" || brandFamily === "huawei") {
    if (brandFamily === "samsung") {
    const hasNativeLive = sdkInt >= 36;
    return {
      family: "samsung",
      label: "三星（One UI）",
      autostartPath:
        "路径：设置 → 应用程序 → 广工课表 → 电池 → 选择「不受限制」，防止休眠拦截提醒。",
      islandGroupTitle: hasNativeLive
        ? "二、实时通知与 Now Bar（Samsung One UI）"
        : "二、横幅提醒与锁屏日程（Samsung One UI）",
      islandTitle: hasNativeLive ? "开启实时通知权限" : "开启锁屏与横幅通知",
      islandTag: hasNativeLive ? "系统策略" : "横幅必看",
      islandDesc:
        "三星锁屏 Now Bar 原生接入三星日历日程；同步到系统日历即可在锁屏实时窗展示下节课，并联动 Galaxy Watch。",
      islandPath:
        "路径：优先推荐上方「同步到系统日历」；若仅用 App 提醒，请开启通知与不受限电池。",
      expectIsland: "Now Bar / 系统日历",
      supportsIsland: hasNativeLive,
      canDetectIsland: hasNativeLive,
      usePromotedIntent: hasNativeLive,
    };
  }

  const hasNativeLive = sdkInt >= 36;
    const brandName = brandFamily === "honor" ? "荣耀（MagicOS）" : "华为（HarmonyOS）";
    return {
      family: brandFamily,
      label: brandName,
      autostartPath:
        "路径：系统设置 → 应用 → 应用启动管理 → 找到「广工课表」关闭自动管理，勾选「允许自启动 + 允许后台活动」。",
      islandGroupTitle: hasNativeLive
        ? `二、开启系统实时通知（${brandName}）`
        : `二、横幅提醒说明（${brandName}）`,
      islandTitle: hasNativeLive ? "开启实时通知权限" : "开启锁屏与顶部横幅通知",
      islandTag: hasNativeLive ? "上岛必开" : "横幅必看",
      islandDesc: hasNativeLive
        ? "开启 Android 16 实时通知后，是否显示状态栏胶囊由系统 SystemUI 决定，未上岛时自动以高优先级横幅提醒。"
        : "灵动胶囊 / 实况窗暂未向个人侧载课表开放，App 会以高优先级横幅 + 锁屏通知准时提醒。",
      islandPath:
        "路径：应用通知管理 → 课程与考试焦点提醒 → 打开「横幅」与「锁屏通知」。",
      expectIsland: hasNativeLive ? "实时通知 / 横幅" : "高优先级横幅",
      supportsIsland: hasNativeLive,
      canDetectIsland: hasNativeLive,
      usePromotedIntent: hasNativeLive,
    };
  }

  if (brandFamily === "samsung") {
    const hasNativeLive = sdkInt >= 36;
    return {
      family: "samsung",
      label: "三星（One UI）",
      autostartPath:
        "路径：设置 → 应用程序 → 广工课表 → 电池 → 选择「不受限制」，防止休眠拦截提醒。",
      islandGroupTitle: hasNativeLive
        ? "二、实时通知与 Now Bar（Samsung One UI）"
        : "二、横幅提醒与锁屏日程（Samsung One UI）",
      islandTitle: hasNativeLive ? "开启实时通知权限" : "开启锁屏与横幅通知",
      islandTag: hasNativeLive ? "系统策略" : "横幅必看",
      islandDesc:
        "三星锁屏 Now Bar 原生接入三星日历日程；同步到系统日历即可在锁屏实时窗展示下节课，并联动 Galaxy Watch。",
      islandPath:
        "路径：优先推荐上方「同步到系统日历」；若仅用 App 提醒，请开启通知与不受限电池。",
      expectIsland: "Now Bar / 系统日历",
      supportsIsland: hasNativeLive,
      canDetectIsland: hasNativeLive,
      usePromotedIntent: hasNativeLive,
    };
  }

  const hasNativeLive = sdkInt >= 36;
  return {
    family: "standard",
    label: hasNativeLive ? "Android 16 设备" : "当前 Android 设备",
    autostartPath:
      "路径：若系统有后台自启动限制，请在应用详情中放行；原生 Android 如无单独自启动项，直接点下方「我已开启」确认即可。",
    islandGroupTitle: hasNativeLive ? "二、开启 Android 16 实时通知" : "二、本机提醒样式说明",
    islandTitle: hasNativeLive ? "开启实时通知（Live Updates）" : "高优先级横幅提醒",
    islandTag: hasNativeLive ? "上岛必开" : "无需开岛",
    islandDesc: hasNativeLive
      ? "开启 Android 16 公共实时通知权限后，可请求状态栏实时胶囊展示；是否显示由 SystemUI 决定。"
      : "当前系统未提供原生实时通知接口，提醒会以标准高优先级通知栏与锁屏横幅展示，无需额外设置上岛。",
    islandPath: hasNativeLive
      ? "路径：点「去开启」直达系统实时通知授权页并允许「广工课表」。"
      : "只需确保上方 4 项后台必开权限全部就绪即可准时收到提醒。",
    expectIsland: hasNativeLive ? "实时通知胶囊" : "高优先级横幅",
    supportsIsland: hasNativeLive,
    canDetectIsland: hasNativeLive,
    usePromotedIntent: hasNativeLive,
  };
}

function buildPermissionChecklistModel(status) {
  const isNative = Boolean(window.GDUTSchedule?.requestFocusStatus);
  const brand = resolveBrandGuide(status);
  const notificationsOk = Boolean(status?.notifications && status?.channelEnabled !== false);
  const exactAlarmOk = status?.exactAlarmAllowed === true;
  const batteryOk = status?.batteryUnrestricted === true;
  const autostartOk = Boolean(state.permissionGuide.autostartConfirmed);

  let islandOk = true;
  if (brand.supportsIsland) {
    if (brand.family === "xiaomi") {
      islandOk = Boolean(status?.focusQuerySucceeded && status?.permission);
    } else if (brand.canDetectIsland) {
      islandOk = status?.promotedNotificationsAllowed === true;
    } else {
      islandOk = Boolean(state.permissionGuide.islandConfirmed);
    }
  }

  const bgItems = [
    {
      key: "notifications",
      title: "允许发送通知",
      tag: "必开",
      tagTone: "must",
      ok: notificationsOk,
      critical: !notificationsOk,
      desc: notificationsOk
        ? "已允许发送通知与课程提醒通道。"
        : status?.notifications && status?.channelEnabled === false
          ? "「课程与考试焦点提醒」通知通道被关闭，请在通知设置中重新开启。"
          : "未开启通知时，课前、考试及明日课程提醒均无法弹出。",
      path: "",
      actionLabel: notificationsOk ? "已开启" : "去开启",
      manualConfirm: false,
    },
    {
      key: "exactAlarm",
      title: "允许精确闹钟提醒",
      tag: "必开",
      tagTone: "must",
      ok: exactAlarmOk,
      critical: false,
      desc: exactAlarmOk
        ? "已授权准点唤醒，课前倒计时可按分钟精确触发。"
        : "未开启时系统会把闹钟延迟合并 5–15 分钟，容易错过上课时间。",
      path: "",
      actionLabel: exactAlarmOk ? "已开启" : "去开启",
      manualConfirm: false,
    },
    {
      key: "battery",
      title: "后台电池无限制（忽略省电优化）",
      tag: "必开",
      tagTone: "must",
      ok: batteryOk,
      critical: false,
      desc: batteryOk
        ? "已加入电池白名单，锁屏息屏待机期间不会被系统冻结。"
        : "受电池优化限制，待机一段时间后系统会拦截后台定时唤醒。",
      path: "",
      actionLabel: batteryOk ? "已开启" : "一键放行",
      manualConfirm: false,
    },
    {
      key: "autostart",
      title: "允许后台自启动（防划掉 / 重启）",
      tag: "必开",
      tagTone: "must",
      ok: autostartOk,
      critical: false,
      desc: autostartOk
        ? "已确认开启自启动；划掉多任务卡片或重启手机后仍会自动恢复提醒。"
        : "未开启时，划掉后台或重启手机后系统会拦截闹钟；系统无法自动检测，去开启后请点下方确认。",
      path: brand.autostartPath,
      actionLabel: autostartOk ? "已确认" : "去开启",
      manualConfirm: true,
    },
  ];

  const islandItem = {
    key: "island",
    title: brand.islandTitle,
    tag: brand.islandTag,
    tagTone: brand.supportsIsland ? "warn" : "neutral",
    ok: islandOk,
    infoOnly: !brand.supportsIsland,
    critical: false,
    desc: brand.islandDesc,
    path: brand.islandPath,
    actionLabel: !brand.supportsIsland
      ? "查看通知"
      : islandOk
        ? brand.canDetectIsland
          ? "已开启"
          : "已确认"
        : "去开启",
    manualConfirm: brand.supportsIsland && !brand.canDetectIsland,
  };

  let level = "ok";
  let pill = "全部就绪";
  let bannerTitle = "";
  let bannerSub = "";

  if (!isNative) {
    level = "neutral";
    pill = status?.conclusionLabel || "浏览器预览";
  } else if (!notificationsOk) {
    level = "err";
    pill = "无法推送";
    bannerTitle = "通知权限未开启，所有提醒均不会弹出";
    bannerSub = "请先允许「广工课表」发送通知。";
  } else {
    const missing = [];
    if (!exactAlarmOk) missing.push("精确闹钟");
    if (!batteryOk) missing.push("电池无限制");
    if (!autostartOk) missing.push("后台自启动");
    if (missing.length > 0) {
      level = "warn";
      pill = "后台可能漏推";
      bannerTitle = `还差 ${missing.join("、")}，不打开 App 可能收不到提醒`;
      bannerSub = "4 项后台必开权限全部放行后即可稳定静默推送。";
    } else if (brand.supportsIsland && brand.canDetectIsland && !islandOk) {
      level = "warn";
      pill = "仅普通横幅";
      bannerTitle = `4 项后台已全开，但${brand.family === "coloros" ? "流体云 / 实时通知" : brand.family === "xiaomi" ? "焦点通知" : "实时通知"}未开启`;
      bannerSub = "当前会退回普通通知栏提醒，开启后即可顶部上岛。";
    } else if (brand.supportsIsland && !brand.canDetectIsland && !islandOk) {
      level = "warn";
      pill = "待确认上岛";
      bannerTitle = "4 项后台已全开，建议再确认一次原子通知开关";
      bannerSub = "点击查看 OriginOS 原子通知路径并确认。";
    }
  }

  const pendingItems = [...bgItems, islandItem].filter(
    (item) => !item.infoOnly && !item.ok,
  );
  const expectLabel =
    brand.supportsIsland && (!brand.canDetectIsland || islandOk)
      ? brand.expectIsland
      : "高优先级横幅";

  return {
    isNative,
    brand,
    bgItems,
    islandItem,
    pendingItems,
    level,
    pill,
    bannerTitle,
    bannerSub,
    expectLabel,
  };
}

function renderPermissionItemHtml(item, { compact = false } = {}) {
  const iconClass = item.infoOnly
    ? "is-info"
    : item.ok
      ? "is-ok"
      : item.critical
        ? "is-err"
        : "is-warn";
  const iconText = item.infoOnly ? "i" : item.ok ? "✓" : "!";
  const cardClass = item.infoOnly || item.ok
    ? ""
    : item.critical
      ? " is-critical"
      : " is-pending";
  const tagClass =
    item.tagTone === "must"
      ? "is-must"
      : item.tagTone === "warn"
        ? "is-warn"
        : "is-neutral";
  const btnClass = item.ok && !item.infoOnly ? "perm-action-btn is-done" : "perm-action-btn";
  const pathHtml =
    !compact && item.path
      ? `<div class="perm-path-box">${escapeHtml(item.path)}</div>`
      : "";
  const confirmHtml =
    item.manualConfirm && !item.ok
      ? `<div class="perm-confirm-row">
          <button class="text-button perm-confirm-btn" type="button" data-perm-confirm="${escapeHtml(item.key)}">
            我已在系统里开启 → 标记完成
          </button>
        </div>`
      : item.manualConfirm && item.ok
        ? `<div class="perm-confirm-row">
            <button class="text-button perm-confirm-btn is-muted" type="button" data-perm-reset="${escapeHtml(item.key)}">
              重新设为待确认
            </button>
          </div>`
        : "";

  return `<div class="perm-item${cardClass}">
    <div class="perm-item-top">
      <div class="perm-item-main">
        <span class="perm-state-dot ${iconClass}" aria-hidden="true">${iconText}</span>
        <div class="perm-item-copy">
          <div class="perm-item-title-row">
            <strong>${escapeHtml(item.title)}</strong>
            ${item.tag ? `<span class="perm-mini-tag ${tagClass}">${escapeHtml(item.tag)}</span>` : ""}
          </div>
          <p>${escapeHtml(item.desc)}</p>
        </div>
      </div>
      <button class="${btnClass}" type="button" data-perm-action="${escapeHtml(item.key)}">
        ${escapeHtml(item.actionLabel)}
      </button>
    </div>
    ${pathHtml}
    ${confirmHtml}
  </div>`;
}

function resolveIslandRecommendation(status) {
  const brand = resolveBrandGuide(status);
  const sdkInt = Number(status?.sdkInt || 0);
  const androidRelease = status?.androidRelease || (sdkInt > 0 ? `API ${sdkInt}` : "");
  const modelText = [status?.brand || status?.manufacturer || "", status?.model || ""]
    .filter(Boolean)
    .join(" ")
    .trim();
  const osSuffix = androidRelease ? ` · Android ${androidRelease}` : "";
  const detectLabel = modelText
    ? `已识别：${brand.label}（${modelText}${osSuffix}）`
    : `已识别：${brand.label}${osSuffix}`;

  if (brand.family === "xiaomi" && brand.supportsIsland) {
    return {
      brand,
      recommended: "native",
      detectLabel,
      expectLabel: "小米超级岛全程倒计时",
      nativeTitle: "App 原生小米超级岛",
      nativeDesc:
        "检测到本机支持 HyperOS 3 超级岛，开启焦点通知与后台权限后，课前倒计时、考试和明日课程将常驻状态栏顶部。",
      nativeBullets: ["原生超级岛", "课前实时倒计时", "考试/明日课上岛"],
      calendarTitle: "同步到小米日历",
      calendarDesc:
        "额外把课程与考试写进小米日历，方便小米手环 / 手表同步查看与系统日程备份。",
      calendarBullets: ["联动手环/手表", "不怕杀后台"],
      bridgeTitle: "",
      bridgeSub: "",
    };
  }

  if (brand.family === "coloros" && sdkInt >= 36) {
    return {
      brand,
      recommended: "native",
      detectLabel,
      expectLabel: "ColorOS 流体云胶囊",
      nativeTitle: "App 原生流体云推送",
      nativeDesc:
        "ColorOS 16（Android 16）支持原生实时通知，开启权限后课前进度与考试提醒可直接投射到流体云胶囊。",
      nativeBullets: ["原生流体云", "课前倒计时胶囊"],
      calendarTitle: "同步到系统日历",
      calendarDesc:
        "若不想单独配置后台自启动，也可直接同步到 OPPO 日历，由系统日历接管准点提醒。",
      calendarBullets: ["免后台配置", "系统日历接管"],
      bridgeTitle: "",
      bridgeSub: "",
    };
  }

  if (brand.family === "standard" && sdkInt >= 36) {
    return {
      brand,
      recommended: "native",
      detectLabel,
      expectLabel: "Android 16 实时通知胶囊",
      nativeTitle: "App 原生实时通知（Live Updates）",
      nativeDesc:
        "当前 Android 16 系统支持公共实时通知胶囊，开启实时通知权限即可在状态栏显示课前提醒。",
      nativeBullets: ["原生实时胶囊", "支持倒计时进度"],
      calendarTitle: "同步到系统日历",
      calendarDesc:
        "将剩余课程与考试同步进系统日历，作为跨设备与穿戴设备的双保险提醒。",
      calendarBullets: ["跨设备同步", "不怕杀后台"],
      bridgeTitle: "",
      bridgeSub: "",
    };
  }

  if (brand.family === "originos") {
    return {
      brand,
      recommended: "calendar",
      detectLabel,
      expectLabel: "vivo 原子岛 + 锁屏日程",
      nativeTitle: "App 本地横幅推送",
      nativeDesc:
        "国行 OriginOS 未向未上架应用开放原子岛实时通知开关，App 自身仅能发送高优先级横幅与锁屏通知。",
      nativeBullets: ["需开 4 项后台权限", "仅普通横幅"],
      calendarTitle: "同步到 vivo 日历（推荐上原子岛）",
      calendarDesc:
        "vivo 自带日历拥有系统白名单，写入课程和考试后，到点可直接触发原子岛与锁屏日程，且不怕后台被杀。",
      calendarBullets: ["支持原子岛", "不怕杀后台", "一键可清空"],
      bridgeTitle: "vivo 原子岛推荐方案：系统日历同步",
      bridgeSub:
        "国行 OriginOS 限制第三方直接上岛；开启上方「同步到系统日历」，即可借自带日历触发原子岛与锁屏日程。",
    };
  }

  if (brand.family === "huawei" || brand.family === "honor") {
    const osLabel = brand.family === "honor" ? "荣耀灵动胶囊" : "华为实况窗";
    return {
      brand,
      recommended: "calendar",
      detectLabel,
      expectLabel: `${osLabel} / 系统日历提醒`,
      nativeTitle: "App 本地横幅推送",
      nativeDesc: `${osLabel}暂未向个人侧载课表开放，App 自身仅能以高优先级横幅和锁屏通知提醒。`,
      nativeBullets: ["需手动放行启动管理", "仅普通横幅"],
      calendarTitle: "同步到系统日历（推荐上实况提醒）",
      calendarDesc:
        "借手机自带日历触发系统原生提醒、锁屏日程与胶囊，并自动同步到华为 / 荣耀手表手环。",
      calendarBullets: ["系统日历白名单", "联动手表手环", "不怕杀后台"],
      bridgeTitle: `${brand.label}推荐方案：系统日历同步`,
      bridgeSub: `系统限制第三方直接上${osLabel}；开启上方「同步到系统日历」，即可借自带日历触发原生提醒。`,
    };
  }

  if (brand.family === "samsung") {
    return {
      brand,
      recommended: "calendar",
      detectLabel,
      expectLabel: "锁屏 Now Bar + 系统日历",
      nativeTitle: "App 本地通知推送",
      nativeDesc: "由 App 后台闹钟推送通知，需在电池设置中设为「不受限制」防止休眠拦截。",
      nativeBullets: ["App 独立提醒", "高优先级横幅"],
      calendarTitle: "同步到三星日历（推荐上 Now Bar）",
      calendarDesc:
        "三星锁屏底部 Now Bar 原生接入三星日历日程，写入后可直接在锁屏实时窗查看下节课并联动手表。",
      calendarBullets: ["原生 Now Bar", "联动 Galaxy Watch", "免杀后台"],
      bridgeTitle: "三星 One UI 推荐方案：系统日历同步",
      bridgeSub:
        "同步到三星日历即可在锁屏 Now Bar 直接看到下节课，且无需担心后台休眠漏推。",
    };
  }

  return {
    brand,
    recommended: "calendar",
    detectLabel,
    expectLabel: "系统日历强提醒",
    nativeTitle: "App 后台高优先级横幅",
    nativeDesc:
      "当前系统版本不支持第三方应用直接上灵动岛，开启后台 4 项权限后可准点接收横幅与锁屏通知。",
    nativeBullets: ["每日 18:00 明日课", "高优先级横幅"],
    calendarTitle: "同步到系统日历（推荐省心提醒）",
    calendarDesc:
      "由手机自带日历接管课前与考试提醒，免去繁琐后台保活配置，同时可联动系统日程卡片与穿戴设备。",
    calendarBullets: ["彻底防漏推", "免后台保活", "一键可清空"],
    bridgeTitle: "推荐尝试：同步到系统日历",
    bridgeSub:
      "当前系统版本无法由 App 直接上岛；开启上方「同步到系统日历」由系统日历接管提醒，彻底防杀后台漏推。",
  };
}

function getEffectiveDeliveryMode(status = state.focusStatus) {
  if (
    state.permissionGuide.deliveryMode === "calendar" ||
    state.permissionGuide.deliveryMode === "native"
  ) {
    return state.permissionGuide.deliveryMode;
  }
  return resolveIslandRecommendation(status).recommended;
}

function renderPermissionGuideUi(status) {
  const model = buildPermissionChecklistModel(status);
  const rec = resolveIslandRecommendation(status);
  const effectiveMode = getEffectiveDeliveryMode(status);
  const calSyncedTotal = Number(state.calendarSync?.status?.syncedTotal || 0);
  const calPrimaryReady = effectiveMode === "calendar" && calSyncedTotal > 0;

  if (elements.focusSupport) {
    if (calPrimaryReady) {
      elements.focusSupport.classList.toggle("ready", true);
      elements.focusSupport.classList.toggle("is-warn", false);
      elements.focusSupport.classList.toggle("is-error", false);
      elements.focusSupport.textContent = "日历主通道";
    } else {
      elements.focusSupport.classList.toggle("ready", model.level === "ok");
      elements.focusSupport.classList.toggle("is-warn", model.level === "warn");
      elements.focusSupport.classList.toggle("is-error", model.level === "err");
      elements.focusSupport.textContent = model.pill;
    }
  }

  if (elements.minePermissionBanner) {
    if (model.isNative && calPrimaryReady) {
      elements.minePermissionBanner.classList.remove("hidden", "is-error");
      elements.minePermissionBanner.classList.add("is-ok");
      elements.minePermissionBannerTitle.textContent = `已启用推荐方案：系统日历上岛（${rec.expectLabel}）`;
      elements.minePermissionBannerSub.textContent =
        state.permissionGuide.dedupNativeWhenCalendar !== false
          ? "已写入系统日历，且已自动防重复弹窗；点击右侧可随时切换方式。"
          : "已写入系统日历并保留 App 本地双提醒；点击右侧可随时切换方式。";
      if (elements.minePermissionBannerAction) {
        elements.minePermissionBannerAction.textContent = "切换方式";
        elements.minePermissionBannerAction.dataset.bannerAction = "wizard";
      }
    } else if (
      model.isNative &&
      effectiveMode === "calendar" &&
      calSyncedTotal === 0
    ) {
      elements.minePermissionBanner.classList.remove("hidden", "is-error", "is-ok");
      elements.minePermissionBannerTitle.textContent = `已识别 ${rec.brand.label}，推荐用系统日历上岛`;
      elements.minePermissionBannerSub.textContent =
        "点右侧一键选择或直接同步到系统日历，即可触发系统原生提醒与上岛。";
      if (elements.minePermissionBannerAction) {
        elements.minePermissionBannerAction.textContent = "立即配置";
        elements.minePermissionBannerAction.dataset.bannerAction = "wizard";
      }
    } else {
      const showBanner = Boolean(model.isNative && model.bannerTitle);
      elements.minePermissionBanner.classList.toggle("hidden", !showBanner);
      elements.minePermissionBanner.classList.remove("is-ok");
      elements.minePermissionBanner.classList.toggle("is-error", model.level === "err");
      if (showBanner) {
        elements.minePermissionBannerTitle.textContent = model.bannerTitle;
        elements.minePermissionBannerSub.textContent = model.bannerSub;
        if (elements.minePermissionBannerAction) {
          elements.minePermissionBannerAction.textContent = "去修复";
          elements.minePermissionBannerAction.dataset.bannerAction = "permissions";
        }
      }
    }
  }

  if (elements.focusBgProgress && elements.focusBgChecklist) {
    const doneCount = model.bgItems.filter((item) => item.ok).length;
    elements.focusBgProgress.textContent = `${doneCount} / ${model.bgItems.length} 已就绪`;
    elements.focusBgChecklist.innerHTML = model.bgItems
      .map((item) => renderPermissionItemHtml(item))
      .join("");
  }

  if (elements.focusIslandGroupTitle) {
    elements.focusIslandGroupTitle.textContent = model.brand.islandGroupTitle;
  }
  if (elements.focusIslandProgress && elements.focusIslandChecklist) {
    elements.focusIslandProgress.textContent = model.islandItem.infoOnly
      ? "已适配"
      : model.islandItem.ok
        ? "已就绪"
        : "待开启";
    elements.focusIslandChecklist.innerHTML = renderPermissionItemHtml(model.islandItem);
  }

  if (elements.focusTestExpect) {
    elements.focusTestExpect.textContent = model.expectLabel;
  }

  if (elements.focusCalendarBridge) {
    const recommendCalendarBridge =
      rec.recommended === "calendar" && !calPrimaryReady;
    elements.focusCalendarBridge.classList.toggle("hidden", !recommendCalendarBridge);
    if (recommendCalendarBridge) {
      if (elements.focusCalendarBridgeTitle) {
        elements.focusCalendarBridgeTitle.textContent =
          rec.bridgeTitle || "系统日历推荐方案";
      }
      if (elements.focusCalendarBridgeSub) {
        elements.focusCalendarBridgeSub.textContent =
          rec.bridgeSub ||
          "开启上方「同步到系统日历」，即可借自带日历触发系统原生提醒。";
      }
    }
  }
  if (elements.focusCard) {
    elements.focusCard.classList.toggle("is-primary-route", effectiveMode === "native");
  }
  renderCalendarSyncCard();
  if (
    elements.islandWizardDialog &&
    !elements.islandWizardDialog.classList.contains("hidden")
  ) {
    renderIslandWizardDialog();
  }

  renderPermissionGuideDialogContent(model);
}

function renderPermissionGuideDialogContent(model) {
  if (!elements.permissionGuideList) return;
  if (elements.permissionGuideNote) {
    elements.permissionGuideNote.textContent = `已按你的 ${model.brand.label} 匹配对应系统开关；去系统开启后返回本页会自动刷新状态。`;
  }
  if (model.pendingItems.length === 0) {
    elements.permissionGuideSubtitle.textContent =
      "所有推荐权限均已开启，现在可以安心在后台接收课前与考试提醒。";
    elements.permissionGuideList.innerHTML = `<div class="perm-all-done">
      <strong>全部配置已完成</strong>
      <p>不打开 App、锁屏或重启手机后也会按时弹出提醒。</p>
    </div>`;
    if (elements.permissionGuideLater) {
      elements.permissionGuideLater.classList.add("hidden");
    }
    if (elements.permissionGuideDone) {
      elements.permissionGuideDone.textContent = "开始使用";
    }
    return;
  }

  elements.permissionGuideSubtitle.textContent = `检测到本机还有 ${model.pendingItems.length} 项权限待完成，配好后不打开 App 也能稳收提醒。`;
  elements.permissionGuideList.innerHTML = model.pendingItems
    .map((item) => renderPermissionItemHtml(item, { compact: false }))
    .join("");
  if (elements.permissionGuideLater) {
    elements.permissionGuideLater.classList.remove("hidden");
  }
  if (elements.permissionGuideDone) {
    elements.permissionGuideDone.textContent = "我已了解，开始使用";
  }
}

function openPermissionGuideDialog() {
  if (!elements.permissionGuideDialog) return;
  if (state.focusStatus) {
    renderPermissionGuideDialogContent(buildPermissionChecklistModel(state.focusStatus));
  }
  openDialog(elements.permissionGuideDialog);
  refreshFocusStatus();
}

function renderIslandWizardDialog() {
  if (!elements.islandWizardDialog) return;
  const rec = resolveIslandRecommendation(state.focusStatus);
  const draft =
    state.wizardDraftMode === "calendar" || state.wizardDraftMode === "native"
      ? state.wizardDraftMode
      : getEffectiveDeliveryMode(state.focusStatus);
  state.wizardDraftMode = draft;

  if (elements.islandWizardDetectText) {
    elements.islandWizardDetectText.textContent = rec.detectLabel;
  }
  if (elements.wizardNativeTitle) elements.wizardNativeTitle.textContent = rec.nativeTitle;
  if (elements.wizardNativeDesc) elements.wizardNativeDesc.textContent = rec.nativeDesc;
  if (elements.wizardNativeBullets) {
    elements.wizardNativeBullets.innerHTML = rec.nativeBullets
      .map((item) => `<span class="wizard-bullet-pill">${escapeHtml(item)}</span>`)
      .join("");
  }
  if (elements.wizardNativeTag) {
    const recNative = rec.recommended === "native";
    elements.wizardNativeTag.textContent = recNative ? "本机推荐" : "可选方案";
    elements.wizardNativeTag.classList.toggle("is-recommended", recNative);
  }

  if (elements.wizardCalendarTitle) elements.wizardCalendarTitle.textContent = rec.calendarTitle;
  if (elements.wizardCalendarDesc) elements.wizardCalendarDesc.textContent = rec.calendarDesc;
  if (elements.wizardCalendarBullets) {
    elements.wizardCalendarBullets.innerHTML = rec.calendarBullets
      .map((item) => `<span class="wizard-bullet-pill">${escapeHtml(item)}</span>`)
      .join("");
  }
  if (elements.wizardCalendarTag) {
    const recCal = rec.recommended === "calendar";
    elements.wizardCalendarTag.textContent = recCal ? "本机推荐" : "可选备份";
    elements.wizardCalendarTag.classList.toggle("is-recommended", recCal);
  }

  const selectNative = draft === "native";
  if (elements.wizardOptNative) {
    elements.wizardOptNative.classList.toggle("is-selected", selectNative);
    elements.wizardOptNative.setAttribute("aria-checked", selectNative ? "true" : "false");
  }
  if (elements.wizardOptCalendar) {
    elements.wizardOptCalendar.classList.toggle("is-selected", !selectNative);
    elements.wizardOptCalendar.setAttribute("aria-checked", !selectNative ? "true" : "false");
  }

  const dedupOn = state.permissionGuide.dedupNativeWhenCalendar !== false;
  if (elements.wizardDedupRow) {
    elements.wizardDedupRow.classList.toggle("hidden", selectNative);
  }
  if (elements.wizardDedupToggle) {
    elements.wizardDedupToggle.classList.toggle("is-on", dedupOn);
    elements.wizardDedupToggle.setAttribute("aria-checked", dedupOn ? "true" : "false");
  }

  if (elements.islandWizardApply) {
    elements.islandWizardApply.textContent = selectNative
      ? "前往开启原生上岛权限"
      : "一键同步到系统日历";
  }
}

function openIslandWizardDialog({ subtitle = "" } = {}) {
  if (!elements.islandWizardDialog) return;
  state.wizardDraftMode = getEffectiveDeliveryMode(state.focusStatus);
  if (elements.islandWizardSubtitle) {
    elements.islandWizardSubtitle.textContent =
      subtitle ||
      "已根据你的机型与系统版本自动推荐最佳方案，之后随时可在「我的」页切换。";
  }
  renderIslandWizardDialog();
  openDialog(elements.islandWizardDialog);
  refreshFocusStatus();
}

function markDeliveryWizardSeen() {
  state.permissionGuide.firstSyncPrompted = true;
  state.permissionGuide.deliveryWizardVersion = DELIVERY_WIZARD_VERSION;
  savePermissionGuideState();
}

function applyIslandWizardChoice() {
  const chosen =
    state.wizardDraftMode === "calendar" ? "calendar" : "native";
  state.permissionGuide.deliveryMode = chosen;
  markDeliveryWizardSeen();
  closeDialog(elements.islandWizardDialog);

  if (chosen === "calendar") {
    syncFocusSchedule({ skipCalendarAutoSync: true });
    if (state.view !== "mine") {
      setView("mine");
    }
    renderPermissionGuideUi(state.focusStatus);
    syncCurrentScheduleToCalendar();
    return;
  }

  syncFocusSchedule({ skipCalendarAutoSync: true });
  renderPermissionGuideUi(state.focusStatus);
  openPermissionGuideDialog();
}

let upgradeWizardCheckScheduled = false;

function maybePromptIslandWizard({ trigger = "first-sync" } = {}) {
  if (!window.GDUTSchedule?.requestFocusStatus) return;
  if (!state.courses.length) return;
  if (
    trigger === "upgrade" &&
    state.permissionGuide.deliveryWizardVersion >= DELIVERY_WIZARD_VERSION
  ) {
    return;
  }
  if (
    trigger === "first-sync" &&
    state.permissionGuide.firstSyncPrompted &&
    state.permissionGuide.deliveryWizardVersion >= DELIVERY_WIZARD_VERSION
  ) {
    return;
  }

  refreshFocusStatus({
    onReady(status) {
      if (state.permissionGuide.deliveryWizardVersion >= DELIVERY_WIZARD_VERSION) return;
      const model = buildPermissionChecklistModel(status);
      const rec = resolveIslandRecommendation(status);
      const calSyncedTotal = Number(state.calendarSync?.status?.syncedTotal || 0);

      // Existing users who already have their recommended native island fully configured
      // or already synced system calendar should not be interrupted by a popup.
      if (
        trigger === "upgrade" &&
        rec.recommended === "native" &&
        model.pendingItems.length === 0
      ) {
        if (!state.permissionGuide.deliveryMode) {
          state.permissionGuide.deliveryMode = "native";
        }
        markDeliveryWizardSeen();
        renderPermissionGuideUi(status);
        return;
      }
      if (trigger === "upgrade" && calSyncedTotal > 0) {
        if (!state.permissionGuide.deliveryMode) {
          state.permissionGuide.deliveryMode = "calendar";
        }
        markDeliveryWizardSeen();
        renderPermissionGuideUi(status);
        return;
      }
      if (document.querySelector(".dialog-backdrop:not(.hidden)")) return;

      markDeliveryWizardSeen();
      const subtitle =
        trigger === "upgrade"
          ? `新版本新增「系统日历上岛」与机型智能匹配；已识别本机为 ${rec.brand.label}，推荐下方高亮方案。`
          : "课表已同步完成！已按你的机型与系统版本自动推荐最适合的上岛与推送方式。";
      openIslandWizardDialog({ subtitle });
    },
  });
}

function maybePromptFirstSyncPermissionGuide() {
  maybePromptIslandWizard({ trigger: "first-sync" });
}

function triggerPermissionAction(key) {
  const api = window.GDUTSchedule;
  if (!api) {
    toast("系统权限设置仅在 Android App 内生效");
    return;
  }
  try {
    let opened = false;
    if (key === "notifications") {
      opened = Boolean(
        api.requestNotificationPermission
          ? api.requestNotificationPermission()
          : api.openFocusSettings?.(),
      );
      if (opened) state.pendingPermissionReturn = true;
      toast(opened ? "请在系统页面允许「广工课表」发送通知" : "无法打开系统通知设置");
      return;
    }
    if (key === "exactAlarm") {
      opened = Boolean(api.openExactAlarmSettings?.());
      if (opened) state.pendingPermissionReturn = true;
      toast(opened ? "请在系统页面允许「闹钟和提醒」" : "无法打开精确提醒设置");
      return;
    }
    if (key === "battery") {
      opened = Boolean(api.openBatterySettings?.());
      if (opened) state.pendingPermissionReturn = true;
      toast(opened ? "请在弹窗或设置中选择「允许 / 不受限制」" : "无法打开电池设置");
      return;
    }
    if (key === "autostart") {
      opened = Boolean(api.openBackgroundSettings?.());
      if (opened) state.pendingPermissionReturn = true;
      toast(opened ? "开启「允许自启动」后返回本页点「标记完成」" : "无法打开自启动设置");
      return;
    }
    if (key === "island") {
      const model = buildPermissionChecklistModel(state.focusStatus);
      opened = Boolean(
        model.brand.usePromotedIntent && api.openPromotedNotificationSettings
          ? api.openPromotedNotificationSettings()
          : api.openFocusSettings?.(),
      );
      if (opened) state.pendingPermissionReturn = true;
      toast(
        opened
          ? model.brand.family === "coloros"
            ? "请开启「流体云 / 实时通知」开关"
            : model.brand.family === "xiaomi"
              ? "请开启「焦点通知」开关"
              : "已打开系统通知设置"
          : "无法打开系统通知设置",
      );
    }
  } catch {
    state.pendingPermissionReturn = false;
    toast("无法打开对应系统设置页面");
  }
}

function handlePermissionChecklistClick(event) {
  const actionBtn = event.target.closest("[data-perm-action]");
  if (actionBtn) {
    triggerPermissionAction(actionBtn.dataset.permAction);
    return;
  }
  const confirmBtn = event.target.closest("[data-perm-confirm]");
  if (confirmBtn) {
    const key = confirmBtn.dataset.permConfirm;
    if (key === "autostart") state.permissionGuide.autostartConfirmed = true;
    if (key === "island") state.permissionGuide.islandConfirmed = true;
    savePermissionGuideState();
    if (state.focusStatus) renderPermissionGuideUi(state.focusStatus);
    toast("已标记开启；可用下方「发送测试提醒」检查效果");
    return;
  }
  const resetBtn = event.target.closest("[data-perm-reset]");
  if (resetBtn) {
    const key = resetBtn.dataset.permReset;
    if (key === "autostart") state.permissionGuide.autostartConfirmed = false;
    if (key === "island") state.permissionGuide.islandConfirmed = false;
    savePermissionGuideState();
    if (state.focusStatus) renderPermissionGuideUi(state.focusStatus);
  }
}

const FOCUS_SCENE_META = {
  course: { buttonLabel: "发送课前测试" },
  exam: { buttonLabel: "发送考试测试" },
  tomorrow: { buttonLabel: "发送明日测试" },
};

function setFocusTestScene(scene) {
  const next = FOCUS_SCENE_META[scene] ? scene : "course";
  state.focusTestScene = next;
  if (elements.focusSceneControl) {
    for (const btn of elements.focusSceneControl.querySelectorAll("[data-focus-scene]")) {
      const selected = btn.dataset.focusScene === next;
      btn.classList.toggle("is-selected", selected);
      btn.setAttribute("aria-selected", selected ? "true" : "false");
    }
  }
  if (elements.focusTest) {
    elements.focusTest.textContent = FOCUS_SCENE_META[next].buttonLabel;
  }
}

function renderFocusStatus(status) {
  if (!status) return;
  state.focusStatus = status;
  const vendorMode = status.vendorMode || "standard";
  const xiaomi = vendorMode === "xiaomi";
  const fallbackConclusion = status.conclusionLabel || "";

  renderPermissionGuideUi(status);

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
      : status.focusTemplate === "originos-live-update"
        ? "OriginOS 6 原生 Live Update（API 36）"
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
  elements.focusNotice.textContent = status.notice || fallbackConclusion;
}

let focusRequestSeq = 0;

function refreshFocusStatus({ onReady } = {}) {
  const api = window.GDUTSchedule;
  if (!api?.requestFocusStatus) {
    const previewStatus = {
      supported: false,
      ready: false,
      vendorMode: "standard",
      brandFamily: "standard",
      conclusionLabel: "浏览器预览环境",
      protocol: 0,
      permission: false,
      notifications: false,
      channelEnabled: true,
      exactAlarmAllowed: false,
      batteryUnrestricted: false,
      islandFeature: null,
      islandQuerySucceeded: false,
      focusQuerySucceeded: false,
      appVersion: "浏览器预览",
      nextEvent: null,
      notice: "厂商灵动岛/实时通知适配仅在 Android App 内生效。",
    };
    renderFocusStatus(previewStatus);
    onReady?.(previewStatus);
    return;
  }

  focusRequestSeq = (focusRequestSeq + 1) % 1000;
  const requestId = `focus-${Date.now()}${String(focusRequestSeq).padStart(3, "0")}`;
  let timeoutId = null;
  const listener = (event) => {
    if (event.detail?.requestId !== requestId) return;
    clearTimeout(timeoutId);
    window.removeEventListener("gdut-focus-status", listener);
    renderFocusStatus(event.detail);
    onReady?.(event.detail);
  };
  window.addEventListener("gdut-focus-status", listener);
  timeoutId = window.setTimeout(() => {
    window.removeEventListener("gdut-focus-status", listener);
    if (!state.focusStatus) {
      renderFocusStatus({
        supported: false,
        ready: false,
        vendorMode: "standard",
        brandFamily: "standard",
        conclusionLabel: "状态读取超时",
        notifications: false,
        channelEnabled: false,
        exactAlarmAllowed: false,
        batteryUnrestricted: false,
        notice: "读取系统权限状态超时，请切换页面或重新打开 App 重试。",
      });
    }
  }, 10_000);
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
  elements.syncStatus.textContent = signedIn ? "已连接" : "未连接";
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
    !state.tasks.length &&
    !state.customCourseRules.length &&
    !state.partnerSchedule &&
    state.backgroundSettings?.type === "default";
  elements.mineError.textContent = state.error;
  syncMineDataSummary();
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

function weekDayMetadata(week, start) {
  const weekdays = ["一", "二", "三", "四", "五", "六", "日"];
  const monday = start || mondayForDisplayWeek(week);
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
    const examDate = block.dataset.examDate || "";
    const ended =
      Number.isFinite(endAt) && endAt > 0
        ? endAt <= now.getTime()
        : Boolean(examDate && examDate < todayKey);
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
  const badgeText = stacked ? "课程" : "";
  return `<article class="course-block${compact ? " compact" : ""}${course.source === "custom" ? " custom-course" : ""}${past ? " is-past" : ""}${stackMeta.className}" data-course-order="${Math.min(courseIndex, 8)}" data-course-index="${courseIndex}" data-start-period="${course.startPeriod}" data-end-period="${course.endPeriod}" data-period-count="${periodCount}" role="button"${stackMeta.attrs || ' tabindex="0"'} aria-label="${escapeHtml(label)}">
    ${badgeText ? `<span class="stack-kind-badge course-stack-kind">${badgeText}</span>` : ""}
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
  return `<article class="course-block exam-block${periodCount <= 1 ? " compact" : ""}${countdown.ended ? " is-past" : ""}${exam.source === "custom" ? " custom-exam" : ""}${stackMeta.className}" data-course-order="${Math.min(examIndex, 8)}" data-exam-id="${escapeHtml(exam.id)}" data-exam-date="${escapeHtml(exam.date || "")}" data-start-period="${range.startPeriod}" data-end-period="${range.endPeriod}" data-period-count="${periodCount}" data-end-at="${Number(exam.endAt) || 0}" role="button"${stackMeta.attrs || ' tabindex="0"'} aria-label="${escapeHtml(label)}">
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
  const stackStart = Number(stack.dataset.stackStartPeriod) || 1;
  const frontStart = Number(frontCard.dataset.startPeriod) || stackStart;
  stack.style.top = `${Math.max(0, frontStart - stackStart) * 54 + 2}px`;
  stack.style.setProperty("--stack-height", `${periodCount * 54 - 6}px`);
  stack.dataset.frontIndex = String(frontIndex);
  stack.dataset.frontKind = frontCard.dataset.stackKind || "";
  stack.setAttribute(
    "aria-label",
    `重叠安排，当前显示${frontCard.dataset.stackKind === "exam" ? "考试" : frontCard.dataset.stackKind === "partner" ? "好友课程" : "课程"}：${frontCard.dataset.stackName || ""}`,
  );

  const next = cards[(frontIndex + 1) % count];
  const cycleButton = stack.querySelector('[data-stack-direction="cycle"]');
  const describe = (card) =>
    `${card.dataset.stackKind === "exam" ? "考试" : card.dataset.stackKind === "partner" ? "好友课程" : "课程"}“${card.dataset.stackName || ""}”`;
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
  if (state.partnerSchedule?.courses?.length && state.partnerMode !== "me") {
    const partnerWeekend = state.partnerSchedule.courses.some(
      (item) =>
        Number(item.week) === Number(state.selectedWeek) &&
        Number(item.weekday) >= 6,
    );
    if (partnerWeekend) return true;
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
    const peek = nextTomorrowPeek(now);
    countText =
      peek.startsWith("明天 ") || peek.startsWith("明天共 ")
        ? "明天有课"
        : peek.startsWith("明天考试")
          ? "明天有考"
          : "";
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

const PARTNER_LAYOUT_KEY = "gdut-partner-layout-v1";

function hasPartnerSchedule() {
  return Boolean(state.partnerSchedule?.courses?.length || state.partnerSchedule?.exams?.length);
}

function visibleScheduleExams() {
  if (!hasPartnerSchedule() || state.partnerMode === "me") return state.exams;
  const shared = state.partnerSchedule.exams || [];
  return state.partnerMode === "ta" ? shared : [...state.exams, ...shared];
}

function sharedConflicts(item, others) {
  const [start, end] = sharedBounds(item);
  return others.filter(other => {
    const [a, b] = sharedBounds(other);
    return start < b && a < end;
  });
}

function partnerItemsForRange(weekday, range) {
  if (state.partnerMode !== "compare") return [];
  const items = (state.currentWeekPartnerCourses || []).filter((item) => Number(item.weekday) === Number(weekday));
  return sharedConflicts(range, items);
}

function partnerExamSlot(exam, range, week, weekday) {
  return {
    ...range, weekday, week, isExam: true,
    name: state.partnerSchedule.privacy ? "TA 考试" : "考试 · " + exam.course,
    room: state.partnerSchedule.privacy ? "" : exam.location, examTime: exam.time,
  };
}

function partnerExamConflictText(exam) {
  if (state.partnerMode !== "compare" || exam.source === "partner") return "";
  const range = examPeriodRange(exam, PERIOD_TIMES);
  if (!range) return "";
  const week = weekContainingDateKey(exam.date);
  if (!week) return "";
  const weekday = weekDayMetadata(week).findIndex((day) => day.dateKey === exam.date) + 1;
  const courses = (state.partnerSchedule?.courses || []).filter((item) =>
    Number(item.week) === week && Number(item.weekday) === weekday,
  );
  const exams = (state.partnerSchedule?.exams || []).filter((item) => item.date === exam.date);
  const sharedExams = examGridEntries(exams).map(({ exam, range }) => partnerExamSlot(exam, range, week, weekday));
  return sharedScheduleText(sharedConflicts({ ...range, examTime: exam.time }, [...courses, ...sharedExams]));
}

function sharedClock(item) {
  const start = item.startTime || PERIOD_TIMES[item.startPeriod - 1]?.start;
  const end = item.endTime || PERIOD_TIMES[item.endPeriod - 1]?.end;
  return start && end ? start + " - " + end : "";
}

function sharedScheduleText(items) {
  return items.map((item) => {
    const place = item.room ? " · " + item.room : "";
    const time = " · " + (item.examTime || sharedClock(item));
    return item.name + "（第" + item.startPeriod + "–" + item.endPeriod + "节" + time + place + "）";
  }).join("；");
}

function sharedDayMarkup(items, weekCourses, partners, date) {
  const rows = items.map(item => ({
    ...item, startTime: item.course?.startTime, endTime: item.course?.endTime,
    examTime: item.course?.examTime || item.entry?.exam.time,
  }));
  return sharedSegments(rows).map(({ start, end, group }) => {
    const pair = state.partnerLayout === "double" && group.length === 2 &&
      group.some(item => item.kind === "partner") && group.some(item => item.kind !== "partner") &&
      end - start >= 1;
    const cycle = !pair && group.length > 1;
    const cards = group.map(({ kind, entry, course }) => {
      if (kind === "partner") return partnerBlockMarkup(course, { partnerIndex: partners.indexOf(course) });
      if (kind === "exam") return examBlockMarkup(entry.exam, entry.range, entry.index);
      return courseBlockMarkup(course, weekCourses.indexOf(course), { past: isCoursePast(course, date) });
    });
    const classes = ["shared-slot", end - start < 0.8 ? "micro" : "", pair ? "paired" : cycle ? "cycling" : "",
      (end - start) / (pair ? 2 : 1) < 1.5 ? "brief" : ""].join(" ");
    const offset = 100 / PERIOD_TIMES.length;
    return `<div class="${classes}" data-top="${start * offset}" data-height="${(end - start) * offset}">
      ${cards.map((html,i) => cycle && i ? html.replace("<article ", "<article hidden ") : html).join("")}
      ${cycle ? '<button class="shared-flip" type="button" aria-label="切换重叠课程">↻</button>' : ""}
    </div>`;
  }).join("");
}

function renderTimetableGrid(weekCourses, days, examsByDate = new Map(), { collapseWeekend = false, historyGrid = null } = {}) {
  const grid = historyGrid || elements.timetableGrid;
  const visibleDays = collapseWeekend ? days.slice(0, 5) : days;
  grid.classList.toggle("is-weekdays-only", collapseWeekend);
  const partnerMode = !historyGrid && hasPartnerSchedule() ? state.partnerMode : "me";
  const rawPartnerWeekCourses =
    partnerMode === "me"
      ? []
      : (state.partnerSchedule?.courses || []).filter(
          (item) => Number(item.week) === Number(state.selectedWeek),
        );
  // Deduplicate identical partner occurrences (e.g. privacy mode overlapping slots)
  const partnerSeen = new Set();
  const partnerWeekCourses = [];
  for (const item of rawPartnerWeekCourses) {
    const key = `${item.weekday}-${item.startPeriod}-${item.endPeriod}-${item.startTime}-${item.endTime}-${item.name || ""}-${item.room || ""}`;
    if (partnerSeen.has(key)) continue;
    partnerSeen.add(key);
    partnerWeekCourses.push(item);
  }
  if (partnerMode !== "me") {
    for (const [dayIndex, day] of days.entries()) {
      const sharedExams = (examsByDate.get(day.dateKey) || []).filter((exam) => exam.source === "partner");
      for (const { exam, range } of examGridEntries(sharedExams)) {
        partnerWeekCourses.push(partnerExamSlot(exam, range, state.selectedWeek, dayIndex + 1));
      }
    }
  }
  if (!historyGrid) state.currentWeekPartnerCourses = partnerWeekCourses;
  const myRenderedCourses = partnerMode === "ta" ? [] : weekCourses || [];

  const groupLaneItems = (laneItems) => {
    const sorted = [...laneItems].sort(
      (left, right) =>
        left.startPeriod - right.startPeriod ||
        (left.kind === right.kind ? 0 : left.kind === "exam" ? -1 : 1) ||
        left.endPeriod - right.endPeriod,
    );
    const byStart = new Map();
    let current = null;
    for (const item of sorted) {
      if (!current || item.startPeriod > current.maxEnd) {
        current = {
          minStart: item.startPeriod,
          maxEnd: item.endPeriod,
          exams: [],
          courses: [],
        };
        byStart.set(item.startPeriod, current);
      } else {
        current.maxEnd = Math.max(current.maxEnd, item.endPeriod);
      }
      if (item.kind === "exam") current.exams.push(item.entry);
      else if (item.kind === "partner") current.partners.push(item.course);
      else current.courses.push(item.course);
    }
    return byStart;
  };

  let rows = `<div class="time-rail">`;
  for (const { period, start, end } of PERIOD_TIMES) {
    rows += `<div class="time-cell"><strong>${period}</strong><span>${start}</span><span>${end}</span></div>`;
  }
  rows += `</div>`;
  let dayColumns = `<div class="day-columns">`;
  for (const [index, dayInfo] of visibleDays.entries()) {
    const weekday = index + 1;
    const dayCourses = myRenderedCourses.filter(
      (course) => course.weekday === weekday,
    );
    const dayPartnerCourses = partnerWeekCourses.filter(
      (course) => Number(course.weekday) === weekday,
    );
    const ownExams = (examsByDate.get(dayInfo.dateKey) || []).filter((exam) => exam.source !== "partner");
    const dayExamEntries = partnerMode === "ta" ? [] : examGridEntries(ownExams);
    const myLaneItems = [
      ...dayExamEntries.map((entry) => ({
        kind: "exam",
        startPeriod: entry.range.startPeriod,
        endPeriod: entry.range.endPeriod,
        entry,
      })),
      ...dayCourses.map((course) => ({
        kind: "course",
        startPeriod: Number(course.startPeriod),
        endPeriod: Number(course.endPeriod),
        course,
      })),
    ];
    const partnerLaneItems = dayPartnerCourses.map((course) => ({
      kind: "partner",
      startPeriod: Number(course.startPeriod),
      endPeriod: Number(course.endPeriod),
      course,
    }));
    const myGroupsByStart = groupLaneItems(myLaneItems);
    const sharedDay = dayPartnerCourses.length > 0;

    dayColumns += `<div class="day-column${dayInfo.isToday ? " is-today" : ""}" data-date-key="${dayInfo.dateKey}">`;
    for (const { period } of PERIOD_TIMES) {
      const coveringCourses = dayCourses.filter(
        (item) => item.startPeriod <= period && item.endPeriod >= period,
      );
      const myGroup = myGroupsByStart.get(period) || null;
      const hasCourse = coveringCourses.length > 0;
      const startsHere = dayCourses.some((item) => item.startPeriod === period);
      const hasExamHere = dayExamEntries.some(({ range }) => range.startPeriod === period);
      const covered = hasCourse && !startsHere;
      dayColumns += `<div class="grid-cell${hasCourse ? " has-course" : ""}${startsHere ? " course-start" : ""}${covered ? " covered" : ""}${hasExamHere ? " has-exam" : ""}" data-day="${dayInfo.day}" data-period="${period}">`;

      if (sharedDay) {
        dayColumns += "</div>";
        continue;
      }
      if (myGroup) {
        const startingExams = myGroup.exams;
        const startingCourses = myGroup.courses;
        const stackSize = startingExams.length + startingCourses.length;
        if (stackSize >= 2) {
          const firstIsExam = startingExams.length > 0;
          const firstKind = firstIsExam ? "exam" : "course";
          const firstLabel = firstIsExam
            ? `考试：${startingExams[0].exam.course}`
            : `课程：${startingCourses[0].name}`;
          const stackName = [
            ...startingExams.map(({ exam }) => `考试 ${exam.course}`),
            ...startingCourses.map((item) => `课程 ${item.name}`),
          ].join("、");
          dayColumns += `<div class="block-stack" data-stack-key="${dayInfo.dateKey}-${period}-me" data-stack-start-period="${period}" data-stack-size="${stackSize}" data-front-index="0" data-front-kind="${firstKind}" role="group" aria-label="${escapeHtml(`重叠安排，当前显示${firstLabel}`)}" title="${escapeHtml(stackName)}">`;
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
        } else if (startingCourses.length === 1) {
          const courseItem = startingCourses[0];
          const courseIndex = (weekCourses || []).indexOf(courseItem);
          dayColumns += courseBlockMarkup(courseItem, courseIndex, {
            past: isCoursePast(courseItem, dayInfo.date),
          });
        } else if (startingExams.length === 1) {
          const entry = startingExams[0];
          dayColumns += examBlockMarkup(entry.exam, entry.range, entry.index, {
          });
        }
      }

      dayColumns += `</div>`;
    }
    if (sharedDay) {
      dayColumns += sharedDayMarkup([...myLaneItems, ...partnerLaneItems], myRenderedCourses, partnerWeekCourses, dayInfo.date);
    }
    dayColumns += `</div>`;
  }
  dayColumns += `</div>`;
  const tasksByDate = new Map();
  for (const task of historyGrid ? [] : state.tasks || []) {
    if (task.done || !task.dueDate) continue;
    if (!tasksByDate.has(task.dueDate)) tasksByDate.set(task.dueDate, []);
    tasksByDate.get(task.dueDate).push(task);
  }
  grid.innerHTML = `
    <div class="timetable-head">
      <div class="time-label">节次</div>
      <div class="day-heads">${renderDayHeads(visibleDays, examsByDate, tasksByDate)}</div>
    </div>
    <div class="timetable-body">${rows}${dayColumns}</div>
  `;
  for (const slot of grid.querySelectorAll(".shared-slot")) {
    slot.style.top = slot.dataset.top + "%";
    slot.style.height = slot.dataset.height + "%";
  }
  for (const block of grid.querySelectorAll("[data-course-order]")) {
    block.style.setProperty("--course-order", block.dataset.courseOrder);
  }
  for (const stack of grid.querySelectorAll(".block-stack")) {
    setTimetableStackFront(stack, 0);
  }
}

function renderEmptyGrid(days = weekDayMetadata(state.selectedWeek || 1), examsByDate = new Map(), options = {}) {
  renderTimetableGrid([], days, examsByDate, options);
}

function showCourseDialog(course,readOnly=false) {
  if (!course) return;
  const weekdayLabels = ["", "周一", "周二", "周三", "周四", "周五", "周六", "周日"];
  const monday = readOnly?null:mondayForWeek(course.week);
  const courseDate = monday
    ? new Date(
        monday.getFullYear(),
        monday.getMonth(),
        monday.getDate() + course.weekday - 1,
      )
    : null;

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
    sharedClock(course),
  ]
    .filter(Boolean)
    .join(" · ");
  elements.courseTeacher.closest("div")?.classList.remove("hidden");
  elements.courseClasses.closest("div")?.classList.remove("hidden");
  elements.courseDialog?.querySelector(".course-note-box")?.classList.remove("hidden");
  const contentDt = elements.courseContentRow?.querySelector("dt");
  if (contentDt) contentDt.textContent = "课程内容";
  elements.courseTeacher.textContent = course.teacher || "未填写";
  elements.courseClasses.textContent = course.classes || "未填写";
  elements.courseContent.textContent = course.content || "";
  elements.courseContentRow.classList.toggle("hidden", !course.content);
  state.activeCourseOccurrence = readOnly?null:course;
  elements.courseDialog.querySelector(".course-note-box")?.classList.toggle("hidden",readOnly);
  if (elements.courseNoteInput) {
    const courseName = String(course.name || "").trim();
    elements.courseNoteInput.value = (courseName && state.courseNotes?.[courseName]) || "";
    if (elements.courseNoteStatus) {
      elements.courseNoteStatus.textContent = elements.courseNoteInput.value ? "已保存" : "";
    }
  }
  const todayKey = localDateKey(new Date());
  const occurrenceDate =
    course.dateKey ||
    (courseDate ? localDateKey(courseDate) : "");
  const canDelete = !readOnly && Boolean(occurrenceDate && occurrenceDate >= todayKey);
  elements.deleteCourseOccurrence.classList.toggle("hidden", !canDelete);
  elements.deleteCourseOccurrence.textContent =
    course.source === "custom" ? "删除本次自定义课程" : "删除本次学校课程";
  const conflicts = readOnly?[]:partnerItemsForRange(course.weekday, course);
  const sharedRow = elements.courseDialog.querySelector("#partner-conflicts");
  sharedRow.classList.toggle("hidden", !conflicts.length);
  sharedRow.querySelector("dt").textContent = (state.partnerSchedule?.label || "TA") + " 的安排";
  sharedRow.querySelector("dd").textContent = sharedScheduleText(conflicts);
  openDialog(elements.courseDialog);
}

function showPartnerCourseDialog(course) {
  if (!course) return;
  const weekdayLabels = ["", "周一", "周二", "周三", "周四", "周五", "周六", "周日"];
  elements.courseDialog.querySelector("#partner-conflicts").classList.add("hidden");
  const partnerName = state.partnerSchedule?.label || "TA";
  elements.courseDay.textContent = [
    `第 ${course.week || state.selectedWeek} 周`,
    weekdayLabels[Number(course.weekday)] || "",
    `${partnerName} 的${course.isExam ? "考试" : "课程"}`,
  ]
    .filter(Boolean)
    .join(" · ");
  elements.courseTitle.textContent = course.name || `${partnerName} 有课`;
  elements.courseRoom.textContent = course.room || (state.partnerSchedule?.privacy ? "对方已开启隐私保护" : "地点待定");
  elements.courseTime.textContent = [
    `第 ${course.startPeriod}-${course.endPeriod} 节`,
    course.examTime,
    !course.examTime ? sharedClock(course) : "",
  ]
    .filter(Boolean)
    .join(" · ");
  elements.courseTeacher.closest("div")?.classList.add("hidden");
  elements.courseClasses.closest("div")?.classList.add("hidden");
  elements.courseDialog?.querySelector(".course-note-box")?.classList.add("hidden");
  elements.deleteCourseOccurrence?.classList.add("hidden");

  const overlappingMine = (state.partnerMode === "compare" ? state.currentWeekCourses || [] : []).filter(
    (c) =>
      Number(c.weekday) === Number(course.weekday) &&
      sharedConflicts(course, [c]).length,
  );
  const day = weekDayMetadata(state.selectedWeek)[Number(course.weekday) - 1];
  const dayExams = day && state.partnerMode === "compare" ? examsForDays(state.exams, [day]) : [];
  for (const { exam, range } of examGridEntries(dayExams)) {
    if (sharedConflicts(course, [{ ...range, examTime: exam.time }]).length) {
      overlappingMine.push({ ...range, name: `考试 · ${exam.course}`, room: exam.location, examTime: exam.time });
    }
  }
  const contentDt = elements.courseContentRow?.querySelector("dt");
  if (overlappingMine.length) {
    if (contentDt) contentDt.textContent = "同时段我的安排";
    elements.courseContent.textContent = sharedScheduleText(overlappingMine);
    elements.courseContentRow?.classList.remove("hidden");
  } else {
    elements.courseContentRow?.classList.add("hidden");
  }
  state.activeCourseOccurrence = null;
  openDialog(elements.courseDialog);
}

function render() {
  appActions.leaveNotificationFocus=null;
  for (const node of document.querySelectorAll("[data-semester-label]")) {
    node.textContent = formatSemesterHeading(state.semester || SEMESTER);
  }
  const ownCourses = state.partnerMode === "ta" ? [] : state.courses;
  const sharedCourses = state.partnerMode === "me" ? [] : state.partnerSchedule?.courses || [];
  const visibleExams = visibleScheduleExams();
  const courseWeeks = ownCourses.map((course) => course.week).filter(Boolean);
  const partnerWeeks = sharedCourses.map((course) => Number(course.week)).filter(Boolean);
  const availableWeeks = [
    ...new Set([...courseWeeks, ...partnerWeeks, ...examWeekNumbers(visibleExams)]),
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

  const weekCourses = coursesForWeek(ownCourses, state.selectedWeek);
  const days = weekDayMetadata(state.selectedWeek);
  const weekExams = examsForDays(visibleExams, days);
  const examsByDate = new Map();
  for (const exam of weekExams) {
    if (!examsByDate.has(exam.date)) examsByDate.set(exam.date, []);
    examsByDate.get(exam.date).push(exam);
  }
  const partnerCount = sharedCourses.filter((course) => Number(course.week) === state.selectedWeek).length;
  const courseCount = ownCourses.length + sharedCourses.length;
  state.currentWeekCourses = weekCourses;
  const monday = mondayForDisplayWeek(state.selectedWeek);
  elements.weekHeading.textContent = `第 ${state.selectedWeek} 周`;
  elements.weekRange.textContent = `${formatDate(monday)} - ${formatDate(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6))}`;
  elements.recordCount.textContent = hasData
    ? [
        courseCount ? `${courseCount} 条课程` : "",
        visibleExams.length ? `${visibleExams.length} 场考试` : "",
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
  renderTodayBanner(hasData && state.partnerMode !== "ta");
  renderPartnerControls(weekCourses, days);

  if (!hasData) {
    elements.scheduleState.textContent =
      "课表尚未同步。你可以前往“我的”登录学校教务，或进入“自定义课表”先添加本地课程。";
    elements.scheduleState.classList.remove("hidden");
    renderEmptyGrid(days, examsByDate, { collapseWeekend: false });
  } else {
    const realCurrentWeek =
      academicWeekForDate(new Date(), state.anchor) ?? state.anchor?.week;
    const weekPrefix =
      state.selectedWeek === realCurrentWeek
        ? "当前周"
        : `第 ${state.selectedWeek} 周`;
    elements.scheduleState.textContent = [
      weekPrefix,
      weekCourses.length ? `${weekCourses.length} 门课程` : "",
      partnerCount ? `${state.partnerSchedule.label} ${partnerCount} 门课程` : "",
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


function detachPreviousPartner() {
  if (state.partnerSchedule?.semester === state.semester) return;
  state.partnerSchedule = loadPartnerScheduleFromStorage();
  state.partnerMode = state.partnerSchedule ? "compare" : "me";
  if (state.partnerSchedule) applyPartnerColorTheme(state.partnerSchedule.color);
  state.examPartnerFilter = "all";
}

function clearStaleSemesterExams() {
  loadExamState();
  state.officialExams = [];
  state.exams = mergeExamLists([], state.customExams);
  state.examFetchedAt = null;
  state.examHasSynced = false;
  state.examError = "";
  state.expandedExamIds.clear();
}

function consumeApiPayload(payload, { confirmed = false, preserveView = false } = {}) {
  const [records, calendarRows, anchorMetadata] = payload;
  const courses = normalizeCourses(records || []);
  const semesterChanged = Boolean(state.semester && state.semester !== SEMESTER);
  if (!courses.length) {
    if (semesterChanged) {
      toast("新学期暂无排课，已保留原课表");
      return [];
    }
    throw new Error("接口没有返回任何课程。");
  }

  if (!semesterChanged && !confirmed && state.schoolCourses.length >= 4 && courses.length * 2 < state.schoolCourses.length) {
    const before = state.schoolCourses, epoch = state.dataEpoch;
    return requestConfirmation({title:"排课数量明显减少",message:"原有 "+before.length+" 条，教务仅返回 "+courses.length+" 条。确认覆盖？",confirmLabel:"覆盖"}).then(ok=>{
      if (!ok || before !== state.schoolCourses || epoch !== state.dataEpoch) throw new Error("已保留原课表");
      return consumeApiPayload(payload,{confirmed:true,preserveView});
    });
  }
  if(semesterChanged && !confirmed && (state.schoolCourses.length || state.customCourseRules?.length)){
    const previous=state.schoolCourses, epoch=state.dataEpoch, target=SEMESTER, rules=state.customCourseRules;
    const valid=()=>epoch===state.dataEpoch && target===SEMESTER && previous===state.schoolCourses && rules===state.customCourseRules;
    finishLoading();
    return requestConfirmation({title:"切换到"+formatSemesterHeading(target)+"？",message:"教务已返回 "+courses.length+" 条排课。原课表和自定义课留在历史学期，提醒和桌面组件跟随新课表。",detailTitle:"切换前保存本地备份",detailMeta:"保留提醒偏好",confirmLabel:"切换学期",cancelLabel:"暂不切换"}).then(async ok=>{
      if(!ok)return [];
      if(!valid())throw Error("课表已变化，请重新同步");
      await appActions.beforeSemesterChange();
      if(!valid())throw Error("课表已变化，请重新同步");
      return consumeApiPayload(payload,{confirmed:true,preserveView});
    });
  }
  const archive=archiveSchedule(courses,semesterChanged);
  const anchoredWeek =
    Number(anchorMetadata?.week ?? anchorMetadata?.zc ?? anchorMetadata) || null;
  const calendarWeek =
    Number((calendarRows || []).find((row) => Number(row?.zc))?.zc) || null;
  const monday = getWeekAnchor(calendarRows || []);
  const inferredWeek =
    anchoredWeek ||
    calendarWeek ||
    (monday
      ? detectCurrentWeek(courses, monday, {
          week: 1,
          monday: SEMESTER_START_MONDAY,
        })
      : null);
  const beforeSwitch=semesterChanged?{...state,expandedExamIds:new Set(state.expandedExamIds)}:null;
  let hiddenReconcile,courseDiff;
  try {
  if (semesterChanged) {
    state.customCourseRules = [];
    state.hiddenSchoolCourses = [];
    clearStaleSemesterExams();
  }
  courseDiff =
    !semesterChanged && state.schoolCourses.length > 0
      ? diffSchoolCourses(state.schoolCourses, courses)
      : { changes: [], hasChanges: false };
  state.semester = SEMESTER;
  if (semesterChanged) detachPreviousPartner();
  state.schoolCourses = courses;
  state.anchor = manualAnchor() || (monday && inferredWeek ? { week: inferredWeek, monday } : null);
  ensureCourseAnchor();
  refreshCourseOccurrences();
  hiddenReconcile = reconcileHiddenSchoolCourses();
  state.selectedWeek = null;
  state.fetchedAt = Date.now();
  state.authenticated = true;
  state.hasSynced = true;
  state.error = "";
  if(semesterChanged){
    commitStorageBatch([...(archive?[archive]:[]),
      [STORAGE_KEY,JSON.stringify(persistedState())],
      [EXAM_STORAGE_KEY,JSON.stringify(persistedExamState())]]);
  }else saveState();
  }catch(error){
    if(beforeSwitch)Object.assign(state,beforeSwitch);
    throw error;
  }
  if(semesterChanged){
    scheduleLegacyRecovery();
    appActions.invalidateRoomQuery?.();
    appActions.leaveHistory?.();
    renderExams();
    updateScheduleSubTabBadges();
    syncFocusSchedule();
  }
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
  return courseDiff.changes;
}

function consumeApiText(text, options) {
  return consumeApiPayload(parseApiResponse(text), options);
}

function consumeBridgeResponse(text, options) {
  const envelope = JSON.parse(text);
  const merged = mergeSemesterWithWeek(envelope.full, envelope.calendar);
  const week = Number(envelope.week) || merged.week || fallbackCourseAnchor().week;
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

async function fetchExamsFromWebView(scheduleReady, silent=false) {
  const epoch = state.dataEpoch;
  if (scheduleReady) await scheduleReady;
  if (epoch !== state.dataEpoch) return;
  if (state.semester && state.semester !== SEMESTER)
    throw new Error("新学期课表尚未同步，已保留原学期考试");
  const pause=typeof window!=="undefined" && window.GDUTSchedule?.schoolSyncWarning?.();
  if(pause)throw new Error(pause);
  const bridgeResult = requestExamsViaBridge();
  if (!bridgeResult) {
    throw new Error("当前环境没有学校登录会话，请使用 Android 安装包。");
  }
  const text = await bridgeResult;
  if (epoch !== state.dataEpoch) return;
  if (state.semester && state.semester !== SEMESTER) {
    throw new Error("新学期课表尚未同步，已保留原学期考试");
  }
  if (state.officialExams.length && !parseExamResponse(text).length) {
    const previous=state.officialExams;
    const keep="教务未返回考试，已保留原安排";
    if (silent) throw new Error(keep);
    const clear=await requestConfirmation({
      title:"清空本学期教务考试？",
      message:"教务本次未返回考试。清空后将移除原有的 "+previous.length+" 场教务考试及相应提醒，自定义考试不受影响。",
      confirmLabel:"清空教务考试",cancelLabel:"保留原安排"
    });
    if (epoch!==state.dataEpoch) return;
    if (!clear || previous!==state.officialExams || (state.semester && state.semester!==SEMESTER))
      throw new Error(keep);
  }
  consumeExamText(text);
}

async function syncExams({ silent = false, scheduleReady } = {}) {
  if (state.examSyncing) return;
  loadExamState();
  const previousKeys=new Set(state.officialExams.map(examDiffKey));
  const requestEpoch=state.dataEpoch;
  state.examSyncing = true;
  state.examError = "";
  renderExams();
  try {
    await fetchExamsFromWebView(scheduleReady,silent);
    if(requestEpoch!==state.dataEpoch)return;
    if(!silent){
      const changed=state.officialExams.filter(e=>!previousKeys.has(examDiffKey(e)));
      if(previousKeys.size&&changed.length)openSyncUpdateDialog({exams:changed});
      else toast("考试安排已更新");
    }
  } catch (error) {
    if(requestEpoch!==state.dataEpoch)return;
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
  state.grades = reconcileGrades(result, state.grades);
  state.gradeFetchedAt = Date.now();
  state.gradePartial = !result.mainComplete || !result.detailsAvailable || !result.minorComplete ||
    state.grades.some(g=>g.scoreFromCache||g.unverifiedAttempt);
  if (!state.gradePartial)
    state.gradeCompleteAt = state.gradeFetchedAt;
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
  const owner = localStorage.getItem(profileKey);
  const bridgeResult = requestGradesViaBridge();
  if (!bridgeResult) {
    throw new Error("当前环境没有学校登录会话，请使用 Android 安装包。");
  }
  const text = await bridgeResult;
  if (epoch !== state.dataEpoch || owner !== localStorage.getItem(profileKey)) return;
  consumeGradeText(text);
}

let pendingGradeSync;
function syncGrades({ silent = false, after = null } = {}) {
  if (pendingGradeSync && pendingGradeSync.epoch === state.dataEpoch) return pendingGradeSync.promise;
  if (!silent && state.loginPending) return Promise.resolve();
  const job = {epoch:state.dataEpoch};
  pendingGradeSync = job;
  const start=()=>{
    if(job.epoch!==state.dataEpoch)return;
    const pause=window.GDUTSchedule?.schoolSyncWarning?.();
    if(pause){state.gradeError=pause;if(!silent)toast(pause);return;}
    return runGradeSync(silent);
  };
  job.promise = (after ? Promise.resolve(after).then(start,start) : Promise.resolve(start())).finally(() => {
    if (pendingGradeSync === job) pendingGradeSync = null;
  });
  return job.promise;
}

async function runGradeSync(silent) {
  const epoch=state.dataEpoch;
  state.gradeSyncing = true;
  state.gradeError = "";
  renderGrades();
  try {
    await fetchGradesFromWebView();
    if(epoch!==state.dataEpoch)return;
    if (!silent) toast(state.gradePartial?"成绩部分同步，保留历史记录":"成绩已更新");
  } catch (error) {
    if(epoch!==state.dataEpoch)return;
    state.gradeError = error.message || String(error);
    if (/登录|认证|会话/.test(state.gradeError)) {
      state.gradeAuthenticated = false;
    }
    if (!silent) toast(state.gradeError);
  } finally {
    if (pendingGradeSync?.epoch === epoch) {
      state.gradeSyncing = false;
      appActions.refreshAcademicResults?.("plan");
      queueMicrotask(()=>appActions.resumeAcademicWait?.());
      renderGrades();
    }
  }
}

async function fetchFromWebView(options = {}) {
  const epoch = state.dataEpoch;
  const bridgeResult = requestTimetableViaBridge();
  if (bridgeResult) {
    const text = await bridgeResult;
    if (epoch !== state.dataEpoch) return [];
    return consumeBridgeResponse(text, options) || [];
  }

  if (location.protocol === "https:" && !location.pathname.endsWith("/public/index.html")) {
    const response = await fetch(
      `${BASE_URL}/xsgrkbcx!getKbRq.action?xnxqdm=${SEMESTER}`,
      { credentials: "include", cache: "no-store" },
    );
    if (!response.ok) throw new Error(`教务系统返回 HTTP ${response.status}`);
    const text = await response.text();
    if (epoch !== state.dataEpoch) return [];
    return consumeApiText(text, options) || [];
  }

  throw new Error("当前预览环境没有登录会话。请先使用 Android 安装包连接学校。");
}

const profileKey="gdut-school-owner-v1", profilePrefix="gdut-school-cache-v1-";
// Only the pre-account archive is eligible. Never inspect another named profile.
async function restoreLegacySchedules(){
  const key=profilePrefix+"unverified";
  const raw=localStorage.getItem(key);
  if(!raw)return;
  const owner=localStorage.getItem(profileKey);
  if(!owner)return;
  const archive=JSON.parse(raw);
  if(archive.claimedBy&&archive.claimedBy!==owner)return;
  const read=k=>{try{return JSON.parse(archive[k]||"null")}catch{return null}};
  for(const k of [GRADE_STORAGE_KEY,"gdut-academic-v1-cet","gdut-academic-v1-plan"]){
    const knownOwner=read(k)?.owner;
    if(knownOwner && String(knownOwner)!==owner)return;
  }
  const term=state.semester||SEMESTER;
  const partnerBefore=localStorage.getItem(PARTNER_STORAGE_KEY);
  const legacyTerm=read(STORAGE_KEY)?.semester;
  const archivedFriends=partnerTerms(archive[PARTNER_STORAGE_KEY],legacyTerm);
  const friend=archivedFriends?.[term];
  const currentFriends=partnerTerms(partnerBefore,term);
  const valid=list=>Array.isArray(list)&&list.length&&list.every(row=>row&&typeof row==="object"&&!Array.isArray(row));
  const restoreFriend=currentFriends&&!currentFriends[term]&&
    (valid(friend?.courses)||valid(friend?.exams))&&(friend.semester||read(STORAGE_KEY)?.semester)===term;
  loadExamState();
  const old=read(EXAM_STORAGE_KEY);
  const exams=old&&read(STORAGE_KEY)?.semester===term?old:null;
  // Keep current exam details on conflicts. Never replace an entire list
  // just because the other category happens to be empty.
  function collectMissing(live,rawRows,normalize){
    const added=[], pending=[];
    for(const raw of Array.isArray(rawRows)?rawRows:[]){
      const [item]=normalize([raw],new Date());
      if(!item){pending.push(raw);continue;}
      const match=[...live,...added].find(x=>
        (item.id && !item.id.startsWith("exam-") && item.id===x.id) ||
        (x.course===item.course && x.date===item.date && (x.time||"")===(item.time||"")));
      if(!match){
        if([...live,...added].some(x=>x.id===item.id))item.id="legacy-"+(live.length+added.length)+"-"+item.id;
        added.push(item);
      }
      else if(["course","date","time","location"].some(k=>(match[k]||"")!==(item[k]||"")))pending.push(raw);
    }
    return {added,pending};
  }
  const officialKey=exams?.officialExams!=null?"officialExams":"exams";
  const {added:official,pending:pendingOfficial}=collectMissing(state.officialExams,exams?.[officialKey],normalizeExams);
  const {added:custom,pending:pendingCustom}=collectMissing(state.customExams,exams?.customExams,normalizeCustomExams);
  const restoreExams=official.length||custom.length;
  if(!restoreFriend&&!restoreExams)return;
  const what=[restoreFriend&&"好友课表及好友考试",restoreExams&&"考试安排"].filter(Boolean).join("、");
  const epoch=state.dataEpoch,examBefore=localStorage.getItem(EXAM_STORAGE_KEY);
  if(!await requestConfirmation({kicker:"升级恢复",title:"恢复升级前的安排？",
    message:"旧版没有记录账号。仅当这些数据属于当前账号时才恢复，已有安排会保留。",
    detailTitle:what,detailMeta:formatSemesterHeading(term),confirmLabel:"确认恢复",cancelLabel:"暂不恢复"}))return;
  if(epoch!==state.dataEpoch||term!==(state.semester||SEMESTER)||state.loginPending||state.examSyncing||
    localStorage.getItem(profileKey)!==owner||raw!==localStorage.getItem(key)||
    (restoreFriend&&localStorage.getItem(PARTNER_STORAGE_KEY)!==partnerBefore)||
    (restoreExams&&examBefore!==localStorage.getItem(EXAM_STORAGE_KEY)))return;
  const entries=[];
  if(restoreFriend){
    entries.push([PARTNER_STORAGE_KEY,partnerUpdate(partnerBefore,term,friend)]);
    const remaining=partnerUpdate(archive[PARTNER_STORAGE_KEY],term,null,legacyTerm);
    if(remaining)archive[PARTNER_STORAGE_KEY]=remaining;
    else delete archive[PARTNER_STORAGE_KEY];
  }
  if(restoreExams){
    const saved=persistedExamState();
    if(official.length){
      saved.officialExams=[...state.officialExams,...official];
      saved.fetchedAt=state.examFetchedAt||old.fetchedAt||null;
    }
    if(custom.length)saved.customExams=[...state.customExams,...custom];
    entries.push([EXAM_STORAGE_KEY,JSON.stringify(saved)]);
    const left={...exams};
    if(Array.isArray(left[officialKey]))left[officialKey]=pendingOfficial;
    if(Array.isArray(left.customExams))left.customExams=pendingCustom;
    if([left.officialExams,left.exams,left.customExams].some(v=>v!=null&&(!Array.isArray(v)||v.length)))
      archive[EXAM_STORAGE_KEY]=JSON.stringify(left);
    else delete archive[EXAM_STORAGE_KEY];
  }
  archive.claimedBy=owner;
  commitStorageBatch([...entries,[key,JSON.stringify(archive)]]);
  if(restoreFriend){
    state.partnerSchedule=loadPartnerScheduleFromStorage();
    state.partnerMode="compare";
    state.examPartnerFilter="all";
    applyPartnerColorTheme(state.partnerSchedule.color);
  }
  if(restoreExams){state.examStateLoaded=false;loadExamState();syncFocusSchedule();}
  render();renderExams();toast("已恢复升级前的"+what);
}
let recoveryTimer;
function scheduleLegacyRecovery(){
  clearTimeout(recoveryTimer);
  const epoch=state.dataEpoch;
  async function check(){
    if(epoch!==state.dataEpoch||!localStorage.getItem(profilePrefix+"unverified"))return;
    if(state.loginPending||state.syncing||state.examSyncing||document.hidden||document.querySelector(".dialog-backdrop:not(.hidden)")){
      recoveryTimer=setTimeout(check,1000);return;
    }
    try{await restoreLegacySchedules()}catch{toast("旧数据恢复失败，请检查存储空间后重新打开应用");}
  }
  recoveryTimer=setTimeout(check,1200);
}
function isolateSchoolLogin(owner){
  const previous=localStorage.getItem(profileKey)||"";
  if(owner&&owner===previous)return;
  if(!owner&&previous)throw Error("暂时无法核实学号，已保留原账号数据，请重新登录");
  const keys=[STORAGE_KEY,EXAM_STORAGE_KEY,GRADE_STORAGE_KEY,"academic-history-v1","academic-week-v1",PARTNER_STORAGE_KEY,
    "gdut-academic-v1-cet","gdut-academic-v1-plan",CREDIT_AUDIT_STORAGE_KEY];
  if(previous||localStorage.getItem("gdut-copies-scope"))keys.push(TASKS_STORAGE_KEY,COURSE_NOTES_STORAGE_KEY);
  const old=Object.fromEntries(keys.map(k=>[k,localStorage.getItem(k)]));
  const profile=owner?JSON.parse(localStorage.getItem(profilePrefix+owner)||"{}"):{};
  const updates=keys.map(k=>[k,profile[k]??null]);
  if(Object.values(old).some(Boolean)){
    updates.push([profilePrefix+(previous||localStorage.getItem("gdut-copies-scope")||"unverified"),JSON.stringify(old)]);
  }
  if(owner)updates.unshift([profilePrefix+owner,null]);
  updates.push([profileKey,owner||null]);
  const anonymous=localStorage.getItem("gdut-copies-scope");
  updates.push(["gdut-copies-scope",owner?null:"login-"+Date.now()]);
  commitStorageBatch(updates);
  const localRules=state.customCourseRules,localExams=state.customExams;
  Object.assign(state,{schoolCourses:[],customCourseRules:[],hiddenSchoolCourses:[],courses:[],semester:SEMESTER,
    anchor:null,selectedWeek:null,fetchedAt:null,authenticated:false,hasSynced:false,
    officialExams:[],customExams:[],exams:[],examStateLoaded:false,examAuthenticated:false,examHasSynced:false,examFetchedAt:null,
    grades:[],gradeStateLoaded:false,gradeHasSynced:false,gradeCompleteAt:null,gradePartial:false,gradeFetchedAt:null,gradeAuthenticated:false,
    partnerSchedule:null,partnerMode:"me",examPartnerFilter:"all"});
  state.expandedExamIds.clear();
  state.currentWeekCourses=[];
  state.pendingRestoreHidden=[];
  loadState();loadExamState();loadGradeState();
  if(!previous&&!anonymous){
    if(!profile[STORAGE_KEY])state.customCourseRules=localRules;
    if(!profile[EXAM_STORAGE_KEY])state.customExams=localExams;
  }
  if(keys.includes(TASKS_STORAGE_KEY)){
    state.tasks=loadTasksFromStorage();
    state.tasksLoaded=true;
    state.courseNotes=loadCourseNotesFromStorage();
    renderTasks();
  }
  appActions.invalidateRoomQuery?.();
  state.partnerSchedule=loadPartnerScheduleFromStorage();
  if(state.partnerSchedule){
    state.partnerMode="compare";
    applyPartnerColorTheme(state.partnerSchedule.color);
  }
  state.gradeError=state.examError=state.error="";
  state.creditAudit=null;
  state.exams=mergeExamLists(state.officialExams,state.customExams);
  refreshCourseOccurrences();
  confirmedCalendarPayload=lastAutoCalendarPayloadJson="";
  calendarToken++;
  render();renderGrades();renderExams();syncFocusSchedule({skipCalendarAutoSync:true});
}

// Resolve identity without merging any unverified rows into the current profile.
async function resolveLoginOwner(owner,epoch,seed={}){
  if(owner||!window.GDUTSchedule?.openAcademic)return owner;
  for(const kind of ["plan","cet"]){
    if(epoch!==state.dataEpoch)return "";
    const id=await new Promise(resolve=>{
      const requestId="login-owner-"+epoch+"-"+kind+"-"+Date.now();
      const finish=value=>{
        clearTimeout(timer);
        window.removeEventListener("gdut-academic",receive);
        resolve(value);
      };
      const receive=event=>{
        const reply=event.detail;
        if(reply?.requestId!==requestId)return;
        try{
          const payload=reply.success&&JSON.parse(reply.text);
          const value=payload?.owner;
          if(value&&/^[A-Za-z0-9+/]{43}=$/.test(value))seed[kind]=payload;
          finish(typeof value==="string"&&/^[A-Za-z0-9+/]{43}=$/.test(value)?value:"");
        }catch{finish("")}
      };
      const timer=setTimeout(()=>finish(""),7000);
      window.addEventListener("gdut-academic",receive);
      try{window.GDUTSchedule.openAcademic(kind,requestId)}catch{finish("")}
    });
    if(id)return id;
  }
  return "";
}

// Register all jobs up front so a tap during login joins the same import.
function beginLoginSync(epoch) {
  const schedulePromise=fetchFromWebView();
  const ready=Promise.allSettled([schedulePromise]);
  const examPromise=syncExams({silent:true,scheduleReady:ready});
  const gradePromise=syncGrades({silent:true,after:examPromise});
  const core=Promise.allSettled([ready,examPromise,gradePromise]);
  const academic=academicSync.importAll(false,core);
  const audit=core.then(()=>{
    if(epoch===state.dataEpoch&&!window.GDUTSchedule?.schoolSyncWarning?.())
      return syncCreditAudit({silent:true});
  });
  const done=Promise.allSettled([academic,audit]).then(([academicResult,auditResult])=>{
    if(epoch!==state.dataEpoch)return [];
    const failed=[];
    if(state.examError)failed.push("考试安排");
    if(state.gradeError || state.gradePartial)failed.push("成绩");
    if(academicResult.status==="rejected")failed.push("学业查询");
    else failed.push(...(academicResult.value||[]));
    if(auditResult.status==="rejected" || auditResult.value===false)failed.push("毕业学分");
    return failed;
  });
  return {schedulePromise,examPromise,gradePromise,done};
}

async function login() {
  if (state.loginPending) return;
  const destination = state.view;
  if(state.gradeSyncing||pendingGradeSync?.epoch===state.dataEpoch||state.examSyncing||state.syncing)return toast("请等待教务同步完成");
  let loginEpoch = state.dataEpoch;
  if (window.GDUTSchedule?.openLogin) {
    state.loginPending = true;
    try {
      showLoading("请在学校统一认证页完成登录…");
      const timetableOwner=await new Promise((resolve, reject) => {
        const cleanup = () => {
          window.removeEventListener("gdut-login-success", listener);
          window.removeEventListener("gdut-login-cancel", cancelListener);
          window.removeEventListener("gdut-login-error", errorListener);
        };

        const timeout = setTimeout(() => {
          cleanup();
          reject(new Error("登录等待超时。请检查网络后重试。"));
        }, 5 * 60 * 1000);

        const listener = event => {
          clearTimeout(timeout);
          cleanup();
          resolve(event.detail?.owner||"");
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
      if(loginEpoch!==state.dataEpoch)return;
      if(!timetableOwner)showLoading("正在核对教务账号…");
      const seed={};
      const loginOwner=await resolveLoginOwner(timetableOwner,loginEpoch,seed);
      if(loginEpoch!==state.dataEpoch)return;
      if(!state.syncing&&!state.examSyncing)refreshSemester();
      loginEpoch=++state.dataEpoch;
      loadExamState();loadGradeState();
      appActions.resetAcademicDialog?.();
      const same=loginOwner&&loginOwner===localStorage.getItem(profileKey);
      try{isolateSchoolLogin(loginOwner);}catch(error){
        window.GDUTSchedule?.clearSessionCookies?.();
        finishLoading();toast("切换账号失败："+error.message);return;
      }
      if(!same)resetCreditAudit();
      academicSync.reset(true,loginOwner,!same);
      academicSync.seed(seed);
      scheduleLegacyRecovery();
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

      state.syncing = true;
      const {schedulePromise,examPromise,gradePromise,done}=beginLoginSync(loginEpoch);
      // Leave the timetable usable while the remaining work finishes.
      done.then(failed=>{
        if(loginEpoch!==state.dataEpoch)return;
        const pause=window.GDUTSchedule?.schoolSyncWarning?.();
        if(pause)toast(pause);
        else if(failed.length)toast(failed.join("、")+"未完整同步，请稍后重试");
      });
      let courseChanges = [];
      try {
        courseChanges = (await schedulePromise) || [];
      } catch(error){
        if(loginEpoch===state.dataEpoch)state.error=error.message||String(error);
        throw error;
      } finally {
        state.syncing = false;
      queueMicrotask(()=>appActions.resumeAcademicWait?.());
        finishLoading();
      }
      if (destination === "exams") setView("exams");
      if (destination === "grades") setView("grades");
      if (state.semester === SEMESTER) maybePromptFirstSyncPermissionGuide();
      Promise.allSettled([examPromise, gradePromise]).then(() => {
        if (loginEpoch !== state.dataEpoch) return;
        const addedExams = hadPreviousExamSync
          ? state.officialExams.filter((exam) => !prevExamKeys.has(examDiffKey(exam)))
          : [];
        const addedGrades = hadPreviousGradeSync
          ? state.grades.filter((grade) => !prevGradeKeys.has(gradeDiffKey(grade)))
          : [];
        if (courseChanges.length > 0 || addedExams.length > 0 || addedGrades.length > 0) {
          openSyncUpdateDialog({ courseChanges, exams: addedExams, grades: addedGrades });
        }
      });
      return;
    } finally {
      state.loginPending = false;
      queueMicrotask(()=>appActions.resumeAcademicWait?.());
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
    String(exam?.location || "").trim(),
  ].join("|");
}

function gradeDiffKey(grade) {
  return [
    String(grade?.termCode || grade?.termName || "").trim(),
    String(grade?.course || "").trim(),
    String(grade?.score || "").trim(),
  ].join("|");
}

function openSyncUpdateDialog({ courseChanges = [], exams = [], grades = [] } = {}) {
  const hasCourses = courseChanges.length > 0;
  const hasExams = exams.length > 0;
  const hasGrades = grades.length > 0;
  if (!hasCourses && !hasExams && !hasGrades) return;

  const titleParts = [
    hasCourses ? "课表变动" : "",
    hasExams ? "考试安排" : "",
    hasGrades ? "课程成绩" : "",
  ].filter(Boolean);
  elements.syncUpdateTitle.textContent = `读取到新的${titleParts.join("与")}`;

  elements.syncUpdatePills.innerHTML = [
    hasCourses
      ? `<span class="sync-update-pill is-course">课表变动 ${courseChanges.length} 处</span>`
      : "",
    hasExams
      ? `<span class="sync-update-pill is-exam">更新 ${exams.length} 场考试</span>`
      : "",
    hasGrades
      ? `<span class="sync-update-pill is-grade">更新 ${grades.length} 门成绩</span>`
      : "",
  ].join("");

  const sections = [];
  if (hasCourses) {
    const visible = courseChanges.slice(0, 5);
    const items = visible
      .map(
        (item) => `<div class="sync-update-item">
          <div class="sync-update-item-main">
            <div class="sync-update-item-name">${escapeHtml(item.course || "课程变动")}</div>
            <div class="sync-update-item-meta">${escapeHtml(item.detail || "")}</div>
          </div>
          <span class="sync-update-badge">${escapeHtml(item.tag || "变动")}</span>
        </div>`,
      )
      .join("");
    const more =
      courseChanges.length > visible.length
        ? `<p class="sync-update-more">其余 ${courseChanges.length - visible.length} 处变动已在课表中同步更新</p>`
        : "";
    sections.push(
      `<div><p class="sync-update-group-title">课表排课变动</p><div class="sync-update-list">${items}</div>${more}</div>`,
    );
  }
  if (hasExams) {
    const visible = exams.slice(0, 4);
    const items = visible
      .map((exam) => {
        const meta = [exam.date, exam.time, exam.location].filter(Boolean).join(" · ");
        const badge = examCountdown(exam, new Date()).label || exam.date || "新安排";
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
      `<div><p class="sync-update-group-title">考试安排更新</p><div class="sync-update-list">${items}</div>${more}</div>`,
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
      `<div><p class="sync-update-group-title">课程成绩更新</p><div class="sync-update-list">${items}</div>${more}</div>`,
    );
  }

  elements.syncUpdateBody.innerHTML = sections.join("");
  elements.syncUpdateGoExams.classList.toggle("hidden", !hasExams);
  elements.syncUpdateGoGrades.classList.toggle("hidden", !hasGrades);
  const stacked = [
    ...document.querySelectorAll(".dialog-backdrop:not(.hidden)"),
  ].some((dialog) => dialog !== elements.syncUpdateDialog);
  elements.syncUpdateDialog.classList.toggle("is-stacked", stacked);
  openDialog(elements.syncUpdateDialog);
}

async function sync() {
  if (state.syncing) return;
  if(!state.examSyncing)refreshSemester();
  state.syncing = true;
  try {
    showLoading("正在同步学校课表…");
    const courseChanges = (await fetchFromWebView()) || [];
    if (state.semester !== SEMESTER) return;
    if (courseChanges.length > 0) {
      openSyncUpdateDialog({ courseChanges });
    } else {
      toast("课表已更新");
    }
  } catch (error) {
    const message = error.message || String(error);
    if (state.courses.length > 0) {
      state.error = message;
      renderAccount();
      toast(message);
    } else {
      showError(message, "同步失败");
      setView("mine");
    }
  } finally {
    state.syncing = false;
      queueMicrotask(()=>appActions.resumeAcademicWait?.());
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

function changeWeek(delta) {
  if(appActions.leaveHistory)return;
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

async function handleImport() {
  const text = elements.importTextarea.value.trim();
  elements.importError.textContent = "";
  try {
    await consumeApiText(text);
    if (state.semester !== SEMESTER) return;
    closeDialog(elements.importDialog);
    elements.importTextarea.value = "";
    toast("导入成功，已保存到本机");
    maybePromptFirstSyncPermissionGuide();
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
  partnerExamConflictText,
  ensureCourseAnchor,
  fallbackCourseAnchor,
  isCoursePast,
  mondayForDisplayWeek,
  normalizeCustomRule,
  refreshCourseOccurrences,
  render,
  renderAccount,
  saveExamState,
  saveState,
  setView,
  switchScheduleSubTab,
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
    const weekExams = examsForDays(visibleScheduleExams(), days);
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
elements.focusSceneControl?.addEventListener("click", (event) => {
  const button = event.target.closest("[data-focus-scene]");
  if (!button) return;
  setFocusTestScene(button.dataset.focusScene);
});
elements.focusTest.addEventListener("click", () => {
  const api = window.GDUTSchedule;
  const scene = state.focusTestScene || "course";
  if (scene === "exam") {
    try {
      const ok = api?.showExamFocusTest?.();
      toast(
        ok
          ? "考试测试提醒已发出，请查看状态栏与通知栏"
          : "当前环境无法发送考试测试提醒，请检查通知权限",
      );
      setTimeout(refreshFocusStatus, 350);
    } catch {
      toast("考试测试发送失败");
    }
    return;
  }
  if (scene === "tomorrow") {
    try {
      const ok = api?.showCourseDayFocusTest?.();
      toast(
        ok
          ? "明日课程测试提醒已发出，请查看状态栏与通知栏"
          : "当前环境无法发送明日课程测试提醒，请检查通知权限",
      );
      setTimeout(refreshFocusStatus, 350);
    } catch {
      toast("明日课程测试发送失败");
    }
    return;
  }
  if (!api?.showFocusTest) {
    toast("当前预览环境没有原生提醒接口");
    return;
  }
  try {
    const ok = api.showFocusTest();
    const status = state.focusStatus;
    toast(
      ok
        ? status && !status.ready
          ? `当前未满足上岛条件（${status.conclusionLabel || "权限未开放"}），测试会显示为普通横幅`
          : "课前测试提醒已发出，请查看状态栏与通知栏"
        : "系统拒绝发送测试通知，请先开启通知权限",
    );
    setTimeout(refreshFocusStatus, 350);
  } catch {
    toast("测试通知发送失败");
  }
});
elements.focusCancel.addEventListener("click", () => {
  try {
    window.GDUTSchedule?.cancelFocusTest?.();
    toast("测试提醒已收起");
    setTimeout(refreshFocusStatus, 350);
  } catch {
    toast("无法收起测试通知");
  }
});
elements.focusBgChecklist?.addEventListener("click", handlePermissionChecklistClick);
elements.focusIslandChecklist?.addEventListener("click", handlePermissionChecklistClick);
elements.permissionGuideList?.addEventListener("click", handlePermissionChecklistClick);
elements.minePermissionBannerAction?.addEventListener("click", () => {
  if (elements.minePermissionBannerAction?.dataset.bannerAction === "wizard") {
    openIslandWizardDialog();
    return;
  }
  openPermissionGuideDialog();
});
elements.closeIslandWizard?.addEventListener("click", () => {
  markDeliveryWizardSeen();
  closeDialog(elements.islandWizardDialog);
});
elements.islandWizardLater?.addEventListener("click", () => {
  markDeliveryWizardSeen();
  closeDialog(elements.islandWizardDialog);
});
elements.islandWizardApply?.addEventListener("click", applyIslandWizardChoice);
elements.wizardOptNative?.addEventListener("click", () => {
  state.wizardDraftMode = "native";
  renderIslandWizardDialog();
});
elements.wizardOptCalendar?.addEventListener("click", () => {
  state.wizardDraftMode = "calendar";
  renderIslandWizardDialog();
});
elements.wizardDedupToggle?.addEventListener("click", () => {
  state.permissionGuide.dedupNativeWhenCalendar =
    state.permissionGuide.dedupNativeWhenCalendar === false;
  savePermissionGuideState();
  renderIslandWizardDialog();
  renderCalendarSyncCard();
  syncFocusSchedule();
});
elements.calendarDedupToggle?.addEventListener("click", () => {
  state.permissionGuide.dedupNativeWhenCalendar =
    state.permissionGuide.dedupNativeWhenCalendar === false;
  savePermissionGuideState();
  renderCalendarSyncCard();
  if (state.focusStatus) renderPermissionGuideUi(state.focusStatus);
  syncFocusSchedule();
  toast(
    state.permissionGuide.dedupNativeWhenCalendar
      ? "已开启防重复弹窗，课前/考前仅由系统日历提醒"
      : "已关闭防重复弹窗，将同时保留 App 与系统日历双提醒",
  );
});
elements.calendarModeWizardBtn?.addEventListener("click", () => openIslandWizardDialog());
$("#close-permission-guide")?.addEventListener("click", () =>
  closeDialog(elements.permissionGuideDialog),
);
elements.permissionGuideLater?.addEventListener("click", () =>
  closeDialog(elements.permissionGuideDialog),
);
elements.permissionGuideDone?.addEventListener("click", () =>
  closeDialog(elements.permissionGuideDialog),
);
elements.focusOpenSettings?.addEventListener("click", () => triggerPermissionAction("notifications"));
elements.focusBackgroundSettings?.addEventListener("click", () => triggerPermissionAction("autostart"));
elements.focusExactSettings?.addEventListener("click", () => triggerPermissionAction("exactAlarm"));
elements.focusBatterySettings?.addEventListener("click", () => triggerPermissionAction("battery"));
window.addEventListener("focus", () => {
  if (
    state.view === "mine" ||
    !elements.permissionGuideDialog?.classList.contains("hidden")
  ) {
    refreshFocusStatus();
  }
});
elements.timetableGrid.addEventListener("click", (event) => {
  const flip = event.target.closest(".shared-flip");
  if (flip) {
    const cards = [...flip.parentElement.querySelectorAll("article")];
    const index = cards.findIndex(card => !card.hidden);
    cards[index].hidden = true;
    cards[(index + 1) % cards.length].hidden = false;
    return;
  }
  const stackButton = event.target.closest("[data-stack-direction]");
  if (stackButton) {
    event.preventDefault();
    event.stopPropagation();
    switchTimetableStack(stackButton.closest(".block-stack"));
    return;
  }
  const examDayBadge = event.target.closest(".exam-day-badge");
  if (examDayBadge) {
    switchScheduleSubTab("exams");
    setView("exams");
    return;
  }
  const taskHead = event.target.closest(".day-head.has-task");
  if (taskHead) {
    switchScheduleSubTab("tasks");
    setView("exams");
    return;
  }
  const examHead = event.target.closest(".day-head.has-exam");
  if (examHead) {
    switchScheduleSubTab("exams");
    setView("exams");
    return;
  }
  const examBlock = event.target.closest(".exam-block[data-exam-id]");
  if (examBlock) {
    openExamDetailsFromSchedule(examBlock.dataset.examId);
    return;
  }
  const partnerBlock = event.target.closest(".course-block.partner-course");
  if (partnerBlock) {
    const idx = Number(partnerBlock.dataset.partnerIndex);
    const partnerCourse = Number.isInteger(idx) ? state.currentWeekPartnerCourses?.[idx] : null;
    if (partnerCourse) {
      showPartnerCourseDialog(partnerCourse);
    } else {
      toast(partnerBlock.dataset.partnerLabel || "TA 课程");
    }
    return;
  }
  const block = event.target.closest(".course-block[data-course-index]");
  if (!block) return;
  showCourseDialog(state.currentWeekCourses[Number(block.dataset.courseIndex)]);
});
elements.timetableGrid.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" && event.key !== " ") return;
  if (event.target.closest("[data-stack-direction]")) return;
  const examDayBadge = event.target.closest(".exam-day-badge");
  if (examDayBadge) {
    switchScheduleSubTab("exams");
    setView("exams");
    return;
  }
  const taskHead = event.target.closest(".day-head.has-task");
  if (taskHead) {
    switchScheduleSubTab("tasks");
    setView("exams");
    return;
  }
  const examHead = event.target.closest(".day-head.has-exam");
  if (examHead) {
    switchScheduleSubTab("exams");
    setView("exams");
    return;
  }
  const examBlock = event.target.closest(".exam-block[data-exam-id]");
  if (examBlock) {
    event.preventDefault();
    openExamDetailsFromSchedule(examBlock.dataset.examId);
    return;
  }
  const partner = event.target.closest("[data-partner-index]");
  if (partner) {
    event.preventDefault();
    partner.click();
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
      "课表、自定义课程、考试、DDL 事项、成绩、个性化背景与登录会话都会从本机移除。学校教务系统中的数据不会改变。",
    detailTitle: "清除后无法撤销",
    detailMeta: "如需恢复课表，可重新登录学校教务同步",
    confirmLabel: "清除本地数据",
  });
  if (!confirmed) return;
  state.dataEpoch += 1;
  resetAcademicHistory();
  editCopies(null).catch(()=>toast("自动备份清理失败"));
  localStorage.removeItem(copyPreference);
  localStorage.removeItem("gdut-copies-scope");
  beforeDataChange.stamp="";
  for(const key of Object.keys(localStorage))if(key.startsWith(profilePrefix)||key===profileKey)localStorage.removeItem(key);
  localStorage.removeItem(STORAGE_KEY);
  localStorage.removeItem(EXAM_STORAGE_KEY);
  localStorage.removeItem(GRADE_STORAGE_KEY);
  localStorage.removeItem(TASKS_STORAGE_KEY);
  localStorage.removeItem(REMINDER_STORAGE_KEY);
  localStorage.removeItem(WEEKEND_STORAGE_KEY);
  localStorage.removeItem(BACKGROUND_STORAGE_KEY);
  localStorage.removeItem(PERMISSION_GUIDE_STORAGE_KEY);
  localStorage.removeItem(PARTNER_STORAGE_KEY);
  localStorage.removeItem(PARTNER_LAYOUT_KEY);
  state.partnerLayout = "stack";
  localStorage.removeItem(AUTOMATION_STORAGE_KEY);
  localStorage.removeItem(COURSE_NOTES_STORAGE_KEY);
  localStorage.removeItem(CREDIT_AUDIT_STORAGE_KEY);
  localStorage.removeItem(CLASSROOM_CACHE_STORAGE_KEY);
  state.courseNotes = {};
  state.creditAudit = null;
  state.permissionGuide = {
    autostartConfirmed: false,
    islandConfirmed: false,
    firstSyncPrompted: false,
  };
  state.partnerSchedule = null;
  state.partnerMode = "me";
  state.examPartnerFilter = "all";
  state.automationSettings = {
    wearable: { ...DEFAULT_AUTOMATION_SETTINGS.wearable },
    dnd: {
      ...DEFAULT_AUTOMATION_SETTINGS.dnd,
      granted: Boolean(state.automationSettings?.dnd?.granted),
    },
  };
  try {
    window.GDUTSchedule?.setWearableConfig?.(JSON.stringify(state.automationSettings.wearable));
    window.GDUTSchedule?.setAutoDndConfig?.(JSON.stringify(state.automationSettings.dnd));
    window.GDUTSchedule?.syncAutoDndWindows?.("[]");
  } catch {
    // Ignore non-Android preview
  }
  state.semester = SEMESTER;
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
  state.tasks = [];
  state.tasksLoaded = true;
  state.grades = [];
  state.gradePartial = false;
  state.gradeCompleteAt = null;
  state.gradeFetchedAt = null;
  state.gradeAuthenticated = false;
  state.gradeHasSynced = false;
  state.gradeError = "";
  state.weekendMode = "auto";
  state.reminderSettings = { ...DEFAULT_REMINDER_SETTINGS };
  state.examStateLoaded = true;
  state.gradeStateLoaded = true;
  resetBackgroundSettings({ silent: true });
  localStorage.removeItem(BACKGROUND_STORAGE_KEY);
  appActions.resetWidgetAppearanceUi?.();
  try {
    if (window.GDUTSchedule?.clearLocalNativeData) {
      window.GDUTSchedule.clearLocalNativeData();
    } else {
      window.GDUTSchedule?.clearSessionCookies?.();
      window.GDUTSchedule?.clearBackgroundMedia?.();
      window.GDUTSchedule?.clearWidgetBackgroundImage?.();
      window.GDUTSchedule?.unpinTaskIsland?.("");
    }
  } catch {
    // Ignore non-Android preview
  }
  state.calendarSync.lastKnownSyncedTotal = 0;
  confirmedCalendarPayload=lastAutoCalendarPayloadJson = "";
  calendarToken++;
  saveCalendarSyncPrefs();
  syncFocusSchedule({ skipCalendarAutoSync: true });
  refreshCalendarSyncStatus();
  if (state.focusStatus) renderPermissionGuideUi(state.focusStatus);
  render();
  renderExams();
  renderTasks();
  updateScheduleSubTabBadges();
  renderGrades();
  renderCustomSchedule();
  renderPersonalize();
  renderAutomationUI();
  syncMineDataSummary();
  setTimeout(() => refreshFocusStatus(), 350);
  toast("本地数据、背景与登录会话已清除");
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
$("#close-sync-update")?.addEventListener("click", () => {
  elements.syncUpdateDialog.classList.remove("is-stacked");
  closeDialog(elements.syncUpdateDialog);
});
elements.syncUpdateDismiss?.addEventListener("click", () => {
  elements.syncUpdateDialog.classList.remove("is-stacked");
  closeDialog(elements.syncUpdateDialog);
});
elements.syncUpdateGoExams?.addEventListener("click", () => {
  elements.syncUpdateDialog.classList.remove("is-stacked");
  closeDialog(elements.syncUpdateDialog);
  setView("exams");
});
elements.syncUpdateGoGrades?.addEventListener("click", () => {
  elements.syncUpdateDialog.classList.remove("is-stacked");
  closeDialog(elements.syncUpdateDialog);
  setView("grades");
});

elements.confirmCancel.addEventListener("click", () => settleConfirmation(false));
elements.confirmAccept.addEventListener("click", () => settleConfirmation(true));
elements.confirmDialog.addEventListener("click", (event) => {
  if (event.target === elements.confirmDialog) settleConfirmation(false);
});
function dismissTopDialog() {
  if (!elements.gradeMenu.hidden) { elements.gradeMore.click(); return true; }
  if (!elements.confirmDialog.classList.contains("hidden")) {
    settleConfirmation(false);
    return true;
  }
  if (!elements.pickerDialog.classList.contains("hidden")) {
    closePicker();
    return true;
  }
  if (!elements.backgroundAdjustDialog.classList.contains("hidden")) {
    leaveBackgroundAdjustment({ save: false });
    return true;
  }
  if (!elements.widgetBgPreviewDialog.classList.contains("hidden")) {
    if (appActions.closeWidgetBgPreview) {
      appActions.closeWidgetBgPreview({ discard: true });
    } else {
      window.GDUTSchedule?.discardWidgetBackgroundDraft?.();
      closeDialog(elements.widgetBgPreviewDialog);
    }
    return true;
  }
  const openDialogs = [
    ...document.querySelectorAll(".dialog-backdrop:not(.hidden)"),
  ];
  if (!openDialogs.length) return appActions.leaveNotificationFocus?.() || appActions.leaveHistory?.() || false;
  const topDialog =
    openDialogs.find((el) => el.classList.contains("is-stacked")) ||
    openDialogs[openDialogs.length - 1];
  if (topDialog?.id==="academic-dialog" && appActions.academicBack?.()) return true;
  if (topDialog === elements.examDialog) state.editingExamId = null;
  if (topDialog === elements.taskDialog) state.editingTaskId = null;
  if (topDialog === elements.restoreSchoolDialog) state.pendingRestoreHidden = [];
  if (topDialog === elements.syncUpdateDialog) {
    elements.syncUpdateDialog.classList.remove("is-stacked");
  }
  if (topDialog === elements.appUpdateDialog && appUpdateState.downloading) {
    toast("已转入后台下载更新，可在通知栏查看进度");
  }
  closeDialog(topDialog);
  if (topDialog === elements.taskParseDialog) {
    appActions.resetTaskParseDialog?.();
  } else if (topDialog === elements.gradeCalcDialog) {
    appActions.resetGradeCalcOnClose?.();
  } else if (topDialog === elements.partnerShareDialog) {
    if (elements.partnerCodeInput) elements.partnerCodeInput.value = "";
    if (elements.partnerImportError) elements.partnerImportError.textContent = "";
  } else if (topDialog === elements.backupImportDialog) {
    pendingParsedBackup = null;
    if (elements.backupManualText) elements.backupManualText.value = "";
  }
  return true;
}

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    if (dismissTopDialog()) {
      event.preventDefault();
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
  elements.syncUpdateDialog,
  elements.permissionGuideDialog,
  elements.islandWizardDialog,
]) {
  backdrop?.addEventListener("click", (event) => {
    if (event.target !== backdrop) return;
    if (backdrop === elements.backgroundAdjustDialog) {
      leaveBackgroundAdjustment({ save: false });
      return;
    }
    if (backdrop === elements.examDialog) state.editingExamId = null;
    if (backdrop === elements.taskDialog) state.editingTaskId = null;
    if (backdrop === elements.restoreSchoolDialog) state.pendingRestoreHidden = [];
    if (backdrop === elements.syncUpdateDialog) {
      elements.syncUpdateDialog.classList.remove("is-stacked");
    }
    if (backdrop === elements.islandWizardDialog) {
      markDeliveryWizardSeen();
    }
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
  ensureTasksLoaded();
  const tasksChanged = syncNativeCompletedTasks();
  updateScheduleSubTabBadges();
  let needsRender = tasksChanged;
  if (loadExamState() && state.exams.length) {
    const visibleDates = new Set(
      weekDayMetadata(state.selectedWeek || 1)
        .map((day) => day.dateKey)
        .filter(Boolean),
    );
    const hasVisibleWeekExam = state.exams.some((exam) =>
      visibleDates.has(exam.date),
    );
    if (hasVisibleWeekExam) needsRender = true;
  }
  if (needsRender) render();
  window.setTimeout(() => {
    syncFocusSchedule();
    if (!window.GDUTSchedule?.syncFocusEvents) {
      syncWidgetSnapshot();
    }
  }, 600);
  if (window.GDUTSchedule?.requestCalendarSyncStatus) {
    window.setTimeout(() => {
      refreshCalendarSyncStatus();
    }, 1200);
  }
  if (
    !upgradeWizardCheckScheduled &&
    window.GDUTSchedule?.requestFocusStatus &&
    state.courses.length > 0 &&
    state.permissionGuide.deliveryWizardVersion < DELIVERY_WIZARD_VERSION
  ) {
    upgradeWizardCheckScheduled = true;
    window.setTimeout(() => {
      maybePromptIslandWizard({ trigger: "upgrade" });
    }, 550);
  }
}

function handleNativeTasksSynced() {
  if (syncNativeCompletedTasks()) {
    render();
    renderTasks();
    updateScheduleSubTabBadges();
    syncFocusSchedule();
    syncWidgetSnapshot();
  }
}

const CALENDAR_SYNC_PREF_KEY = "gdut-calendar-sync-prefs-v1";
let activeCalendarSyncRequestId = null;
let calendarSyncTimeoutId = null;
let autoCalendarSyncTimer = null;
let lastAutoCalendarPayloadJson = "";
let confirmedCalendarPayload = "", calendarToken = 0, calendarRetry = 0;
function calendarSubmission(payload) {
  confirmedCalendarPayload = "";
  lastAutoCalendarPayloadJson = payload;
  return JSON.stringify({...JSON.parse(payload),syncToken:String(++calendarToken)});
}
function retryCalendar() {
  confirmedCalendarPayload = lastAutoCalendarPayloadJson = "";
  syncFocusSchedule({skipCalendarAutoSync:true});
  if(calendarRetry++<2){
    clearTimeout(autoCalendarSyncTimer);
    autoCalendarSyncTimer=setTimeout(flushAutoCalendarSync,calendarRetry*3000);
  }
}

function loadCalendarSyncPrefs() {
  try {
    const raw = localStorage.getItem(CALENDAR_SYNC_PREF_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (typeof parsed.includeCourses === "boolean") {
      state.calendarSync.includeCourses = parsed.includeCourses;
    }
    if (typeof parsed.includeExams === "boolean") {
      state.calendarSync.includeExams = parsed.includeExams;
    }
    if (typeof parsed.includeTasks === "boolean") {
      state.calendarSync.includeTasks = parsed.includeTasks;
    }
    if (Number.isFinite(Number(parsed.selectedCalendarId))) {
      state.calendarSync.selectedCalendarId = Number(parsed.selectedCalendarId);
    }
    if (Number.isFinite(Number(parsed.lastKnownSyncedTotal))) {
      state.calendarSync.lastKnownSyncedTotal = Math.max(0, Number(parsed.lastKnownSyncedTotal));
    }
  } catch {
    // Ignore malformed local preferences.
  }
}

function saveCalendarSyncPrefs() {
  try {
    localStorage.setItem(
      CALENDAR_SYNC_PREF_KEY,
      JSON.stringify({
        includeCourses: Boolean(state.calendarSync.includeCourses),
        includeExams: Boolean(state.calendarSync.includeExams),
        includeTasks: Boolean(state.calendarSync.includeTasks),
        selectedCalendarId: Number(state.calendarSync.selectedCalendarId) || -1,
        lastKnownSyncedTotal: Math.max(0, Number(state.calendarSync.lastKnownSyncedTotal) || 0),
      }),
    );
  } catch {
    // Ignore storage quota errors.
  }
}

function buildCalendarPayloadSnapshot() {
  loadExamState();
  ensureTasksLoaded();
  const { includeCourses, includeExams, includeTasks, selectedCalendarId } = state.calendarSync;
  const { courseLeadMinutes, examLeadMinutes } = getCalendarSyncReminderMinutes();
  const events = buildCalendarSyncEvents(state.courses, state.exams, {
    tasks: state.tasks,
    firstWeekMonday: mondayForDisplayWeek(1),
    includeCourses,
    includeExams,
    includeTasks,
    courseLeadMinutes,
    examLeadMinutes,
    now: new Date(),
  });
  return {
    events,
    payload: JSON.stringify({
      calendarId: selectedCalendarId > 0 ? selectedCalendarId : -1,
      events,
    }),
  };
}

function flushAutoCalendarSync() {
  autoCalendarSyncTimer = null;
  if(state.calendarSync.busy||state.loginPending||state.syncing||state.examSyncing){scheduleAutoCalendarSync();return;}
  const api = window.GDUTSchedule;
  if (!api?.syncToSystemCalendarAuto) return;
  try {
    const { payload } = buildCalendarPayloadSnapshot();
    if (payload === confirmedCalendarPayload) return;
    if(state.error||state.examError)return;
    if (!state.calendarSync.lastKnownSyncedTotal && !state.calendarSync.status?.autoSyncEnabled) return;
    api.syncToSystemCalendarAuto(calendarSubmission(payload));
  } catch {
    retryCalendar();
  }
}

function scheduleAutoCalendarSync() {
  if (!window.GDUTSchedule?.syncToSystemCalendarAuto) return;
  if (autoCalendarSyncTimer !== null) clearTimeout(autoCalendarSyncTimer);
  autoCalendarSyncTimer = setTimeout(flushAutoCalendarSync, 650);
}

function resetCalendarClearArm() {
  if (state.calendarSync.clearTimer) {
    clearTimeout(state.calendarSync.clearTimer);
    state.calendarSync.clearTimer = null;
  }
  state.calendarSync.clearArmed = false;
  if (elements.calendarClearBtn) {
    elements.calendarClearBtn.textContent = "清除已同步日程";
    elements.calendarClearBtn.classList.remove("calendar-clear-armed");
  }
}

function formatCalendarSyncTimestamp(timestamp) {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return "";
  const d = new Date(timestamp);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  if (sameDay) return `今天 ${hm}`;
  return `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
}

function getCalendarSyncReminderMinutes() {
  const settings = state.reminderSettings || DEFAULT_REMINDER_SETTINGS;
  return {
    courseLeadMinutes: Number(settings.leadMinutes ?? 30),
    examLeadMinutes: Number(settings.examLeadMinutes ?? 30),
  };
}

function resolveSelectedCalendarFromStatus(status) {
  const calendars = Array.isArray(status?.calendars) ? status.calendars : [];
  if (!calendars.length) return null;
  const preferredId =
    state.calendarSync.selectedCalendarId > 0
      ? state.calendarSync.selectedCalendarId
      : Number(status?.targetCalendarId || -1);
  return calendars.find((item) => Number(item.id) === preferredId) || calendars[0];
}

function renderCalendarSyncCard() {
  if (!elements.calendarSyncCard) return;
  const cal = state.calendarSync;
  const status = cal.status;
  const isNative = Boolean(window.GDUTSchedule?.syncToSystemCalendar);
  const brand = resolveBrandGuide(state.focusStatus);
  const rec = resolveIslandRecommendation(state.focusStatus);
  const effectiveMode = getEffectiveDeliveryMode(state.focusStatus);
  const isOrigin = brand.family === "originos";
  const isCalendarPrimary = effectiveMode === "calendar";

  elements.calendarSyncCard.classList.toggle("is-primary-route", isCalendarPrimary);

  if (elements.calendarSyncKicker) {
    elements.calendarSyncKicker.textContent =
      rec.recommended === "calendar"
        ? isOrigin
          ? "本机推荐 · vivo 原子岛通道"
          : `本机推荐 · ${rec.expectLabel}`
        : isCalendarPrimary
          ? "当前主通道 · 系统日历"
          : "系统日历联动（可选备份）";
  }
  if (elements.calendarSyncCopy) {
    elements.calendarSyncCopy.textContent = isOrigin
      ? "将剩余课程与考试写入手机自带日历。vivo 系统日历自带白名单，到点可直接触发原子岛与锁屏卡片；重复同步自动去重更新，不会改动你的私人日程。"
      : "将剩余课程与考试写入手机自带日历，可在系统日历、锁屏日程或穿戴设备中统一查看提醒；重复同步自动去重更新，不会改动你的私人日程。";
  }

  if (elements.calendarSyncCourses) {
    elements.calendarSyncCourses.classList.toggle("is-selected", cal.includeCourses);
    elements.calendarSyncCourses.setAttribute("aria-pressed", cal.includeCourses ? "true" : "false");
  }
  if (elements.calendarSyncExams) {
    elements.calendarSyncExams.classList.toggle("is-selected", cal.includeExams);
    elements.calendarSyncExams.setAttribute("aria-pressed", cal.includeExams ? "true" : "false");
  }
  if (elements.calendarSyncTasks) {
    elements.calendarSyncTasks.classList.toggle("is-selected", cal.includeTasks);
    elements.calendarSyncTasks.setAttribute("aria-pressed", cal.includeTasks ? "true" : "false");
  }

  const { courseLeadMinutes, examLeadMinutes } = getCalendarSyncReminderMinutes();
  if (elements.calendarSyncLead) {
    elements.calendarSyncLead.textContent = `课前 ${courseLeadMinutes} 分钟 · 考前 ${examLeadMinutes} 分钟 · DDL 按节点`;
  }

  const calendars = Array.isArray(status?.calendars) ? status.calendars : [];
  const activeCal = resolveSelectedCalendarFromStatus(status);
  if (elements.calendarSyncTarget) {
    elements.calendarSyncTarget.textContent =
      activeCal?.name ||
      status?.targetCalendarName ||
      (isOrigin ? "自动选择 vivo 本地日历" : "自动选择系统本地日历");
  }
  if (elements.calendarSyncSwitch) {
    elements.calendarSyncSwitch.classList.toggle("hidden", calendars.length <= 1);
  }

  const syncedTotal = Number(status?.syncedTotal || 0);
  const syncedCourses = Number(status?.syncedCourseCount || 0);
  const syncedExams = Number(status?.syncedExamCount || 0);
  const syncedTasks = Number(status?.syncedTaskCount || 0);
  const hasSynced = syncedTotal > 0;
  const permissionRevoked = Boolean(isNative && hasSynced && status?.hasPermission === false);
  const autoOn = Boolean(status?.autoSyncEnabled);

  if (elements.calendarSyncPill) {
    elements.calendarSyncPill.textContent = cal.busy
      ? "同步中…"
      : permissionRevoked
        ? "权限已关"
        : hasSynced
          ? autoOn
            ? "自动同步中"
            : "已同步"
          : isNative
            ? "未同步"
            : "App 专属";
    elements.calendarSyncPill.classList.toggle(
      "calendar-sync-pill-ready",
      hasSynced && !cal.busy && !permissionRevoked,
    );
  }

  if (elements.calendarSyncStatus) {
    if (cal.busy) {
      elements.calendarSyncStatus.textContent = "正在读写系统日历…";
    } else if (permissionRevoked) {
      elements.calendarSyncStatus.textContent = `日历权限已关闭（原有 ${syncedTotal} 条日程暂无法自动更新）`;
    } else if (hasSynced) {
      const parts = [];
      if (syncedCourses > 0) parts.push(`${syncedCourses} 节课程`);
      if (syncedExams > 0) parts.push(`${syncedExams} 场考试`);
      if (syncedTasks > 0) parts.push(`${syncedTasks} 项 DDL`);
      const countText = parts.length ? parts.join(" · ") : `${syncedTotal} 条日程`;
      const timeText = formatCalendarSyncTimestamp(Number(status?.lastSyncAt || 0));
      elements.calendarSyncStatus.textContent = timeText
        ? `已写入 ${countText}（${timeText}）`
        : `已写入 ${countText}`;
    } else {
      elements.calendarSyncStatus.textContent = isNative
        ? "尚未同步到系统日历"
        : "请在 Android App 中一键同步，或下方导出 .ics";
    }
  }

  if (elements.calendarSyncBtn) {
    const noSelection = !cal.includeCourses && !cal.includeExams && !cal.includeTasks;
    elements.calendarSyncBtn.disabled = cal.busy || noSelection;
    elements.calendarSyncBtn.textContent = cal.busy
      ? "正在写入系统日历…"
      : hasSynced
        ? "重新同步更新日程"
        : "一键同步到系统日历";
  }

  if (elements.calendarDedupRow) {
    const showDedup = isNative && (hasSynced || isCalendarPrimary);
    elements.calendarDedupRow.classList.toggle("hidden", !showDedup);
    if (elements.calendarDedupToggle) {
      const dedupOn = state.permissionGuide.dedupNativeWhenCalendar !== false;
      elements.calendarDedupToggle.classList.toggle("is-on", dedupOn);
      elements.calendarDedupToggle.setAttribute("aria-checked", dedupOn ? "true" : "false");
    }
  }

  if (elements.calendarClearBtn) {
    elements.calendarClearBtn.classList.toggle("hidden", !isNative || !hasSynced);
    elements.calendarClearBtn.disabled = cal.busy;
  }

  if (elements.calendarSyncError) {
    elements.calendarSyncError.textContent = cal.error || "";
  }
}

function handleCalendarSyncNativeEvent(event) {
  const detail = event?.detail;
  if (!detail || typeof detail !== "object") return;
  const prevDedup = isCalendarPrimaryDedupActive();
  const effectiveSyncedTotal =
    detail.hasPermission === false ? 0 : Number(detail.syncedTotal || 0);
  if(detail.action==="sync"||detail.action==="auto-sync"){
    if(detail.syncToken && detail.syncToken!==String(calendarToken))return;
    if(detail.action==="sync"&&activeCalendarSyncRequestId&&detail.requestId!==activeCalendarSyncRequestId)return;
    if(detail.ok && detail.syncToken && detail.expectedCount===detail.writtenCount){
      confirmedCalendarPayload=lastAutoCalendarPayloadJson;
      calendarRetry=0;
    }else if(detail.action==="auto-sync"&&!detail.ok){
      retryCalendar();
      return;
    }
  }
  if (detail.action === "auto-sync") {
    state.calendarSync.status = detail;
    if (state.calendarSync.lastKnownSyncedTotal !== effectiveSyncedTotal) {
      state.calendarSync.lastKnownSyncedTotal = effectiveSyncedTotal;
      saveCalendarSyncPrefs();
    }
    renderCalendarSyncCard();
    if (state.focusStatus) renderPermissionGuideUi(state.focusStatus);
    syncFocusSchedule({ skipCalendarAutoSync: true });
    return;
  }
  if (
    activeCalendarSyncRequestId &&
    detail.requestId &&
    detail.requestId !== activeCalendarSyncRequestId
  ) {
    return;
  }
  if (calendarSyncTimeoutId) {
    clearTimeout(calendarSyncTimeoutId);
    calendarSyncTimeoutId = null;
  }
  activeCalendarSyncRequestId = null;
  state.calendarSync.busy = false;
  state.calendarSync.status = detail;
  if (state.calendarSync.lastKnownSyncedTotal !== effectiveSyncedTotal) {
    state.calendarSync.lastKnownSyncedTotal = effectiveSyncedTotal;
    saveCalendarSyncPrefs();
  }

  const activeCal = resolveSelectedCalendarFromStatus(detail);
  if (activeCal && state.calendarSync.selectedCalendarId <= 0) {
    state.calendarSync.selectedCalendarId = Number(activeCal.id);
    if(confirmedCalendarPayload){
      const prior=JSON.parse(confirmedCalendarPayload);
      if(prior.calendarId===-1&&Number(activeCal.id)===Number(detail.targetCalendarId))confirmedCalendarPayload=JSON.stringify({...prior,calendarId:Number(activeCal.id)});
    }
    saveCalendarSyncPrefs();
  }

  if (detail.action === "status") {
    if(detail.autoSyncEnabled && detail.hasPermission && !confirmedCalendarPayload)scheduleAutoCalendarSync();
    if (prevDedup !== isCalendarPrimaryDedupActive()) {
      syncFocusSchedule({ skipCalendarAutoSync: true });
    }
  } else if (detail.action === "sync") {
    if (detail.ok) {
      state.calendarSync.error = "";
      if (!state.permissionGuide.deliveryMode) {
        state.permissionGuide.deliveryMode = "calendar";
        savePermissionGuideState();
      }
      resetCalendarClearArm();
      const parts = [];
      if (detail.syncedCourseCount > 0) parts.push(`${detail.syncedCourseCount} 节课程`);
      if (detail.syncedExamCount > 0) parts.push(`${detail.syncedExamCount} 场考试`);
      if (detail.syncedTaskCount > 0) parts.push(`${detail.syncedTaskCount} 项 DDL`);
      const summary = parts.length ? parts.join("、") : `${detail.writtenCount || 0} 条日程`;
      const expected = Number(detail.expectedCount || 0);
      const written = Number(detail.writtenCount || 0);
      if (expected > 0 && written < expected) {
        toast(`已同步 ${written}/${expected} 条到「${detail.targetCalendarName || "系统日历"}」（部分被系统日历忽略）`);
      } else {
        toast(`已同步 ${summary}到「${detail.targetCalendarName || "系统日历"}」，后续变更将自动更新`);
      }
      syncFocusSchedule({ skipCalendarAutoSync: true });
    } else {
      confirmedCalendarPayload="";
      syncFocusSchedule({skipCalendarAutoSync:true});
      state.calendarSync.error = detail.error || "同步系统日历失败，请稍后重试。";
      toast(state.calendarSync.error);
    }
  } else if (detail.action === "clear") {
    resetCalendarClearArm();
    if (detail.ok) {
      state.calendarSync.error = "";
      confirmedCalendarPayload=lastAutoCalendarPayloadJson = "";
      toast("已清除本 App 同步的系统日历日程");
      syncFocusSchedule({ skipCalendarAutoSync: true });
    } else {
      state.calendarSync.error = detail.error || "清除失败，请稍后重试。";
      toast(state.calendarSync.error);
    }
  }

  renderCalendarSyncCard();
  if (state.focusStatus) {
    renderPermissionGuideUi(state.focusStatus);
  }
}

function refreshCalendarSyncStatus() {
  const api = window.GDUTSchedule;
  if (!api?.requestCalendarSyncStatus) {
    renderCalendarSyncCard();
    return;
  }
  const requestId = `cal-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  try {
    api.requestCalendarSyncStatus(requestId);
  } catch {
    renderCalendarSyncCard();
  }
}

function syncCurrentScheduleToCalendar() {
  if (state.calendarSync.busy) return;
  const { includeCourses, includeExams, includeTasks } = state.calendarSync;
  if (!includeCourses && !includeExams && !includeTasks) {
    toast("请至少勾选课程、考试或待办 DDL 中的一项");
    return;
  }
  const { events, payload } = buildCalendarPayloadSnapshot();
  if (!events.length) {
    state.calendarSync.error = "当前没有未结束的课程、考试或待办 DDL 可同步。";
    renderCalendarSyncCard();
    toast("暂无剩余日程可同步");
    return;
  }

  const api = window.GDUTSchedule;
  if (!api?.syncToSystemCalendar) {
    state.calendarSync.error = "一键直写系统日历仅在 Android App 内生效；可点下方「导出带提醒 .ics」。";
    renderCalendarSyncCard();
    toast("请在 Android App 中使用一键同步");
    return;
  }

  const requestId = `cal-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  activeCalendarSyncRequestId = requestId;
  state.calendarSync.busy = true;
  state.calendarSync.error = "";
  resetCalendarClearArm();
  renderCalendarSyncCard();

  if (calendarSyncTimeoutId) clearTimeout(calendarSyncTimeoutId);
  calendarSyncTimeoutId = setTimeout(() => {
    if (activeCalendarSyncRequestId !== requestId) return;
    activeCalendarSyncRequestId = null;
    state.calendarSync.busy = false;
    confirmedCalendarPayload="";
    syncFocusSchedule({skipCalendarAutoSync:true});
    state.calendarSync.error = "系统日历响应超时，请稍后再试。";
    renderCalendarSyncCard();
  }, 30_000);

  try {
    api.syncToSystemCalendar(calendarSubmission(payload), requestId);
  } catch {
    clearTimeout(calendarSyncTimeoutId);
    calendarSyncTimeoutId = null;
    activeCalendarSyncRequestId = null;
    state.calendarSync.busy = false;
    syncFocusSchedule({skipCalendarAutoSync:true});
    state.calendarSync.error = "无法调用系统日历接口，请稍后重试。";
    renderCalendarSyncCard();
  }
}

function clearSyncedSystemCalendar() {
  if (state.calendarSync.busy) return;
  if (!state.calendarSync.clearArmed) {
    state.calendarSync.clearArmed = true;
    if (elements.calendarClearBtn) {
      elements.calendarClearBtn.textContent = "再点一次确认清除";
      elements.calendarClearBtn.classList.add("calendar-clear-armed");
    }
    state.calendarSync.clearTimer = setTimeout(resetCalendarClearArm, 3500);
    return;
  }

  resetCalendarClearArm();
  const api = window.GDUTSchedule;
  if (!api?.clearSystemCalendar) return;

  const requestId = `cal-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  activeCalendarSyncRequestId = requestId;
  state.calendarSync.busy = true;
  state.calendarSync.error = "";
  renderCalendarSyncCard();

  if (calendarSyncTimeoutId) clearTimeout(calendarSyncTimeoutId);
  calendarSyncTimeoutId = setTimeout(() => {
    if (activeCalendarSyncRequestId !== requestId) return;
    activeCalendarSyncRequestId = null;
    state.calendarSync.busy = false;
    state.calendarSync.error = "清除日历超时，请重试。";
    renderCalendarSyncCard();
  }, 12_000);

  try {
    api.clearSystemCalendar(requestId);
  } catch {
    clearTimeout(calendarSyncTimeoutId);
    calendarSyncTimeoutId = null;
    activeCalendarSyncRequestId = null;
    state.calendarSync.busy = false;
    state.calendarSync.error = "无法调用系统日历清除接口。";
    renderCalendarSyncCard();
  }
}

function exportCalendarIcsFile() {
  loadExamState();
  ensureTasksLoaded();
  const { includeCourses, includeExams, includeTasks } = state.calendarSync;
  const courses = includeCourses ? state.courses : [];
  const exams = includeExams ? state.exams : [];
  const tasks = includeTasks ? state.tasks : [];
  if (!courses.length && !exams.length && !tasks.length) {
    toast("暂无可导出的课程、考试或待办 DDL");
    return;
  }
  const { courseLeadMinutes, examLeadMinutes } = getCalendarSyncReminderMinutes();
  const ics = toIcs(courses, mondayForDisplayWeek(1), {
    exams,
    tasks,
    courseLeadMinutes,
    examLeadMinutes,
    includeAlarms: true,
  });
  const filename = `gdut-schedule-${state.semester || SEMESTER}.ics`;
  if (window.GDUTSchedule?.exportIcsFile) {
    const started = window.GDUTSchedule.exportIcsFile(filename, ics);
    toast(started ? "请选择保存位置，保存后用系统日历打开即可导入" : "导出日历文件失败");
    return;
  }
  try {
    const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast("已导出带提醒的 .ics 日历文件");
  } catch {
    toast("导出日历文件失败");
  }
}

function cycleTargetCalendar() {
  const calendars = Array.isArray(state.calendarSync.status?.calendars)
    ? state.calendarSync.status.calendars
    : [];
  if (calendars.length <= 1) return;
  const active = resolveSelectedCalendarFromStatus(state.calendarSync.status);
  const currentIndex = calendars.findIndex((item) => Number(item.id) === Number(active?.id));
  const next = calendars[(currentIndex + 1) % calendars.length];
  if (!next) return;
  state.calendarSync.selectedCalendarId = Number(next.id);
  saveCalendarSyncPrefs();
  renderCalendarSyncCard();
  lastAutoCalendarPayloadJson = "";
  const hadSynced = Number(state.calendarSync.status?.syncedTotal || 0) > 0;
  scheduleAutoCalendarSync();
  toast(
    hadSynced
      ? `已切换为「${next.name}」，正在把日程迁移过去…`
      : `已切换目标日历：${next.name}`,
  );
}

window.addEventListener("gdut-calendar-sync", handleCalendarSyncNativeEvent);

elements.calendarSyncCourses?.addEventListener("click", () => {
  state.calendarSync.includeCourses = !state.calendarSync.includeCourses;
  saveCalendarSyncPrefs();
  renderCalendarSyncCard();
  syncFocusSchedule();
});

elements.calendarSyncExams?.addEventListener("click", () => {
  state.calendarSync.includeExams = !state.calendarSync.includeExams;
  saveCalendarSyncPrefs();
  renderCalendarSyncCard();
  syncFocusSchedule();
});

elements.calendarSyncTasks?.addEventListener("click", () => {
  state.calendarSync.includeTasks = !state.calendarSync.includeTasks;
  saveCalendarSyncPrefs();
  renderCalendarSyncCard();
  syncFocusSchedule();
});

elements.calendarSyncSwitch?.addEventListener("click", cycleTargetCalendar);
elements.calendarSyncBtn?.addEventListener("click", syncCurrentScheduleToCalendar);
elements.calendarExportIcsBtn?.addEventListener("click", exportCalendarIcsFile);
elements.calendarClearBtn?.addEventListener("click", clearSyncedSystemCalendar);

elements.focusCalendarBridgeBtn?.addEventListener("click", () => {
  if (!elements.calendarSyncCard) return;
  elements.calendarSyncCard.scrollIntoView({ behavior: "smooth", block: "center" });
  elements.calendarSyncCard.classList.add("is-highlighted");
  setTimeout(() => elements.calendarSyncCard?.classList.remove("is-highlighted"), 1600);
});

window.onNativeTasksUpdated = handleNativeTasksSynced;
window.onCourseTarget = raw => {
  let target;
  try { target=JSON.parse(raw); } catch { return; }
  if(!Array.isArray(target)||![5,6].includes(target.length))return;
  const [date,period,name,room,teacher]=target;
  const group=target[5]===true;
  const matches=state.courses.filter(c=>c.dateKey===date && Number(c.startPeriod)===period &&
    (group||(c.name===name && (c.room||"")===room && (c.teacher||"")===teacher)));
  if(!matches.length||(!group&&matches.length!==1))return toast("课表已变化或有同名课程，请在课表中查看");
  if(document.querySelector(".dialog-backdrop:not(.hidden)"))return toast("请先关闭当前弹窗，再点击课程");
  setView("schedule");
  state.selectedWeek=matches[0].week;
  if(matches.length>1){
    const previousWeekend=state.weekendMode,previousPartner=state.partnerMode;
    const revealWeekend=matches[0].weekday>5&&previousWeekend==="hide";
    try{
      if(previousPartner==="ta")state.partnerMode="compare";
      if(revealWeekend)state.weekendMode="show";
      render();
    }finally{
      state.weekendMode=previousWeekend;
      state.partnerMode=previousPartner;
    }
    if(previousPartner==="ta"||revealWeekend){
      appActions.leaveNotificationFocus=()=>{
        appActions.leaveNotificationFocus=null;
        render();
        return true;
      };
    }
    const index=state.currentWeekCourses.indexOf(matches[0]);
    const block=elements.timetableGrid.querySelector('[data-course-index="'+index+'"]');
    (block?.closest(".block-stack, .shared-slot")||block)?.scrollIntoView({block:"center"});
    return toast("同一时间有 "+matches.length+" 门课，点叠卡切换查看");
  }
  render();
  showCourseDialog(matches[0]);
};
window.onNativeFocusResume = () => {
  const fromPermissionJump = state.pendingPermissionReturn;
  state.pendingPermissionReturn = false;
  if (
    fromPermissionJump ||
    state.view === "mine" ||
    !elements.permissionGuideDialog?.classList.contains("hidden")
  ) {
    refreshFocusStatus({
      onReady() {
        if (fromPermissionJump) {
          toast("权限状态已自动刷新");
        }
      },
    });
    if (state.view === "mine") {
      refreshCalendarSyncStatus();
    }
  }
};

let lastActiveDateKey = localDateKey(new Date());

document.addEventListener("visibilitychange", () => {
  const bgVideo = elements.appBackgroundMedia?.querySelector("video");
  if (document.hidden) {
    if (bgVideo && !bgVideo.paused) bgVideo.pause();
    syncWidgetSnapshot();
    return;
  }
  if(!state.syncing&&!state.examSyncing)refreshSemester();
  if (bgVideo && bgVideo.paused) {
    bgVideo.play?.().catch?.(() => {});
  }
  const todayKey = localDateKey(new Date());
  if (todayKey !== lastActiveDateKey) {
    lastActiveDateKey = todayKey;
    render();
    renderTasks();
    syncFocusSchedule();
    syncWidgetSnapshot();
  }
  handleNativeTasksSynced();
  if (
    state.permissionGuide.deliveryMode === "calendar" &&
    window.GDUTSchedule?.requestCalendarSyncStatus
  ) {
    refreshCalendarSyncStatus();
  }
});

function formatSemesterHeading(code = SEMESTER) {
  const match = String(code || "").match(/^(\d{4})(\d{2})$/);
  if (!match) return "当前学期";
  const year = Number(match[1]);
  if (match[2] === "01") return `${year} 秋季学期`;
  if (match[2] === "02") return `${year + 1} 春季学期`;
  return `${year} 第 ${Number(match[2])} 学期`;
}



initializeTheme();
loadPermissionGuideState();
loadCalendarSyncPrefs();
setFocusTestScene("course");
state.weekendMode = loadWeekendMode();
syncBackgroundPreviewRatio();
loadState();
loadCustomizationSettings();
initPartnerScheduleFeatures();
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
function academicHistory() {
  try { return JSON.parse(localStorage.getItem("academic-history-v1")) || []; } catch { return []; }
}
function resetAcademicHistory() {
  appActions.leaveHistory?.();
  resetCreditAudit();
  academicSync.reset();
  appActions.invalidateRoomQuery?.();
  safeStorageSet("academic-history-v1","[]");
  safeStorageSet("academic-week-v1","null");
}
function manualAnchor(){
  try {
    const a=JSON.parse(localStorage.getItem("academic-week-v1"));
    if(a?.semester===state.semester && parseDateKey(a.monday)) return {week:a.week,monday:parseDateKey(a.monday)};
  } catch {}
  return null;
}
function archiveSchedule(next,defer=false){
  if(!state.schoolCourses.length&&!state.customCourseRules?.length) return;
  const {semester,rawSchoolCourses,customCourseRules,hiddenSchoolCourses,anchor,fetchedAt}=persistedState();
  if(next && semester===SEMESTER && JSON.stringify(rawSchoolCourses)===JSON.stringify(serializeCourses(next)))return;
  const entries=[{semester,rawSchoolCourses,customCourseRules,hiddenSchoolCourses,anchor,fetchedAt},...academicHistory().filter(x=>x.semester!==semester)];
  if(defer)return ["academic-history-v1",JSON.stringify(entries.slice(0,24))];
  if(!safeStorageSet("academic-history-v1",JSON.stringify(entries.slice(0,24))))throw Error("快照保存失败，已保留原课表");
}
function createAcademicSync() {
  const key = kind => "gdut-academic-v1-" + kind;
  const pending = new Map();
  const memory = new Map();
  let generation = 0, sequence = 0;
  // Quarantine the previous login until the school confirms the same student.
  const previous = kind => key(kind) + "-previous";
  let owner=localStorage.getItem("gdut-school-owner-v1")||"";
  let loginAt=Number(localStorage.getItem("gdut-academic-login-at"))||Date.now();
  function reset(relogin=false,verifiedOwner="",switched=false) {
    seeded.clear();
    loginAt=Date.now();
    if(relogin)safeStorageSet("gdut-academic-login-at",String(loginAt));
    else localStorage.removeItem("gdut-academic-login-at");
    for(const kind of ["cet","plan"]){
      const item=switched?JSON.parse(localStorage.getItem(key(kind))||"null"):cached(kind);
      if(!relogin||switched)localStorage.removeItem(previous(kind));
      if(relogin&&item?.owner)safeStorageSet(previous(kind),JSON.stringify(item));
    }
    owner=verifiedOwner;
    generation++;
    for (const entry of pending.values()) entry.cancel();
    pending.clear();
    memory.clear();
    for (const kind of ["cet","plan"]) localStorage.removeItem(key(kind));
    if(verifiedOwner)confirmOwner(verifiedOwner);
  }
  function cached(kind) {
    if (memory.has(kind)) return memory.get(kind);
    try {
      let item = JSON.parse(localStorage.getItem(key(kind)));
      if(kind==="plan" && Array.isArray(item?.rows) && Array.isArray(item.cols)){
        const clean=mergeAcademicRows(kind,null,item);
        if(!clean.rows.length){localStorage.removeItem(key(kind));return null;}
        if(clean.rows.length!==item.rows.length)safeStorageSet(key(kind),JSON.stringify(clean));
        item=clean;
      }
      if ((item?.rows?.length || (kind==="cet" && item?.confirmed===true)) && Array.isArray(item.cols) && Array.isArray(item.rows)) return item;
    } catch {}
    return null;
  }
  function confirmOwner(id){
    if(!id)return;
    if(owner && owner!==id)throw Error("学业账号不一致");
    owner=id;
    if(typeof profileKey!=="undefined"&&!localStorage.getItem(profileKey)){
      safeStorageSet(profileKey,id);
      if(typeof scheduleLegacyRecovery==="function")scheduleLegacyRecovery();
    }
    for(const kind of ["cet","plan"]){
      let old;
      try {old=JSON.parse(localStorage.getItem(previous(kind)));}catch{}
      if(old?.owner===owner&&!cached(kind)){
        if(kind==="plan"){
          if(!Array.isArray(old.rows)||!Array.isArray(old.cols)){localStorage.removeItem(previous(kind));continue;}
          old=mergeAcademicRows(kind,null,old);
          if(!old.rows.length){localStorage.removeItem(previous(kind));continue;}
        }
        memory.set(kind,old);
        safeStorageSet(key(kind),JSON.stringify(old));
      }
      localStorage.removeItem(previous(kind));
    }
  }
  const seeded=new Set();
  function seed(tables){
    seeded.clear();
    for(const kind of ["plan","cet"]){
      const item=tables[kind];
      if(!owner||item?.owner!==owner||!Array.isArray(item.cols)||!item.cols.length||
          !Array.isArray(item.rows)||!item.rows.length||
          !item.rows.every(r=>Array.isArray(r)&&r.length===item.cols.length))continue;
      const value=mergeAcademicRows(kind,item.confirmed===true?null:cached(kind),{...item,updatedAt:Date.now(),loginAt});
      if(!value.rows.length)continue;
      memory.set(kind,value);
      safeStorageSet(key(kind),JSON.stringify(value));
      seeded.add(kind);
    }
  }
  function sync(kind) {
    if (pending.has(kind)) return pending.get(kind).promise;
    const current = generation, epoch = state.dataEpoch;
    const requestId = kind + "-" + Date.now() + "-" + (++sequence);
    const entry = { cancel() {} };
    pending.set(kind,entry);
    entry.promise = new Promise(resolve => {
      if (current !== generation || epoch !== state.dataEpoch) return resolve(null);
      const finish = (value,error) => {
        clearTimeout(timer);
        window.removeEventListener("gdut-academic", listener);
        if(pending.get(kind)===entry)pending.delete(kind);
        if (current !== generation || epoch !== state.dataEpoch) return resolve(null);
        if (value) {
          memory.set(kind,value);
          safeStorageSet(key(kind),JSON.stringify(value));
          if(typeof appActions!=="undefined")queueMicrotask(()=>appActions.refreshAcademicResults?.(kind));
        }
        resolve({value,error});
      };
      const listener = e => {
        if (e.detail?.requestId !== requestId) return;
        if (!e.detail.success) return finish(null,e.detail.message);
        try {
          const {cols,rows,owner:id,confirmed} = JSON.parse(e.detail.text);
          if(confirmed===false)return finish(null,"教务未返回完整列表，已保留原记录");
          if (Array.isArray(cols) && cols.length && Array.isArray(rows) && (rows.length || (kind==="cet" && confirmed===true)) &&
              rows.every(r=>Array.isArray(r)&&r.length===cols.length)) {
            confirmOwner(id);
            const prior=cached(kind);
            const identity=id||owner||"";
            if(!rows.length){
              const empty={cols,rows,confirmed:true,owner:identity,updatedAt:Date.now(),loginAt};
              if(prior?.rows.length && !prior.emptyPending)
                return finish({...prior,emptyPending:true});
              return finish(empty);
            }
            const incoming={cols,rows,owner:identity,updatedAt:Date.now()};
            const full=kind==="cet" && confirmed===true && identity && id===identity;
            const value=mergeAcademicRows(kind,full?null:prior,incoming,memory.has(kind)||Boolean(prior?.loginAt&&prior.loginAt===loginAt));
            value.loginAt=loginAt;
            if(!value.rows.length)return finish(null,"没有可确认的记录");
            return finish(value);
          }
        } catch (error) {
          if(error.message==="学业账号不一致")return finish(null,error.message);
        }
        finish(null,"未读取到有效数据，请稍后重试");
      };
      const timer=setTimeout(()=>finish(null,"教务查询超时，请稍后重试"),30000);
      entry.cancel=()=>finish(null);
      window.addEventListener("gdut-academic",listener);
      try { window.GDUTSchedule.openAcademic(kind,requestId); }
      catch { finish(null,"请在新版 Android 测试包内查询"); }
    });
    return entry.promise;
  }
  let batch;
  function importAll(missingOnly=false,after=null) {
    const run=generation,epoch=state.dataEpoch;
    if(batch?.run===run&&batch.epoch===epoch)return batch.promise;
    const live=()=>generation===run&&epoch===state.dataEpoch;
    const serial=Boolean(after)||missingOnly||window.GDUTSchedule?.serialAcademicReads?.();
    const order=serial && cached("cet") && !cached("plan")?["plan","cet"]:["cet","plan"];
    const queue=order.filter(k=>!seeded.has(k)&&(!missingOnly||!cached(k)));
    seeded.clear();
    const job=batch={run,epoch,waiting:new Map()};
    for(const kind of queue){
      const entry={};
      entry.promise=new Promise(resolve=>{entry.resolve=resolve});
      job.waiting.set(kind,entry);
    }
    job.promise=(async()=>{
      if(after)await after;
      const failures=[];
      let remaining=queue;
      for(const delay of [0,3500]){
        if(!remaining.length||!live())return failures;
        if(delay)await new Promise(resolve=>setTimeout(resolve,delay));
        if(!live())return;
        const retry=[];
        const read=async kind=>{
          if(!live())return;
          const pause=window.GDUTSchedule?.schoolSyncWarning?.();
          const result=pause?{value:null,error:pause}:await sync(kind);
          if(live()&&!result?.value&&delay===0&&!/账号不一致|登录已过期|重新登录|访问暂受限|页面不可用|禁止访问|HTTP\s*(?:403|404|429)|未找到可读取/.test(result?.error||""))retry.push(kind);
          else {
            if(live()&&!result?.value)failures.push(kind==="cet"?"四六级":"学习计划");
            job.waiting.get(kind)?.resolve(result);
            job.waiting.delete(kind);
          }
        };
        if(serial){for(const kind of remaining)await read(kind);}
        else await Promise.all(remaining.map(read));
        remaining=retry;
      }
      return failures;
    })().finally(()=>{
      for(const item of job.waiting.values())item.resolve(null);
      if(batch===job)batch=null;
    });
    return job.promise;
  }
  function query(kind){
    if(batch?.run===generation&&batch.epoch===state.dataEpoch&&batch.waiting.has(kind))return batch.waiting.get(kind).promise;
    return sync(kind);
  }
  return {reset,cached,sync,query,seed,importAll,isCurrent:time=>Number(time)>=loginAt};
}
const academicSync = createAcademicSync();
scheduleLegacyRecovery();
// Retry an interrupted first import after process death, using only the live session.
window.setTimeout(()=>{
  if(state.loginPending||!state.authenticated||!window.GDUTSchedule?.openAcademic||
     !localStorage.getItem(profileKey)||!localStorage.getItem("gdut-academic-login-at"))return;
  if(!academicSync.cached("cet")||!academicSync.cached("plan"))academicSync.importAll(true);
},2200);

function openHistoryHome(item) {
  setView("schedule");
  const home=document.querySelector("#schedule-view");
  const pane=document.createElement("section");
  pane.className="history-home";
  const anchor={week:Number(item.anchor?.week)||1,monday:parseDateKey(item.anchor?.monday||"")||fallbackSemesterStartMonday(item.semester)};
  const courses=buildVisibleCourseOccurrences(normalizeCourses(item.rawSchoolCourses),item.customCourseRules||[],item.hiddenSchoolCourses||[],anchor);
  const weeks=courses.map(c=>Number(c.week)).filter(w=>w>0);
  let week=weeks.length?Math.min(...weeks):1;
  const last=Math.max(1,...weeks);
  home.append(pane);
  home.classList.add("reading-history");
  appActions.leaveHistory=()=>{
    pane.remove();
    home.classList.remove("reading-history");
    appActions.leaveHistory=null;
    return true;
  };
  function draw(){
    const monday=new Date(anchor.monday);
    monday.setDate(monday.getDate()+7*(week-anchor.week));
    const list=coursesForWeek(courses,week);
    pane.innerHTML='<div class="hero-schedule"><div><p class="card-kicker">'+escapeHtml(formatSemesterHeading(item.semester))+' · 只读</p><h2>第 '+week+' 周</h2></div><button class="weekend-toggle-btn" data-return>返回当前学期</button></div><div class="hx-nav"><button data-prev '+(week===1?'disabled':'')+'>上一周</button><span>'+formatDate(monday)+' 起 · '+list.length+' 条排课</span><button data-next '+(week===last?'disabled':'')+'>下一周</button></div><div class="timetable-card"><div class="timetable-grid"></div></div>';
    pane.querySelector("[data-return]").onclick=appActions.leaveHistory;
    pane.querySelector("[data-prev]").onclick=()=>{week--;draw()};
    pane.querySelector("[data-next]").onclick=()=>{week++;draw()};
    const grid=pane.querySelector(".timetable-grid");
    renderTimetableGrid(list,weekDayMetadata(week,monday),new Map(),{historyGrid:grid});
    grid.onclick=event=>{
      const flip=event.target.closest("[data-stack-direction]");
      if(flip)return switchTimetableStack(flip.closest(".block-stack"));
      const block=event.target.closest("[data-course-index]");
      if(block)showCourseDialog(list[Number(block.dataset.courseIndex)],true);
    };
    grid.onkeydown=event=>{
      if((event.key==="Enter"||event.key===" ")&&event.target.matches("[data-course-index]")){
        event.preventDefault();event.target.click();
      }
    };
  }
  draw();
}

function initAcademicFeatures() {
const q=s=>document.querySelector(s), make=(tag,cls,html)=>{let n=document.createElement(tag);n.className=cls;n.innerHTML=html;return n}
const label=q('.hero-schedule [data-semester-label]')
if(!label)return;
label.setAttribute('role','button');label.tabIndex=0;label.onclick=()=>show('terms');label.onkeydown=e=>{if(e.key==='Enter'||e.key===' ')label.click()}
const card=make('section','academic-links','')
q('#grade-menu').append(card)

const modal=make('div','dialog-backdrop hidden','<div class="dialog proposed"></div>')
document.body.append(modal);modal.setAttribute('role','dialog');modal.setAttribute('aria-modal','true')
const box=modal.firstChild

const row=(a,b)=>'<div class="p-row"><span>'+a+'</span><strong>'+b+'</strong></div>'
const action=(id,title,sub='',icon='')=>'<button class="p-action" data-p="'+id+'">'+icon+'<span>'+title+(sub?'<small>'+sub+'</small>':'')+'</span><i><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="m9 6 6 6-6 6"/></svg></i></button>'
const icon=d=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="'+d+'"/></svg>'
card.innerHTML=action('cet','四六级成绩','',icon('M5 3h14v18H5zM9 8h6M9 12h6M9 16h3'))+action('plan','学习计划','',icon('M3 5q5-2 9 1 4-3 9-1v15q-5-2-9 1-4-3-9-1zM12 6v15'))
const tabs=(items,key,sel)=>'<div class="academic-mini-tabs local-switch '+(key==="f"?"course-switch":"")+'">'+items.map((v,i)=>'<button type="button" class="academic-mini-tab '+(i===sel?"is-active":"")+'" data-p="'+key+i+'" aria-pressed="'+(i===sel)+'">'+escapeHtml(v)+'</button>').join('')+'</div>'
const tiles=items=>'<div class="grade-hero-stats">'+items.map(([caption,value])=>'<div class="academic-stat"><span>'+escapeHtml(caption)+'</span><b>'+escapeHtml(value)+'</b></div>').join("")+'</div>';
const overview=(value,detail,badge,items,bar="")=>'<section class="grade-hero-clean local-overview"><div class="grade-hero-head"><div class="grade-hero-copy"><div class="grade-hero-value"><strong>'+value+'</strong></div><p class="grade-hero-detail">'+escapeHtml(detail)+'</p></div><span class="count-pill">'+escapeHtml(badge)+'</span></div>'+bar+tiles(items)+'</section>';
const primary=(id,t)=>'<button class="primary-button" data-p="'+id+'">'+t+'</button>'

let snapshot, snapshotVersion, epoch, results, kind,historyIndex=0,planIndex=0;
let academicRequest=0, waitingObserver;
appActions.cancelAcademicWait=()=>{
  academicRequest++;
  waitingObserver?.disconnect();
  waitingObserver=null;
  appActions.resumeAcademicWait=null;
};
const emptyPanel=(name,sub)=>'<div class="ux-empty">'+icon(name.includes("备份")?"M4 4v6h6M4 10a8 8 0 1 1 1 7M12 8v5l3 1":name.includes("学期")?"M4 5h16v16H4zM8 3v4m8-4v4M4 10h16":"M5 3h14v18H5zM9 8h6M9 12h4")+'<b>'+name+'</b><small>'+sub+'</small></div>';
function shadeEdges(){
 for(const el of box.querySelectorAll(".plan-courses,.p-scroll,.plan-body")){
   el.style.setProperty("--edge1",Math.min(15,Math.max(0,el.scrollTop))+"px");
   el.style.setProperty("--edge2",Math.min(15,Math.max(0,el.scrollHeight-el.clientHeight-el.scrollTop))+"px");
 }
}
if(typeof ResizeObserver==="function"){
 const observer=new ResizeObserver(shadeEdges);
 observer.observe(box);
 box.addEventListener("scroll",shadeEdges,true);
 box.addEventListener("toggle",shadeEdges,true);
 new MutationObserver(()=>requestAnimationFrame(shadeEdges)).observe(box,{subtree:true,childList:true});
}
let parentRoute="",keyword="",returnOffset=0,planChild;
let switchingTab="",activeAcademicRoute="";
appActions.refreshAcademicResults=updated=>{
  if(kind!==updated||state.view!=="grades"||modal.classList.contains("hidden")||modal.classList.contains("is-closing"))return;
  const latest=academicSync.cached(updated);
  if(!latest||!results)return;
  results=latest;
  if(parentRoute || !/^[lf][0-3]$/.test(activeAcademicRoute))return;
  const search=box.querySelector?.(".draft-search"),focused=search&&document.activeElement===search;
  const scroll=box.querySelector?.(".plan-body,.p-scroll")?.scrollTop||0;
  const offset=search?.selectionStart;
  if(updated==="plan")planIndex=Math.min(planIndex,Math.max(0,studyPlans(latest).length-1));
  show(activeAcademicRoute);
  const pane=box.querySelector?.(".plan-body,.p-scroll");
  if(pane)pane.scrollTop=scroll;
  if(focused){
    const input=box.querySelector?.(".draft-search");
    input?.focus({preventScroll:true});
    input?.setSelectionRange(offset,offset);
  }
};
function display(title,html,parent=""){
 parentRoute=parent||(/历史|只读|校准|快照/.test(title)?"terms":"");
 const child=!!parentRoute;
 // Keep the active sheet, scroll container and tabs mounted during filter changes.
 if(switchingTab && !child && !modal.classList.contains("hidden") && !modal.classList.contains("is-closing") &&
    modal.getAttribute?.("aria-label")===title && (title==="学习计划"||title==="四六级成绩")){
   const selector=switchingTab==="f"?".course-switch":".local-switch";
   const current=box.querySelector(selector);
   if(current){
     const next=document.createElement("template");
     next.innerHTML=html;
     const incoming=next.content.querySelector(selector);
     if(incoming){
       const selected=incoming.querySelector(".is-active")?.dataset.p;
       for(const button of current.querySelectorAll("[data-p]")){
         const active=button.dataset.p===selected;
         button.classList.toggle("is-active",active);
         button.setAttribute("aria-pressed",String(active));
       }
       const pane=current.parentElement;
       while(current.nextSibling)current.nextSibling.remove();
       while(incoming.nextSibling)pane.append(incoming.nextSibling);
       pane.scrollTop=0;
       return;
     }
   }
 }
 box.classList?.toggle("academic-ui",title!=="教学周校准");
 box.classList?.toggle("show-plan",title==="学习计划"&&!parent);
 modal.dataset.child=String(child);
 modal.setAttribute("aria-label",title);
 const close='<button class="dialog-close" data-p="close" aria-label="关闭">'+icon("M6 6l12 12M18 6 6 18")+'</button>';
 const back=child?'<button class="dialog-close" data-p="back" aria-label="返回">'+icon("M15 5l-7 7 7 7")+'</button>':"";
 if(title==="学习计划"&&!parent){
   box.innerHTML='<div class="dialog-head plan-head"><h2>'+title+'</h2>'+close+'</div><div class="plan-body">'+html+'</div>';
 }else box.innerHTML='<div class="dialog-head plan-head">'+back+'<h2>'+title+'</h2>'+close+'</div><div class="p-scroll">'+html+'</div>';
 if(modal.classList.contains("hidden")||modal.classList.contains("is-closing"))openDialog(modal);else box.scrollTop=0;
 if(title==="教学周校准")requestAnimationFrame(()=>box.querySelector(".picker-choice.is-selected")?.scrollIntoView({block:"nearest"}));
}
appActions.academicBack=()=>{
  if(modal.dataset.child!=="true"||modal.classList.contains("is-closing"))return false;
  show(parentRoute);
  return true;
};
modal.id="academic-dialog";
appActions.resetAcademicDialog=()=>{
  appActions.cancelAcademicWait();
  appActions.refreshPlanAudit=null;
  copyVersion++;copyList=[];selectedCopy=null;planChild=null;
  snapshot=null;epoch=null;results=null;kind=null;historyIndex=0;planIndex=0;
  modal.dataset.child="false";box.replaceChildren();
};
let selectedCopy,copyList=[],copyAccount="",copyVersion=0;
async function copies(){
 const scope=copyScope(),version=++copyVersion;
 try{
  const entries=await editCopies(scope);
  if(version!==copyVersion||scope!==copyScope())return;
  copyAccount=scope;copyList=entries;
  const on=localStorage.getItem(copyPreference)!=="off";
  const toggle='<button class="ux-switch" role="switch" aria-checked="'+on+'" data-p="toggleCopies"><span>自动备份<small>'+(on?"每天首次变更前保存":"已暂停每日备份，保留已有记录")+'</small></span><i></i></button>';
  const list=entries.map((x,i)=>{
    const count=parseLocalCopy(x.data).summary;
    return action("copy"+i,escapeHtml(new Date(x.data.exportedAt).toLocaleString("zh-CN")),escapeHtml(x.reason)+" · "+count.courseCount+" 条排课 · "+count.gradeCount+" 条成绩");
  }).join("");
  display("自动本地备份",toggle+'<p class="ux-note">仅保存在本机，最多 7 份。关闭后，切换学期和恢复数据前仍会备份。卸载前请导出。</p>'+
    (list?'<h3 class="ux-label">恢复点 · '+entries.length+' 份</h3><div class="term-actions ux-time">'+list+'</div>':emptyPanel("暂无本地备份","开启后，每天首次修改数据前会保存一份。")));
 }catch{toast("无法读取本机备份")}
}
document.querySelector("#local-copies")?.addEventListener?.("click",copies);
function show(id){
 if(/^[lf][0-3]$/.test(id))activeAcademicRoute=id;
 if(id==="copies")return copies();
 if(id==="toggleCopies"){
   if(safeStorageSet(copyPreference,localStorage.getItem(copyPreference)==="off"?"on":"off"))copies();
   return;
 }
 if(/^copy[0-6]$/.test(id)){
   selectedCopy=copyList[Number(id.slice(4))];if(!selectedCopy||copyAccount!==copyScope())return;
   const old=parseLocalCopy(selectedCopy.data).summary;
   const now=storedBackup(),live=now?parseBackupPayload(JSON.stringify(now)).summary:{};
   const diff=[["排课","courseCount"],["成绩","gradeCount"],["待办","taskCount"]].map(([label,key])=>{
     const before=Number(live[key]||0),after=Number(old[key]||0),d=after-before;
     return '<div class="ux-diff"><span>'+label+'</span><span>'+before+'</span><b>'+after+'<small>'+(d===0?"不变":(d>0?"+":"−")+Math.abs(d))+'</small></b></div>';
   }).join("");
   display("恢复备份",'<p class="ux-note">'+escapeHtml(new Date(selectedCopy.data.exportedAt).toLocaleString("zh-CN"))+' · '+escapeHtml(selectedCopy.reason)+'</p><div class="ux-card"><div class="ux-diff"><small>数据</small><small>当前</small><small>恢复后</small></div>'+diff+'</div><p class="ux-note">恢复将覆盖本地数据和设置，操作前会自动保存当前数据。</p>'+primary("restoreCopy","确认恢复"),"copies");
   return;
 }
 if(id==="restoreCopy"){
   if(selectedCopy&&copyAccount===copyScope())restoreWithCopy(parseLocalCopy(selectedCopy.data),copyAccount).then(ok=>{if(ok)copies()});
   return;
 }
 if(id==="back")return show(parentRoute);
 if(id==="degree"||/^detail[0-9]+$/.test(id))return planChild?.(id);
 if(id==="required"){keyword="必修";returnOffset=0;return show("f3")}
 if(/^return[0-3]$/.test(id))return show("f"+id.slice(-1));
 if(id==="plan"||/^p[0-9]+$/.test(id)){keyword="";returnOffset=0}
 const term=state.semester||SEMESTER;
 const week=Math.max(1,Math.min(25,(state.anchor&&academicWeekForDate(new Date(),state.anchor))||state.selectedWeek||1));
 const entries=academicHistory();
 const past=entries.filter(x=>x.semester!==term);
 if(id==="terms"){
   epoch=state.dataEpoch;
   snapshotVersion=JSON.stringify([term,state.fetchedAt,entries]);
   snapshot=entries.find(x=>x.semester===term);
   const terms=[term,...past.map(x=>x.semester)].map(formatSemesterHeading);
   let html;
   html='<div class="term-options">'+terms.map((t,i)=>'<button data-p="t'+i+'" aria-pressed="'+(i===0)+'">'+icon('M4 5h16v16H4zM8 3v4m8-4v4M4 10h16')+'<span>'+t+'<small>'+(i?'历史课表 · 只读':'当前学期')+'</small></span>'+(i===0?icon('M5 12l4 4L19 6'):'')+'</button>').join('')+'</div><div class="term-actions">'+action('week','教学周校准','第 '+week+' 周',icon('M12 3a9 9 0 1 0 .1 0M12 7v5l3 2'))+action('restore','恢复课表快照',snapshot?snapshot.rawSchoolCourses.length+' 条':'暂无',icon('M4 4v6h6M4 10a8 8 0 1 1 1 7M12 8v5l3 1'))+'</div>'

   display("学期管理",html+(past.length?"":emptyPanel("暂无历史学期","切换到新学期后，原课表会保留在这里。")));
 }else if(/^t\d+$/.test(id)||/^hist\d+$/.test(id)){
   if(id==="t0")return closeDialog(modal);
   if(id.startsWith("t"))historyIndex=Number(id.slice(1))-1;
   const item=past[historyIndex];
   if(!item)return;
   if(typeof openHistoryHome==="function"){
     closeDialog(modal);
     return openHistoryHome(item);
   }
   const all=normalizeCourses(item.rawSchoolCourses);
   const weeks=all.map(c=>c.week).filter(n=>n>0);
   const last=weeks.reduce((a,b)=>Math.max(a,b),1);
   const w=id.startsWith("hist")?Number(id.slice(4)):weeks.reduce((a,b)=>Math.min(a,b),last);
   const list=all.filter(c=>c.week===w);
   const periods=list.reduce((a,c)=>Math.max(a,c.endPeriod),10);
   const arrow=(n,path)=>'<button aria-label="'+(n<w?'上一周':'下一周')+'" data-p="hist'+n+'" '+(n<1||n>last?'disabled':'')+'>'+icon(path)+'</button>';
   const head='<div class="hx-cap">'+formatSemesterHeading(item.semester)+' · 只读</div><div class="hx-nav">'+arrow(w-1,'M15 6l-6 6 6 6')+'<strong>第 '+w+' 周</strong>'+arrow(w+1,'M9 6l6 6-6 6')+'</div>';
   const days=['一','二','三','四','五'];
   if(list.some(c=>c.weekday>5))days.push('六','日');
   let grid='<div class="hx-grid '+(days.length>5?'weekend':'')+'"><span>节</span>'+days.map(d=>'<span>'+d+'</span>').join('');
   for(let i=1;i<=periods;i++){
     grid+='<span>'+i+'</span>';
     for(let day=1;day<=days.length;day++){
       const cell=list.filter(c=>c.weekday===day&&c.periods.includes(i));
       if(!cell.length){grid+='<i></i>';continue;}
       const same=n=>cell.every(c=>c.periods.includes(n))&&list.filter(c=>c.weekday===day&&c.periods.includes(n)).length===cell.length;
       if(same(i-1))continue;
       let span=1;
       while(same(i+span))span++;
       grid+='<div class="hx-course hx-'+(day%3)+' span'+span+'">'+cell.map(c=>escapeHtml(c.name)+'<small>'+escapeHtml(c.room||"")+'</small>').join("<br>")+'</div>';
     }
   }
   display("历史课表",head+grid+'</div>');
 }else if(id==="week"){
   display("教学周校准",'<input type="hidden" id="pweek" value="'+week+'"><div class="picker-choice-list">'+Array.from({length:25},(_,j)=>'<button data-p="w'+(j+1)+'" class="picker-choice '+(j+1===week?'is-selected':'')+'">第 '+(j+1)+' 周'+icon('M5 12l4 4L19 6')+'</button>').join("")+'</div>'+primary("save","确定")+action("auto","恢复自动计算"));
 }else if(/^w[0-9]+$/.test(id)){
   q("#pweek").value=id.slice(1);box.querySelectorAll(".picker-choice").forEach(x=>x.classList.toggle("is-selected",x.dataset.p===id));
 }else if(id==="restore"){
   if(!snapshot)return toast("本学期暂无可恢复的快照");
   display("恢复课表快照",row("当前排课",state.schoolCourses.length)+row("恢复后",snapshot.rawSchoolCourses.length)+"<p>只更换学校课表，保留当前副本。</p>"+primary("swap","确认恢复"));
 }else if(["swap","auto","save"].includes(id)){
   if(epoch!==state.dataEpoch||state.syncing||state.loginPending)return toast("请在同步完成后重新打开学期管理");
   if(id==="swap"){
     if(snapshotVersion!==JSON.stringify([term,state.fetchedAt,entries]))return toast("课表已更新，请重新打开学期管理");
     if(!snapshot||snapshot.semester!==term)return;
     const list=normalizeCourses(snapshot.rawSchoolCourses);
     if(!list.length)return;
     try {archiveSchedule()}catch(e){return toast(e.message)}
     state.schoolCourses=list;
     state.hiddenSchoolCourses=snapshot.hiddenSchoolCourses||[];
     state.fetchedAt=snapshot.fetchedAt;
     state.anchor=manualAnchor()||(snapshot.anchor?{week:snapshot.anchor.week,monday:parseDateKey(snapshot.anchor.monday)}:null);
   }else{
     const monday=mondayForDate(new Date());
     const value=id==="save"?{semester:term,week:Number(q("#pweek").value),monday:localDateKey(monday)}:null;
     if(!safeStorageSet("academic-week-v1",JSON.stringify(value)))return;
     state.anchor=manualAnchor();
   }
   state.selectedWeek=null;
   ensureCourseAnchor(); saveState(); render(); closeDialog(modal);
 }else if(id==="cet"||id==="plan"){
   if(!elements.gradeMenu.hidden)elements.gradeMore.click();
   appActions.cancelAcademicWait();
   kind=id;
   const epoch=state.dataEpoch, request=academicRequest;
   const current=()=>request===academicRequest && epoch===state.dataEpoch && kind===id;
   const otherDialog=()=>document.querySelector(".dialog-backdrop:not(.hidden):not(#academic-dialog)");
   const syncing=()=>id==="plan"&&(state.syncing||state.gradeSyncing||state.loginPending);
   let notified=false;
   const indicateSync=()=>{
     if(!notified&&!otherDialog()){toast("正在同步教务数据…");notified=true;}
   };
   const openResult = value => {
     if(!current())return;
     if(otherDialog()||syncing()){
       if(syncing())indicateSync();
       const resume=()=>{
         if(request!==academicRequest)return;
         if(!current()||state.view!=="grades"){appActions.cancelAcademicWait();return;}
         if(otherDialog()||syncing())return;
         waitingObserver?.disconnect();
         waitingObserver=null;
         appActions.resumeAcademicWait=null;
         if(academicSync.cached(id)===value)openResult(value);
         else show(id);
       };
       appActions.resumeAcademicWait=resume;
       if(typeof MutationObserver!=="undefined"){
         waitingObserver=new MutationObserver(changes=>{
           if(changes.some(change=>change.target.matches?.(".dialog-backdrop") ||
             Array.from(change.removedNodes||[]).some(node=>node.matches?.(".dialog-backdrop") ||
               node.querySelector?.(".dialog-backdrop"))))resume();
         });
         waitingObserver.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:["class"]});
       }
       // One deferred check handles the menu closing in the same frame.
       setTimeout(()=>{if(appActions.resumeAcademicWait===resume)resume()},150);
       return;
     }
     results=value;planIndex=0;
     show(id==="cet"?(!value.rows.length||cetHistory(value,4).entries.length?"l0":"l1"):"f0");
   };
   const saved=academicSync.cached(id);
   if(saved){
     openResult(saved);
     if(saved.emptyPending || !saved.updatedAt || Date.now()-saved.updatedAt>15*60*1000)
       academicSync.query?.(id);
     return;
   }
   indicateSync();
   academicSync.query(id).then(result=>{
     if(!result || !current() || state.view!=="grades")return;
     if(result.value)openResult(result.value);
     else toast(result.error||"教务查询失败");
   });
 }else if(/^l[01]$/.test(id)&&results){
   const level=Number(id[1]);
   const {best,entries,latest}=cetHistory(results,level?6:4);
   const score=a=>escapeHtml(a.score??(a.scoreText||"—"));
   const summary=best&&latest?'<div class="ux-pair">'+[best,latest].map((a,i)=>'<div aria-label="'+(i?"最近一次 ":"笔试最高分 ")+score(a)+'"><small>'+(i?"最近一次":"笔试最高分")+'</small><b>'+score(a)+'</b><small>'+escapeHtml(a.date||"日期未提供")+'</small></div>').join("")+'</div>':"";
   const records=entries.map((a,i)=>{
     const body=a.parts.length?'<div class="ux-parts">'+a.parts.map(([name,value])=>'<div><small>'+escapeHtml(name)+'</small><b>'+escapeHtml(value)+'</b></div>').join("")+'</div>':'<p class="ux-note">教务未提供分项成绩</p>';
     return '<details class="ux-attempt" '+(i||!a.parts.length?'':'open')+'><summary><span>'+escapeHtml(a.date||"考试时间未提供")+(a.oral?" · 口试":" · 笔试")+'</span><b>'+score(a)+(a.score==null?"":" 分")+'</b>'+icon("m6 9 6 6 6-6")+'</summary>'+body+'</details>';
   }).join("");
   display("四六级成绩",tabs(["英语四级","英语六级"],"l",level)+(results.emptyPending?'<p class="ux-note">本次未返回记录，暂显示历史成绩</p>':"")+summary+(entries.length?'<h3 class="ux-label">历次成绩 · '+entries.length+' 次</h3><div class="ux-card">'+records+'</div>':emptyPanel("暂无该级别成绩","教务同步后，可在这里查看历次考试记录。")));
 }else if(/^p\d+$/.test(id)&&results){
   planIndex=Number(id.slice(1));show("f0");
 }else if(/^f[0-3]$/.test(id)&&results){
   loadGradeState();
   const labels=["全部","已修","在修","待修"],f=Number(id[1]);
   const verifiedCache=state.gradeError && localStorage.getItem(profileKey) && state.gradeHasSynced;
   const grades=academicSync.isCurrent(state.gradeFetchedAt)||verifiedCache?state.grades:[];
   const courses=academicSync.isCurrent(state.fetchedAt)&&state.semester===detectDefaultSemester()?state.schoolCourses:[];
   const unavailable=Boolean(state.gradeError||state.error||(!academicSync.isCurrent(state.gradeFetchedAt)&&state.gradeHasSynced!==undefined));
   const week=state.anchor?academicWeekForDate(new Date(),state.anchor):null;
   const plans=studyPlans(results,grades,courses,{unavailable:unavailable||state.gradePartial,termCode:state.semester,week});
   labels.push("可选课程","同步后确认");
   const plan=plans[planIndex];
   if(!plan)return display("学习计划","<p>暂无可识别的学习计划</p>");
   const primary=p=>/主修|培养方案/.test(p.label)&&!/辅修|第二专业|双学位|微专业/.test(p.label);
   const auditForPlan=()=>primary(plan)&&plans.filter(primary).length===1?state.creditAudit:null;
   const summary=()=>{
     const a=auditForPlan(),official=Number.isFinite(a?.totalReq)&&a.totalReq>0&&Number.isFinite(a.totalEarned)&&a.totalEarned>=0;
     const missing=!plan.done&&!grades.length&&plan.items.some(x=>!x.status);
     const value=official?a.totalEarned+'<small> / '+a.totalReq+' 学分</small>':missing?"—":plan.done;
     const badge=official?"毕业学分对照 ›":missing?"暂无成绩":"按课程统计";
     const bar=official?'<progress class="local-progress" max="'+a.totalReq+'" value="'+Math.min(a.totalEarned,a.totalReq)+'"></progress>':"";
     return '<button class="draft-hero ux-plan '+(plan.label.length>12?"long-plan":"compact-plan")+'" data-p="degree"><span class="draft-line"><strong>'+value+'</strong><span>'+badge+'</span></span>'+bar+'<span class="draft-line"><small>'+escapeHtml(plan.label)+'</small><small>在修 '+plan.current+' 学分'+(official?' · 还差 '+Number(Math.max(0,a.totalReq-a.totalEarned).toFixed(3)):'')+'</small></span></button>';
   };
   const top=(plans.length>1?tabs(plans.map(x=>x.label),"p",planIndex):"")+summary();
   appActions.refreshPlanAudit=()=>{
     if(kind!=="plan"||modal.classList.contains("hidden"))return;
     const hero=box.querySelector(".plan-body .draft-hero");
     if(hero)hero.outerHTML=summary();
   };
   const list=()=> (f?[f]:[2,3,1,4,5]).map(k=>{
     const matches=plan.items.filter(x=>x.state===k&&[x.name,x.code,x.nature,x.category].join(" ").toLowerCase().includes(keyword.trim().toLowerCase()));
     if(!matches.length)return "";
     return '<div class="local-label">'+labels[k]+' · '+matches.length+' 门</div><div class="term-actions">'+matches.map(x=>action("detail"+plan.items.indexOf(x),escapeHtml(x.name),escapeHtml([x.nature,(x.credits??"—")+" 学分",x.status].filter(Boolean).join(" · ")))).join("")+'</div>';
   }).join("")||emptyPanel('没有匹配的课程','试试其他关键词或切换筛选条件。');
   display("学习计划",top+'<input type="search" class="draft-search" aria-label="搜索课程" placeholder="搜索课程、编号或课程性质">'+tabs(labels.slice(0,4),"f",f)+'<div class="plan-courses">'+list()+'</div>');
   const search=box.querySelector?.(".draft-search"),pane=box.querySelector?.(".plan-courses");
   if(search&&pane){
     search.value=keyword;
     search.oninput=()=>{keyword=search.value;pane.innerHTML=list();pane.scrollTop=0};
     if(returnOffset){pane.scrollTop=returnOffset;pane.parentElement.scrollTop=returnOffset;}
   }
   returnOffset=0;
   planChild=key=>{
     returnOffset=pane?.parentElement?.scrollTop||pane?.scrollTop||0;
     const parent="return"+f;
     if(key==="degree"){
       const a=auditForPlan();
       const detail=(a?.items||[]).map(x=>'<div class="ux-block '+(x.done?"done":"")+'"><div><span>'+escapeHtml(x.name)+'</span><b>'+(x.done?"已达标":"还差 "+escapeHtml(x.remaining+" "+(x.unit||"")))+'</b></div><small>'+escapeHtml(x.have+" / "+x.req+" "+(x.unit||""))+'</small><progress class="local-progress" max="'+Number(x.req||1)+'" value="'+Number(x.have)+'"></progress></div>').join("");
       const required=plan.items.filter(x=>x.state===3&&/必修/.test(x.nature));
       display("毕业要求对照",'<p class="ux-note">'+escapeHtml(plan.label)+(a?.totalReq&&Number.isFinite(a.totalEarned)?" · 已获 "+Number(a.totalEarned)+" / "+Number(a.totalReq)+" 学分":"")+'</p>'+
         (detail?'<div class="ux-card">'+detail+'</div>':emptyPanel("暂无分类要求","教务未提供此计划的分类要求"))+
         '<p class="ux-note">在修 '+plan.current+' 学分，暂未计入已获学分。</p>'+
         (required.length?action("required","查看待修必修课",required.length+" 门"):""),parent);
       return;
     }
     const x=plan.items[Number(key.slice(6))];if(!x)return;
     const line=(label,value)=>'<div class="cd-line"><span>'+escapeHtml(String(label))+'</span><b>'+escapeHtml(String(value))+'</b></div>';
     const group=(heading,content)=>content?'<section><h3>'+heading+'</h3><div class="cd-group">'+content+'</div></section>':"";
     let body='<div class="course-sheet"><div class="cd-meta"><span>'+escapeHtml(x.status||labels[x.state])+'</span>'+escapeHtml([plan.label,x.nature,(x.credits??"—")+" 学分"].filter(Boolean).join(" · "))+'</div>';
     const attempts=[...x.attempts].sort((a,b)=>String(b.termCode||"").localeCompare(String(a.termCode||"")));
     const score=g=>(g.scoreSource==="estimated"?"估算 ":"")+(g.score==null||g.score===""?"—":g.score);
     const point=g=>(g.gpaEstimated?"估算 ":"")+(g.gpa??"—");
     const tag=g=>[/^\d{4}0[12]$/.test(g.termCode)?formatSemesterHeading(g.termCode):g.termName||g.termLabel||g.termCode,g.assessmentType,g.studyMode,x.alt&&g.courseCode===x.alt?"替代课程":""].filter(Boolean).join(" · ")||"修读记录";
     const recognized=attempts.filter(g=>/^(1|true|是)$/i.test(String(g.effective))&&g.scoreSource!=="estimated");
     const first=recognized.length===1?recognized[0]:attempts[0];
     if(first){
       body+='<div class="cd-result"><div><small>'+escapeHtml(tag(first))+(attempts.length>1?(recognized.length===1?' · 教务有效成绩':' · 最近修读'):' · 总评')+'</small><div><strong>'+escapeHtml(score(first))+'</strong></div></div><div><small>绩点</small><div><strong>'+escapeHtml(point(first))+'</strong></div></div></div>';
       if(attempts.length>1)body+=group("修读记录",attempts.map(g=>line(tag(g),score(g)+" · 绩点 "+point(g)+(/^(0|false|否)$/i.test(String(g.effective))?" · 无效":""))).join(""));
       for(const g of attempts){
         const parts=g.splits||[],total=parts.reduce((n,p)=>n+Number(p.ratio||0),0);
         const complete=parts.every(p=>p.ratio>0)&&(Math.abs(total-1)<1e-6||Math.abs(total-100)<1e-6);
         body+=group("成绩构成"+(attempts.length>1?" · "+escapeHtml(tag(g)):""),parts.map(p=>line(p.label+(complete?" · "+Number((p.ratio*100/total).toFixed(2))+"%":""),p.score??"—")).join(""));
       }
     }
     if(x.state===2){
       const meetings=[...new Set(x.scheduledCourses.map(c=>line(formatCourseTime(c),c.room||"地点待定")))];
       body+=group("本学期安排",meetings.join(""))||'<p>课表中暂无具体上课安排。</p>';
     }
     body+=group(x.alt?"学分认定":"课程信息",(x.code?line("课程编号",x.code):"")+(x.term?line("建议学期",x.term):"")+(x.alt?line(x.approved?"已认定替代":"待认定替代",x.alt):"")+(x.category?line("课程类别",x.category):""));
     if(!first&&x.state===1&&!x.alt&&!/免修/.test(x.status))body+='<p>暂无对应的成绩明细。</p>';
     body+='</div>';
     display(escapeHtml(x.name),body,parent);
   };
 }else closeDialog(modal);
}
card.onclick=modal.onclick=e=>{
 const btn=e.target.closest("[data-p]");
 if(btn?.matches?.(".local-switch [aria-pressed=true]"))return;
 if(btn){
   switchingTab=btn.closest(".local-switch")?btn.dataset.p[0]:"";
   try{show(btn.dataset.p)}finally{switchingTab=""}
 }
 else if(e.target===modal)closeDialog(modal);
};
}
initAcademicFeatures();

initReleaseNotes();
initAppUpdateChecker();

function initReleaseNotes() {
  const sheet = document.getElementById("release-sheet");
  // Keep the announcement outside the main page's stacking context.
  document.body.append(sheet);
  const content = sheet.querySelector(".news-body");
  const show = () => {
    content.scrollTop = 0;
    openDialog(sheet);
    window.GDUTSchedule?.markReleaseNotesSeen?.();
  };
  document.getElementById("news-bell").onclick = show;
  sheet.addEventListener("click", (event) => {
    if (event.target === sheet || event.target.closest(".dismiss-news, #read-news")) closeDialog(sheet);
  });
  if (!window.GDUTSchedule?.shouldShowReleaseNotes?.()) return;
  window.setTimeout(() => {
    const waiting = new MutationObserver(tryShow);
    function tryShow() {
      if (document.querySelector(".dialog-backdrop:not(.hidden)")) return;
      waiting.disconnect();
      if (window.GDUTSchedule.shouldShowReleaseNotes()) show();
    }
    waiting.observe(document.body, { subtree: true, attributes: true, attributeFilter: ["class"] });
    tryShow();
  }, 180);
}
initMinePhase1Features();
initTaskParseFeatures();
initPhase4Features();
initKeyboardDockGuard();
window.setInterval(() => {
  if (state.view === "schedule" && !document.hidden) {
    refreshScheduleTemporalStyles();
    renderTodayBanner(state.availableWeeks.length > 0);
  }
}, 60_000);

window.__gdutHandleBack = () => {
  if (dismissTopDialog()) {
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

const APP_UPDATE_STORAGE_KEY = "gdut-app-update-meta-v1";
const APP_UPDATE_CHANNELS = [
  { id: "ghproxy", label: "gh-proxy 加速", kind: "实时", downloadable: true },
  { id: "ghfast", label: "ghfast 加速", kind: "实时", downloadable: true },
  { id: "jsdelivr", label: "jsDelivr CDN", kind: "CDN", downloadable: false },
  { id: "fastly", label: "Fastly CDN", kind: "CDN", downloadable: false },
  { id: "gcore", label: "Gcore CDN", kind: "CDN", downloadable: false },
  { id: "github", label: "GitHub Releases", kind: "官方", downloadable: true },
];
const appUpdateState = {
  checking: false,
  downloading: false,
  downloadPercent: 0,
  activeCheckId: null,
  activeDownloadId: null,
  silentRequest: false,
  latest: null,
  downloadedReady: false,
  lastCheckedAt: 0,
  probes: {},
  probeCollapsed: false,
  selectedDownloadChannel: "",
};

function resetAppUpdateProbes() {
  appUpdateState.probes = {};
  for (const ch of APP_UPDATE_CHANNELS) {
    appUpdateState.probes[ch.id] = {
      channelId: ch.id,
      label: ch.label,
      kind: ch.kind,
      downloadable: ch.downloadable,
      state: "loading",
      versionCode: 0,
      versionName: "",
      elapsedMs: 0,
      error: "",
    };
  }
}

function getAppUpdateChannelLabel(channelId) {
  return APP_UPDATE_CHANNELS.find((c) => c.id === channelId)?.label || channelId || "加速通道";
}

function renderAppUpdateProbes() {
  if (!elements.appUpdateProbeList) return;
  elements.appUpdateProbeList.classList.toggle("hidden", appUpdateState.probeCollapsed);
  if (elements.appUpdateProbeChevron) {
    elements.appUpdateProbeChevron.textContent = appUpdateState.probeCollapsed ? "展开 ▾" : "收起 ▴";
  }
  if (elements.appUpdateProbeToggle) {
    elements.appUpdateProbeToggle.setAttribute("aria-expanded", String(!appUpdateState.probeCollapsed));
  }
  const latest = appUpdateState.latest;
  const hasUpdate = Boolean(latest?.ok && latest?.hasUpdate);
  const bestCode = Number(latest?.latestVersionCode || 0);
  const bestName = String(latest?.latestVersionName || "").trim();

  let okCount = 0;
  elements.appUpdateProbeList.innerHTML = APP_UPDATE_CHANNELS.map((ch) => {
    const p = appUpdateState.probes[ch.id] || { state: "loading" };
    const isOk = p.state === "ok";
    const isErr = p.state === "err";
    const isStale =
      isOk &&
      !appUpdateState.checking &&
      latest?.ok &&
      ((bestCode > 0 && Number(p.versionCode || 0) > 0 && Number(p.versionCode) < bestCode) ||
        (bestName && p.versionName && p.versionName !== bestName && !ch.downloadable));
    if (isOk) okCount += 1;

    const available = hasUpdate && ch.downloadable && isOk && !isStale && Boolean(latest.downloadRoutes?.[ch.id]) && !appUpdateState.checking;
    const canSelect = available && !appUpdateState.downloading && !appUpdateState.downloadedReady;
    const isSelected = available && appUpdateState.selectedDownloadChannel === ch.id;

    let dotClass = "is-loading";
    let rightHtml = `<span class="probe-muted">连接中…</span>`;
    if (isStale) {
      dotClass = "is-stale";
      rightHtml = `<span class="probe-muted">v${escapeHtml(p.versionName)}</span><span class="probe-muted">${p.elapsedMs}ms</span><span class="probe-tag is-stale">旧缓存</span>`;
    } else if (isOk) {
      dotClass = "is-ok";
      const verText = p.versionName ? `v${escapeHtml(p.versionName)}` : "已连通";
      const tailTag = isSelected
        ? `<span class="probe-tag is-winner">下载源 ✓</span>`
        : canSelect
          ? `<span class="probe-kind">点选</span>`
          : !ch.downloadable ? '<span class="probe-kind">仅查版本</span>' : !hasUpdate && latest?.winnerChannelId === ch.id
            ? `<span class="probe-tag is-winner">已采纳</span>`
            : "";
      rightHtml = `<span class="probe-ver">${verText}</span><span class="probe-muted">${p.elapsedMs}ms</span>${tailTag}`;
    } else if (isErr) {
      dotClass = "is-err";
      const tailTag = isSelected ? `<span class="probe-tag is-winner">下载源 ✓</span>` : "";
      rightHtml = `<span class="probe-tag is-fail">${escapeHtml(p.error || "不可达")}</span>${tailTag}`;
    }

    return `<div class="app-update-probe-row${isSelected ? " is-selected" : ""}${canSelect ? " is-selectable" : ""}" role="listitem" data-update-channel="${ch.id}"${canSelect ? ' tabindex="0"' : ""}>
      <div class="probe-left">
        <span class="probe-dot ${dotClass}" aria-hidden="true"></span>
        <span class="probe-name">${escapeHtml(ch.label)}</span>
        <span class="probe-kind">${escapeHtml(ch.kind)}</span>
      </div>
      <div class="probe-right">${rightHtml}</div>
    </div>`;
  }).join("");

  if (elements.appUpdateProbeSummary) {
    if (hasUpdate && appUpdateState.selectedDownloadChannel) {
      elements.appUpdateProbeSummary.textContent = `下载源：${getAppUpdateChannelLabel(appUpdateState.selectedDownloadChannel)} · ${okCount}/${APP_UPDATE_CHANNELS.length} 连通`;
    } else {
      elements.appUpdateProbeSummary.textContent = `${okCount} / ${APP_UPDATE_CHANNELS.length} 连通`;
    }
  }
}

// Use these three lines in the 3.1.2 release manifest as well, for older clients.
function appUpdateSummary(latest) {
  if (/^v?3\.1\.2$/.test(latest.latestVersionName)) return [
    "修复升级后好友课表、考试安排丢失及同步异常覆盖本地记录的问题。",
    "修复课程成绩刷新后消失、分项和四六级记录缺失，以及部分同步失败未提示的问题。",
    "修复学习计划缺课、修读状态和学分统计异常，减少教务异常时的重复请求。",
  ];
  return Array.isArray(latest.notes) && latest.notes.length
    ? latest.notes.slice(0, 3)
    : ["请查看该版本的发布说明。"];
}

function renderAppUpdateDialogState() {
  const latest = appUpdateState.latest;
  const checking = appUpdateState.checking;
  const hasUpdate = Boolean(latest?.ok && latest?.hasUpdate);
  const currentVer = latest?.currentVersionName || (elements.appUpdatePill?.textContent || "3.1.2").replace(/^v/i, "");

  if (elements.appUpdateVerCurrent) {
    elements.appUpdateVerCurrent.textContent = currentVer.startsWith("v") ? currentVer : `v${currentVer}`;
  }
  if (elements.appUpdateVerRemote) {
    elements.appUpdateVerRemote.textContent = checking
      ? "检测中…"
      : latest?.ok && latest?.latestVersionName
        ? `v${latest.latestVersionName}`
        : "—";
  }
  if (elements.appUpdateStatusPill) {
    elements.appUpdateStatusPill.classList.remove("is-ok", "is-err", "is-checking");
    if (checking) {
      elements.appUpdateStatusPill.classList.add("is-checking");
      elements.appUpdateStatusPill.textContent = "探测中…";
    } else if (hasUpdate) {
      elements.appUpdateStatusPill.textContent = "可更新";
    } else if (latest?.ok) {
      elements.appUpdateStatusPill.classList.add("is-ok");
      elements.appUpdateStatusPill.textContent = "已是最新 ✓";
    } else {
      elements.appUpdateStatusPill.classList.add("is-err");
      elements.appUpdateStatusPill.textContent = "网络异常";
    }
  }

  if (elements.appUpdateDialogKicker) {
    elements.appUpdateDialogKicker.textContent = checking
      ? "并发检测 6 个更新通道"
      : hasUpdate
        ? "发现新版本 · 展开多通道探测可切换下载源"
        : latest?.ok
          ? "多源并发复核完成"
          : "检测失败";
  }
  if (elements.appUpdateDialogTitle) {
    elements.appUpdateDialogTitle.textContent = checking
      ? "正在检查更新…"
      : hasUpdate
        ? latest.releaseTitle || `广工课表 v${latest.latestVersionName || ""}`
        : latest?.ok
          ? "当前已是最新版本"
          : "全部通道暂不可达";
  }
  if (elements.appUpdateDialogMeta) {
    const sizeText = hasUpdate && latest?.sizeBytes > 0 ? `安装包约 ${formatUpdateBytes(latest.sizeBytes)} · SHA-256 校验` : "";
    elements.appUpdateDialogMeta.textContent = sizeText;
    elements.appUpdateDialogMeta.classList.toggle("hidden", !sizeText);
  }
  if (elements.appUpdateNotesBox && elements.appUpdateNotesList) {
    if (!checking && hasUpdate) {
      const notes = appUpdateSummary(latest);
      const heading=elements.appUpdateNotesBox.querySelector?.("strong");
      if(heading)heading.textContent=/^v?3\.1\.2$/.test(latest.latestVersionName)?"本次修复":"本次更新";
      elements.appUpdateNotesList.innerHTML = notes.map((line) => `<li>${escapeHtml(line)}</li>`).join("");
      elements.appUpdateNotesBox.classList.remove("hidden");
    } else {
      elements.appUpdateNotesBox.classList.add("hidden");
    }
  }
  if (elements.appUpdateDialogError) {
    elements.appUpdateDialogError.textContent = !checking && latest && !latest.ok ? (latest.error || "无法连接更新服务") : "";
  }

  if (appUpdateState.downloading) {
    if (elements.appUpdateProgress) elements.appUpdateProgress.classList.remove("hidden");
    if (elements.appUpdateActions) elements.appUpdateActions.classList.add("hidden");
    if (elements.appUpdateBusyActions) elements.appUpdateBusyActions.classList.remove("hidden");
  } else {
    if (elements.appUpdateProgress) {
      elements.appUpdateProgress.classList.toggle("hidden", !appUpdateState.downloadedReady);
    }
    if (!appUpdateState.downloadedReady && elements.appUpdateProgressFill) {
      elements.appUpdateProgressFill.style.width = "0%";
    }
    if (elements.appUpdateActions) elements.appUpdateActions.classList.remove("hidden");
    if (elements.appUpdateBusyActions) elements.appUpdateBusyActions.classList.add("hidden");
    if (elements.appUpdateBrowserBtn) {
      elements.appUpdateBrowserBtn.textContent = checking
        ? "浏览器查看"
        : hasUpdate
          ? "浏览器下载"
          : "重新检测";
    }
    if (elements.appUpdateDownloadBtn) {
      const hasUrls = Array.isArray(latest?.downloadUrls) && latest.downloadUrls.length > 0;
      elements.appUpdateDownloadBtn.classList.remove("hidden");
      elements.appUpdateDownloadBtn.disabled = checking;
      if (checking) {
        elements.appUpdateDownloadBtn.textContent = "检测中…";
      } else if (hasUpdate && hasUrls) {
        elements.appUpdateDownloadBtn.textContent = appUpdateState.downloadedReady ? "立即安装" : "立即更新";
      } else if (latest?.ok) {
        elements.appUpdateDownloadBtn.textContent = "知道了";
      } else {
        elements.appUpdateDownloadBtn.textContent = "前往 GitHub";
      }
    }
  }
  renderAppUpdateProbes();
}

function formatUpdateBytes(bytes) {
  const n = Number(bytes || 0);
  if (!Number.isFinite(n) || n <= 0) return "0 KB";
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}

function setDockMineUpdateDot(visible) {
  if (!elements.dockMineDot) return;
  elements.dockMineDot.classList.toggle("hidden", !visible);
}

function renderAppUpdateCard() {
  const latest = appUpdateState.latest;
  const hasUpdate = Boolean(latest?.ok && latest?.hasUpdate);
  setDockMineUpdateDot(hasUpdate);
  if (elements.appUpdateCheckBtn) {
    elements.appUpdateCheckBtn.disabled = appUpdateState.checking;
    elements.appUpdateCheckBtn.textContent = appUpdateState.downloading
      ? `下载中 ${appUpdateState.downloadPercent}%`
      : appUpdateState.checking
        ? "检查中…"
        : hasUpdate
          ? "查看更新"
          : "检查更新";
  }
  if (elements.appUpdatePill) {
    elements.appUpdatePill.classList.toggle("is-update-available", hasUpdate || appUpdateState.downloading);
    elements.appUpdatePill.classList.toggle(
      "is-update-latest",
      Boolean(latest?.ok && !latest?.hasUpdate && !appUpdateState.downloading),
    );
    if (appUpdateState.downloading) {
      elements.appUpdatePill.textContent = `下载中 ${appUpdateState.downloadPercent}%`;
    } else if (appUpdateState.checking) {
      elements.appUpdatePill.textContent = "检测中";
    } else if (hasUpdate) {
      elements.appUpdatePill.textContent = `发现 v${latest.latestVersionName}`;
    } else if (latest?.ok) {
      elements.appUpdatePill.textContent = "已是最新";
    }
  }
  if (elements.appUpdateSub) {
    if (appUpdateState.downloading) {
      elements.appUpdateSub.textContent =
        `正在后台下载 v${latest?.latestVersionName || ""}（${appUpdateState.downloadPercent}%），点击可查看进度或取消`;
    } else if (appUpdateState.checking) {
      elements.appUpdateSub.textContent = "正在通过国内 CDN / GitHub 通道检查更新…";
    } else if (hasUpdate) {
      elements.appUpdateSub.textContent =
        `检测到新版本 v${latest.latestVersionName}（来源：${latest.source || "在线通道"}），点击一键下载安装`;
    } else if (latest?.ok) {
      elements.appUpdateSub.textContent =
        `当前 v${latest.currentVersionName || "最新"} 已是最新版本（来源：${latest.source || "在线通道"}）`;
    } else if (latest?.error) {
      elements.appUpdateSub.textContent = latest.error;
    }
  }
}

function openAppUpdateDialog(info) {
  if (!elements.appUpdateDialog) return;
  if (info && Array.isArray(info.probes) && info.probes.length) {
    for (const p of info.probes) {
      if (!p?.channelId) continue;
      appUpdateState.probes[p.channelId] = {
        channelId: p.channelId,
        label: p.label || getAppUpdateChannelLabel(p.channelId),
        kind: p.kind || "",
        downloadable: Boolean(p.downloadable),
        state: p.ok ? "ok" : "err",
        versionCode: Number(p.versionCode || 0),
        versionName: String(p.versionName || ""),
        elapsedMs: Number(p.elapsedMs || 0),
        error: String(p.error || ""),
      };
    }
  }
  if (info?.recommendedDownloadChannel && !appUpdateState.selectedDownloadChannel) {
    appUpdateState.selectedDownloadChannel = info.recommendedDownloadChannel;
  }
  appUpdateState.probeCollapsed = Boolean(info?.ok && info.hasUpdate);
  renderAppUpdateDialogState();
  openDialog(elements.appUpdateDialog);
}

function cancelAppUpdateDownloadIfBusy() {
  if (!appUpdateState.downloading) return;
  appUpdateState.downloading = false;
  appUpdateState.downloadPercent = 0;
  appUpdateState.activeDownloadId = null;
  window.GDUTSchedule?.cancelAppUpdateDownload?.();
  if (elements.appUpdateProgress) elements.appUpdateProgress.classList.add("hidden");
  if (elements.appUpdateActions) elements.appUpdateActions.classList.remove("hidden");
  if (elements.appUpdateBusyActions) elements.appUpdateBusyActions.classList.add("hidden");
  renderAppUpdateCard();
}

function requestAppUpdateCheck({ silent = false, force = false } = {}) {
  const api = window.GDUTSchedule;
  if (!api?.checkAppUpdate) {
    if (!silent) toast("检查更新仅在 Android App 内可用");
    return;
  }
  if (appUpdateState.downloading && appUpdateState.latest) {
    if (!silent) openAppUpdateDialog(appUpdateState.latest);
    return;
  }
  if (appUpdateState.checking) {
    if (!silent) {
      appUpdateState.silentRequest = false;
      openAppUpdateDialog(appUpdateState.latest);
    }
    return;
  }
  if (!silent && !force && appUpdateState.latest?.ok && appUpdateState.latest?.hasUpdate) {
    openAppUpdateDialog(appUpdateState.latest);
    if (Date.now() - (appUpdateState.lastCheckedAt || 0) > 120_000) {
      window.setTimeout(() => requestAppUpdateCheck({ silent: true, force: true }), 120);
    }
    return;
  }

  const requestId = `upd-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  appUpdateState.checking = true;
  appUpdateState.activeCheckId = requestId;
  appUpdateState.silentRequest = Boolean(silent);
  resetAppUpdateProbes();
  renderAppUpdateCard();
  if (!silent) {
    openAppUpdateDialog(null);
  }
  try {
    api.checkAppUpdate(requestId);
  } catch {
    appUpdateState.checking = false;
    appUpdateState.activeCheckId = null;
    renderAppUpdateCard();
    if (!silent) {
      renderAppUpdateDialogState();
      toast("无法发起更新检测，请稍后重试");
    }
  }
}

function buildOrderedUpdateDownloadUrls(latest) {
  const baseUrls = Array.isArray(latest?.downloadUrls) ? latest.downloadUrls : [];
  const routes = latest?.downloadRoutes && typeof latest.downloadRoutes === "object" ? latest.downloadRoutes : {};
  const chosenId = appUpdateState.selectedDownloadChannel || latest?.recommendedDownloadChannel || "";
  const ordered = [];
  const pushUnique = (u) => {
    const val = String(u || "").trim();
    if (val.startsWith("https://") && !ordered.includes(val)) ordered.push(val);
  };
  if (chosenId && routes[chosenId]) {
    pushUnique(routes[chosenId]);
  }
  // Prefer other online downloadable channels sorted by latency as fallbacks
  const fallbackOnline = APP_UPDATE_CHANNELS.filter(
    (c) => c.downloadable && c.id !== chosenId && appUpdateState.probes[c.id]?.state === "ok" && routes[c.id],
  ).sort((a, b) => (appUpdateState.probes[a.id]?.elapsedMs || 99999) - (appUpdateState.probes[b.id]?.elapsedMs || 99999));
  for (const ch of fallbackOnline) {
    pushUnique(routes[ch.id]);
  }
  for (const u of baseUrls) {
    pushUnique(u);
  }
  return ordered;
}

function startAppUpdateDownload() {
  const latest = appUpdateState.latest;
  const api = window.GDUTSchedule;
  if (appUpdateState.checking) return;
  if (!latest?.ok) {
    openUpdateReleaseInBrowser();
    return;
  }
  if (!latest.hasUpdate) {
    closeDialog(elements.appUpdateDialog);
    return;
  }
  if (!api?.downloadAppUpdate) return;
  if (appUpdateState.downloadedReady && api.installPendingAppUpdate) {
    api.installPendingAppUpdate();
    return;
  }
  const urls = buildOrderedUpdateDownloadUrls(latest);
  if (!urls.length) {
    openUpdateReleaseInBrowser();
    return;
  }
  const chosenLabel = getAppUpdateChannelLabel(
    appUpdateState.selectedDownloadChannel || latest.recommendedDownloadChannel,
  );

  const requestId = `upd-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  appUpdateState.downloading = true;
  appUpdateState.downloadPercent = 0;
  appUpdateState.downloadedReady = false;
  appUpdateState.activeDownloadId = requestId;
  renderAppUpdateCard();
  if (elements.appUpdateDialogError) elements.appUpdateDialogError.textContent = "";
  if (elements.appUpdateProgress) elements.appUpdateProgress.classList.remove("hidden");
  if (elements.appUpdateActions) elements.appUpdateActions.classList.add("hidden");
  if (elements.appUpdateBusyActions) elements.appUpdateBusyActions.classList.remove("hidden");
  if (elements.appUpdateProgressStatus) {
    elements.appUpdateProgressStatus.textContent = `正在通过 ${chosenLabel} 下载…`;
  }
  if (elements.appUpdateProgressPct) elements.appUpdateProgressPct.textContent = "0%";
  if (elements.appUpdateProgressFill) elements.appUpdateProgressFill.style.width = "0%";
  if (elements.appUpdateProgressBytes) {
    elements.appUpdateProgressBytes.textContent =
      latest.sizeBytes > 0 ? `0 KB / ${formatUpdateBytes(latest.sizeBytes)}` : "0 KB";
  }
  if (elements.appUpdateProgressVerify) {
    elements.appUpdateProgressVerify.textContent = latest.sha256
      ? "完成后将自动校验 SHA-256"
      : "正在下载安装包";
  }
  try {
    api.downloadAppUpdate(requestId, JSON.stringify(urls), latest.sha256 || "");
  } catch {
    cancelAppUpdateDownloadIfBusy();
    if (elements.appUpdateDialogError) {
      elements.appUpdateDialogError.textContent = "无法启动下载，请点击「浏览器下载」。";
    }
  }
}

function openUpdateReleaseInBrowser() {
  const url =
    appUpdateState.latest?.releaseUrl ||
    "https://github.com/Qiudoumd/gdut-schedule/releases/latest";
  if (window.GDUTSchedule?.openExternalUrl) {
    window.GDUTSchedule.openExternalUrl(url);
  } else {
    window.open(url, "_blank", "noopener");
  }
}

function handleAppUpdateNativeEvent(event) {
  const detail = event?.detail;
  if (!detail || typeof detail !== "object") return;
  const action = detail.action;

  if (action === "probe") {
    if (!appUpdateState.checking || detail.requestId !== appUpdateState.activeCheckId) {
      return;
    }
    const chId = String(detail.channelId || "");
    if (chId) {
      appUpdateState.probes[chId] = {
        channelId: chId,
        label: detail.label || getAppUpdateChannelLabel(chId),
        kind: detail.kind || "",
        downloadable: Boolean(detail.downloadable),
        state: detail.ok ? "ok" : "err",
        versionCode: Number(detail.versionCode || 0),
        versionName: String(detail.versionName || ""),
        elapsedMs: Number(detail.elapsedMs || 0),
        error: String(detail.error || ""),
      };
      if (!elements.appUpdateDialog?.classList.contains("hidden")) {
        renderAppUpdateProbes();
      }
    }
    return;
  }

  if (action === "check") {
    if (appUpdateState.activeCheckId && detail.requestId && detail.requestId !== appUpdateState.activeCheckId) {
      return;
    }
    const wasSilent = appUpdateState.silentRequest;
    appUpdateState.checking = false;
    appUpdateState.activeCheckId = null;
    appUpdateState.silentRequest = false;
    appUpdateState.latest = detail;
    appUpdateState.probeCollapsed = Boolean(detail.ok && detail.hasUpdate);
    if (Array.isArray(detail.probes)) {
      for (const p of detail.probes) {
        if (!p?.channelId) continue;
        appUpdateState.probes[p.channelId] = {
          channelId: p.channelId,
          label: p.label || getAppUpdateChannelLabel(p.channelId),
          kind: p.kind || "",
          downloadable: Boolean(p.downloadable),
          state: p.ok ? "ok" : "err",
          versionCode: Number(p.versionCode || 0),
          versionName: String(p.versionName || ""),
          elapsedMs: Number(p.elapsedMs || 0),
          error: String(p.error || ""),
        };
      }
    }
    appUpdateState.selectedDownloadChannel = detail.recommendedDownloadChannel || "";
    if (detail.ok) {
      appUpdateState.lastCheckedAt = Date.now();
      safeStorageSet(
        APP_UPDATE_STORAGE_KEY,
        JSON.stringify({ checkedAt: appUpdateState.lastCheckedAt, hasUpdate: Boolean(detail.hasUpdate) }),
      );
    }
    renderAppUpdateCard();
    if (!elements.appUpdateDialog?.classList.contains("hidden")) {
      renderAppUpdateDialogState();
    } else if (!wasSilent) {
      openAppUpdateDialog(detail);
    }
    return;
  }

  if (action === "progress") {
    if (!appUpdateState.downloading || detail.requestId !== appUpdateState.activeDownloadId) return;
    const pct = Math.max(0, Math.min(100, Number(detail.percent || 0)));
    appUpdateState.downloadPercent = pct;
    renderAppUpdateCard();
    if (elements.appUpdateProgressStatus && detail.statusText) {
      elements.appUpdateProgressStatus.textContent = detail.statusText;
    }
    if (elements.appUpdateProgressPct) {
      elements.appUpdateProgressPct.textContent = `${pct}%`;
    }
    if (elements.appUpdateProgressFill) {
      elements.appUpdateProgressFill.style.width = `${pct}%`;
    }
    if (elements.appUpdateProgressBytes) {
      const dl = formatUpdateBytes(detail.downloadedBytes);
      const total = detail.totalBytes > 0
        ? formatUpdateBytes(detail.totalBytes)
        : appUpdateState.latest?.sizeBytes > 0
          ? formatUpdateBytes(appUpdateState.latest.sizeBytes)
          : "";
      elements.appUpdateProgressBytes.textContent = total ? `${dl} / ${total}` : dl;
    }
    return;
  }

  if (action === "install") {
    if (detail.installState === "launched") {
      if (elements.appUpdateProgressStatus) {
        elements.appUpdateProgressStatus.textContent = "已调起系统安装器";
      }
      if (elements.appUpdateDownloadBtn) {
        elements.appUpdateDownloadBtn.textContent = "重新调起安装";
      }
      if (elements.appUpdateDialogError) {
        elements.appUpdateDialogError.textContent = "";
      }
    } else if (detail.installState === "need_install_permission") {
      if (elements.appUpdateProgressStatus) {
        elements.appUpdateProgressStatus.textContent = "请在系统设置允许安装应用，返回后将自动继续";
      }
      if (elements.appUpdateDownloadBtn) {
        elements.appUpdateDownloadBtn.textContent = "继续安装";
      }
    } else if (detail.installState === "missing_file") {
      appUpdateState.downloadedReady = false;
      if (elements.appUpdateDownloadBtn) {
        elements.appUpdateDownloadBtn.textContent = "重新下载更新";
      }
    }
    return;
  }

  if (action === "download") {
    if (appUpdateState.activeDownloadId && detail.requestId && detail.requestId !== appUpdateState.activeDownloadId) {
      return;
    }
    appUpdateState.downloading = false;
    appUpdateState.downloadPercent = detail.ok ? 100 : 0;
    appUpdateState.activeDownloadId = null;
    renderAppUpdateCard();
    if (elements.appUpdateBusyActions) elements.appUpdateBusyActions.classList.add("hidden");
    if (elements.appUpdateActions) elements.appUpdateActions.classList.remove("hidden");

    if (detail.cancelled) {
      if (elements.appUpdateProgress) elements.appUpdateProgress.classList.add("hidden");
      return;
    }
    if (detail.ok) {
      appUpdateState.downloadedReady = true;
      if (elements.appUpdateProgressFill) elements.appUpdateProgressFill.style.width = "100%";
      if (elements.appUpdateProgressPct) elements.appUpdateProgressPct.textContent = "100%";
      if (elements.appUpdateProgressVerify) {
        elements.appUpdateProgressVerify.textContent = detail.sha256Verified
          ? "SHA-256 校验通过 ✓"
          : "下载完成（系统安装时将校验签名）";
      }
      if (detail.installState === "need_install_permission") {
        if (elements.appUpdateProgressStatus) {
          elements.appUpdateProgressStatus.textContent = "请在系统设置允许安装应用，返回后将自动继续";
        }
        if (elements.appUpdateDownloadBtn) {
          elements.appUpdateDownloadBtn.textContent = "继续安装";
        }
        toast("请先开启「允许安装未知应用」，返回后自动安装");
      } else if (detail.installState === "launched") {
        if (elements.appUpdateProgressStatus) {
          elements.appUpdateProgressStatus.textContent = "已调起系统安装器";
        }
        if (elements.appUpdateDownloadBtn) {
          elements.appUpdateDownloadBtn.textContent = "重新调起安装";
        }
      } else if (detail.installState === "ready_background") {
        if (elements.appUpdateProgressStatus) {
          elements.appUpdateProgressStatus.textContent = "更新已下载完成，点击立即安装";
        }
        if (elements.appUpdateDownloadBtn) {
          elements.appUpdateDownloadBtn.textContent = "立即安装";
        }
      } else {
        if (elements.appUpdateDialogError) {
          elements.appUpdateDialogError.textContent = "安装包已就绪，但未能自动调起安装器，请点「重新调起安装」或使用浏览器下载。";
        }
        if (elements.appUpdateDownloadBtn) {
          elements.appUpdateDownloadBtn.textContent = "重新调起安装";
        }
      }
      return;
    }

    if (elements.appUpdateProgress) elements.appUpdateProgress.classList.add("hidden");
    const errMsg = detail.error || "下载失败，请点击「浏览器下载」手动安装。";
    if (elements.appUpdateDialogError) {
      elements.appUpdateDialogError.textContent = errMsg;
    }
    if (elements.appUpdateDialog?.classList.contains("hidden")) {
      toast(errMsg);
    }
  }
}

function initAppUpdateChecker() {
  window.addEventListener("gdut-app-update", handleAppUpdateNativeEvent);
  elements.appUpdateCheckBtn?.addEventListener("click", () => {
    requestAppUpdateCheck({ silent: false });
  });
  elements.closeAppUpdateDialog?.addEventListener("click", () => {
    const busy = appUpdateState.downloading;
    closeDialog(elements.appUpdateDialog);
    if (busy) toast("已转入后台下载更新，可在通知栏查看进度");
  });
  elements.appUpdateDialog?.addEventListener("click", (event) => {
    if (event.target === elements.appUpdateDialog) {
      const busy = appUpdateState.downloading;
      closeDialog(elements.appUpdateDialog);
      if (busy) toast("已转入后台下载更新，可在通知栏查看进度");
    }
  });
  elements.appUpdateDownloadBtn?.addEventListener("click", startAppUpdateDownload);
  elements.appUpdateCancelBtn?.addEventListener("click", cancelAppUpdateDownloadIfBusy);
  elements.appUpdateBrowserBtn?.addEventListener("click", () => {
    const latest = appUpdateState.latest;
    if (!appUpdateState.checking && (!latest?.ok || !latest?.hasUpdate)) {
      requestAppUpdateCheck({ silent: false, force: true });
      return;
    }
    openUpdateReleaseInBrowser();
  });
  elements.appUpdateProbeToggle?.addEventListener("click", () => {
    appUpdateState.probeCollapsed = !appUpdateState.probeCollapsed;
    renderAppUpdateProbes();
  });
  elements.appUpdateProbeList?.addEventListener("click", (event) => {
    const row = event.target.closest(".app-update-probe-row");
    if (!row) return;
    const chId = row.dataset.updateChannel || "";
    if (!chId) return;
    if (appUpdateState.checking) return toast("正在检查更新，请稍候");
    if (!APP_UPDATE_CHANNELS.find(c=>c.id===chId)?.downloadable) return toast("此通道仅查询版本，不提供安装包");
    if (!appUpdateState.latest?.ok) return toast("请先重新检查更新");
    if (!appUpdateState.latest.hasUpdate) return toast("暂无新版本，无需选择下载源");
    if (appUpdateState.downloading || appUpdateState.downloadedReady) return toast("下载已开始，无法切换下载源");
    if (!row.classList.contains("is-selectable")) return toast("此线路暂无可用的新版本，请选择其他线路");
    appUpdateState.selectedDownloadChannel = chId;
    renderAppUpdateProbes();
    toast(`已切换下载源：${getAppUpdateChannelLabel(chId)}`);
  });

  if (!window.GDUTSchedule?.checkAppUpdate) return;
  // Always perform a quiet background check once on every app launch (after first paint settles).
  window.setTimeout(() => {
    requestAppUpdateCheck({ silent: true });
  }, 4000);
}

let pendingParsedBackup = null;
let pendingBackupExportRequestId = "";
let pendingBackupImportRequestId = "";

function loadAutomationSettings() {
  try {
    const raw = JSON.parse(localStorage.getItem(AUTOMATION_STORAGE_KEY) || "null");
    state.automationSettings = {
      wearable: {
        enabled: Boolean(raw?.wearable?.enabled),
        courses: raw?.wearable?.courses !== false,
        exams: raw?.wearable?.exams !== false,
        tasks: raw?.wearable?.tasks !== false,
      },
      dnd: {
        enabled: Boolean(raw?.dnd?.enabled),
        includeExams: raw?.dnd?.includeExams !== false,
        leadMinutes: Number(raw?.dnd?.leadMinutes) >= 5 ? 5 : 1,
        granted: false,
      },
    };
  } catch {
    state.automationSettings = {
      wearable: { ...DEFAULT_AUTOMATION_SETTINGS.wearable },
      dnd: { ...DEFAULT_AUTOMATION_SETTINGS.dnd },
    };
  }
}

function saveAutomationSettings() {
  try {
    localStorage.setItem(
      AUTOMATION_STORAGE_KEY,
      JSON.stringify({
        wearable: state.automationSettings.wearable,
        dnd: {
          enabled: state.automationSettings.dnd.enabled,
          includeExams: state.automationSettings.dnd.includeExams,
          leadMinutes: state.automationSettings.dnd.leadMinutes,
        },
      }),
    );
  } catch {
    // Ignore storage quota errors.
  }
}

let lastAutoDndPayloadJson = "";

function syncAutoDndSchedule() {
  const api = window.GDUTSchedule;
  if (!api?.syncAutoDndWindows) return;
  try {
    const dnd = state.automationSettings?.dnd || DEFAULT_AUTOMATION_SETTINGS.dnd;
    if (!dnd.enabled) {
      if (lastAutoDndPayloadJson === "[]") return;
      lastAutoDndPayloadJson = "[]";
      api.syncAutoDndWindows("[]");
      return;
    }
    if (dnd.includeExams !== false) {
      loadExamState();
    }
    const windows = buildAutoDndWindows({
      courses: state.courses,
      anchor: state.anchor,
      exams: state.exams,
      now: new Date(),
      daysAhead: 150,
      includeExams: dnd.includeExams !== false,
    });
    const payload = JSON.stringify(windows);
    if (payload === lastAutoDndPayloadJson) return;
    lastAutoDndPayloadJson = payload;
    api.syncAutoDndWindows(payload);
  } catch {
    // Ignore non-native shells.
  }
}

function syncMineDataSummary() {
  loadExamState();
  loadGradeState();
  ensureTasksLoaded();
  const courseCount = state.courses?.length || 0;
  const scheduleItemCount = (state.exams?.length || 0) + (state.tasks?.length || 0);
  const gradeCount = state.grades?.length || 0;
  if (elements.backupStatCourses) {
    elements.backupStatCourses.textContent = `${courseCount} 门`;
  }
  if (elements.backupStatTasks) {
    elements.backupStatTasks.textContent = `${scheduleItemCount} 项`;
  }
  if (elements.backupStatExams) {
    elements.backupStatExams.textContent = `${gradeCount} 门`;
  }
  if (elements.mineDataSummary) {
    elements.mineDataSummary.textContent =
      `${courseCount} 门课 · ${scheduleItemCount} 项日程 · ${gradeCount} 门成绩`;
  }
  if (elements.mineThemeSummary && elements.themeStatus) {
    elements.mineThemeSummary.textContent = `当前：${elements.themeStatus.textContent || "跟随系统"}`;
  }
  if (elements.mineCalendarSummary && elements.calendarSyncStatus) {
    elements.mineCalendarSummary.textContent =
      elements.calendarSyncStatus.textContent || "未同步 · 支持课程、考试与待办 DDL";
  }
}

function renderAutomationUI() {
  const wearable = state.automationSettings.wearable;
  const dnd = state.automationSettings.dnd;
  const hasNative = Boolean(window.GDUTSchedule?.getAutomationStatus);

  if (elements.wearableBadge) {
    elements.wearableBadge.textContent = wearable.enabled ? "已开启" : "未开启";
    elements.wearableBadge.classList.toggle("ready", wearable.enabled);
  }
  if (elements.wearableToggle) {
    elements.wearableToggle.classList.toggle("is-on", wearable.enabled);
    elements.wearableToggle.setAttribute("aria-checked", wearable.enabled ? "true" : "false");
  }
  const syncChip = (el, active) => {
    if (!el) return;
    el.classList.toggle("is-selected", active);
    el.setAttribute("aria-pressed", active ? "true" : "false");
  };
  syncChip(elements.wearableOptCourses, wearable.courses);
  syncChip(elements.wearableOptExams, wearable.exams);
  syncChip(elements.wearableOptTasks, wearable.tasks);

  const dndGranted = hasNative ? Boolean(dnd.granted) : true;
  if (elements.dndBadge) {
    elements.dndBadge.textContent = !dndGranted
      ? "待授权"
      : dnd.enabled
        ? "已开启"
        : "已就绪";
    elements.dndBadge.classList.toggle("ready", dndGranted && dnd.enabled);
  }
  if (elements.dndPermBox) {
    elements.dndPermBox.classList.toggle("is-granted", dndGranted);
  }
  if (elements.dndPermText) {
    elements.dndPermText.textContent = dndGranted
      ? "已获得系统「勿扰模式」控制权限"
      : "需要授予「勿扰模式访问权限」才能自动切换";
  }
  if (elements.dndPermBtn) {
    elements.dndPermBtn.classList.toggle("hidden", dndGranted);
  }
  if (elements.dndToggle) {
    const active = dndGranted && dnd.enabled;
    elements.dndToggle.classList.toggle("is-on", active);
    elements.dndToggle.setAttribute("aria-checked", active ? "true" : "false");
  }
  if (elements.dndSwitchSub) {
    elements.dndSwitchSub.textContent = `课前 ${dnd.leadMinutes >= 5 ? 5 : 1} 分钟开启，下课自动恢复`;
  }
  syncChip(elements.dndOptExams, dnd.includeExams !== false);
  syncChip(elements.dndOptLead5, dnd.leadMinutes >= 5);

  if (elements.mineWearableSummary) {
    if (wearable.enabled) {
      const types = [
        wearable.courses !== false ? "上课" : "",
        wearable.exams !== false ? "考试" : "",
        wearable.tasks !== false ? "DDL" : "",
      ].filter(Boolean);
      elements.mineWearableSummary.textContent = types.length
        ? `已开启 · 同步${types.join("/")}到手表或手环`
        : "已开启 · 暂未勾选转发提醒类型";
    } else {
      elements.mineWearableSummary.textContent = "未开启 · 适配手环与运动健康类穿戴设备";
    }
  }
  if (elements.mineDndSummary) {
    const lead = dnd.leadMinutes >= 5 ? 5 : 1;
    elements.mineDndSummary.textContent = !dndGranted
      ? "待授权 · 授权后支持自动或单节勿扰"
      : dnd.enabled
        ? `全局已开启 · 课前 ${lead} 分钟自动静音，下课恢复`
        : "全局未开启 · 提醒消息提供「本节勿扰」按钮";
  }
  if (elements.dndSingleTip) {
    elements.dndSingleTip.textContent =
      dndGranted && dnd.enabled
        ? "已开启全局上课自动勿扰，上课提醒消息中的「本节勿扰」快捷按钮将自动隐藏，避免重复操作。"
        : "全局自动勿扰关闭时，每条上课提醒通知会附带「本节勿扰」按钮，点击后仅对本节课开启勿扰并在下课铃后自动恢复。";
  }
}

function refreshNativeAutomationStatus({ pushLocalIfEmpty = true } = {}) {
  const api = window.GDUTSchedule;
  if (!api?.getAutomationStatus) {
    renderAutomationUI();
    return;
  }
  try {
    const raw = JSON.parse(api.getAutomationStatus() || "{}");
    const nativeWear = raw?.wearable || {};
    const nativeDnd = raw?.dnd || {};
    state.automationSettings.dnd.granted = Boolean(nativeDnd.granted);
    if (pushLocalIfEmpty) {
      api.setWearableConfig?.(JSON.stringify(state.automationSettings.wearable));
      api.setAutoDndConfig?.(JSON.stringify(state.automationSettings.dnd));
    } else if (typeof nativeWear.enabled === "boolean") {
      state.automationSettings.wearable.enabled = Boolean(nativeWear.enabled);
    }
  } catch {
    // Ignore malformed native status.
  }
  renderAutomationUI();
}

function openBackupImportConfirm(parsed, { source = "file" } = {}) {
  pendingParsedBackup = parsed;
  if (elements.backupImportDialogTitle) {
    elements.backupImportDialogTitle.textContent = "确认导入备份恢复？";
  }
  elements.backupSourcesPanel?.classList.add("hidden");
  elements.backupConfirmPanel?.classList.remove("hidden");
  if (elements.backupImportMeta) {
    const exportedText = parsed.exportedAt
      ? new Date(parsed.exportedAt).toLocaleString("zh-CN")
      : "未知时间";
    elements.backupImportMeta.textContent =
      source === "clipboard"
        ? `检测到剪贴板中的广工课表备份（导出于 ${exportedText}），是否立即导入恢复？`
        : source === "download"
          ? `检测到手机 Download 目录中的备份（导出于 ${exportedText}），确认恢复将覆盖本地设置：`
          : `检测到有效的广工课表备份文件（导出于 ${exportedText}），确认恢复将覆盖本地个人设置并重新安排提醒：`;
  }
  if (elements.backupImportSummary) {
    const s = parsed.summary;
    elements.backupImportSummary.innerHTML = [
      `• 课程数据：${s.schoolCourseCount} 条学校排课 · ${s.customCourseCount} 门自定义课（隐藏 ${s.hiddenCourseCount} 条）`,
      `• 日程与考试：${s.examCount} 场考试 · ${s.taskCount} 项 DDL（${s.pendingTaskCount} 项待办）`,
      `• 成绩记录：${s.gradeCount} 门课程成绩`,
      "• 提醒节奏、穿戴转发、上课自动勿扰与外观偏好",
    ].join("<br>");
  }
  if (elements.backupImportPickFile) {
    elements.backupImportPickFile.classList.toggle("hidden", source !== "clipboard");
  }
  openDialog(elements.backupImportDialog);
}

function readClipboardBackupCandidate() {
  const raw = window.GDUTSchedule?.readClipboardText?.();
  if (!raw || !raw.includes("gdut-schedule")) return null;
  try {
    return parseBackupPayload(raw);
  } catch {
    return null;
  }
}

function readDownloadBackupEntries() {
  try {
    const raw = window.GDUTSchedule?.listDownloadBackups?.();
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function refreshBackupAutoBanner() {
  if (!elements.backupAutoBanner) return;
  const dlEntries = readDownloadBackupEntries();
  if (!dlEntries.length) {
    elements.backupAutoBanner.classList.add("hidden");
    return;
  }
  if (elements.backupAutoBannerText) {
    elements.backupAutoBannerText.textContent =
      dlEntries.length > 1
        ? `已在 Download 目录发现 ${dlEntries.length} 个备份文件（最新：${dlEntries[0].name}）`
        : `已在 Download 目录发现 ${dlEntries[0].name}`;
  }
  elements.backupAutoBanner.classList.remove("hidden");
}

function openBackupSourcesModal() {
  pendingParsedBackup = null;
  if (elements.backupImportDialogTitle) {
    elements.backupImportDialogTitle.textContent = "选择备份恢复来源";
  }
  elements.backupSourcesPanel?.classList.remove("hidden");
  elements.backupConfirmPanel?.classList.add("hidden");
  if (elements.backupManualText) elements.backupManualText.value = "";

  const clipCandidate = readClipboardBackupCandidate();
  if (elements.backupSourceClip) {
    if (clipCandidate) {
      const s = clipCandidate.summary;
      elements.backupSourceClip.innerHTML = `
        <div class="backup-source-copy">
          <strong>📋 剪贴板已检测到备份</strong>
          <span>${s.courseCount} 门课 · ${s.examCount + s.taskCount} 项日程 · ${s.gradeCount} 门成绩</span>
        </div>
        <button id="backup-clip-preview-btn" class="backup-auto-btn" type="button">一键恢复</button>
      `;
      elements.backupSourceClip.classList.remove("hidden");
      elements.backupSourceClip
        .querySelector("#backup-clip-preview-btn")
        ?.addEventListener("click", () => {
          openBackupImportConfirm(clipCandidate, { source: "clipboard" });
        });
    } else {
      elements.backupSourceClip.classList.add("hidden");
      elements.backupSourceClip.innerHTML = "";
    }
  }

  const dlEntries = readDownloadBackupEntries();
  if (elements.backupSourceDownloads) {
    if (dlEntries.length) {
      elements.backupSourceDownloads.innerHTML = dlEntries
        .map((entry, idx) => {
          const dateLabel = entry.modifiedAt
            ? new Date(entry.modifiedAt).toLocaleString("zh-CN")
            : "手机 Download 目录";
          return `<div class="backup-source-card">
            <div class="backup-source-copy">
              <strong>📁 ${escapeHtml(entry.name)}</strong>
              <span>${escapeHtml(dateLabel)}</span>
            </div>
            <button class="quiet-button backup-dl-btn" type="button" data-dl-idx="${idx}">导入</button>
          </div>`;
        })
        .join("");
      elements.backupSourceDownloads.querySelectorAll("[data-dl-idx]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const item = dlEntries[Number(btn.dataset.dlIdx)];
          if (!item?.uri || !window.GDUTSchedule?.readDownloadBackup) return;
          pendingBackupImportRequestId = `backup-${Date.now()}`;
          const ok = window.GDUTSchedule.readDownloadBackup(item.uri, pendingBackupImportRequestId);
          if (!ok) {
            pendingBackupImportRequestId = "";
            toast("读取下载目录备份失败");
          }
        });
      });
    } else {
      elements.backupSourceDownloads.innerHTML = "";
    }
  }

  openDialog(elements.backupImportDialog);
}

function openBackupFilePicker() {
  if (window.GDUTSchedule?.importBackupFile) {
    pendingBackupImportRequestId = `backup-${Date.now()}`;
    const ok = window.GDUTSchedule.importBackupFile(pendingBackupImportRequestId);
    if (!ok) {
      pendingBackupImportRequestId = "";
      toast("无法打开文件选择器");
    }
    return;
  }
  if (elements.backupFileInput) {
    elements.backupFileInput.value = "";
    elements.backupFileInput.click();
  }
}

function buildCurrentBackupJson() {
  loadExamState();
  loadGradeState();
  ensureTasksLoaded();
  const rawMonday = state.anchor?.monday;
  const anchorMonday =
    rawMonday instanceof Date
      ? rawMonday
      : rawMonday
        ? new Date(rawMonday)
        : null;
  const payload = buildBackupPayload({
    semester: state.semester || SEMESTER,
    rawSchoolCourses: serializeCourses(state.schoolCourses),
    anchor:
      anchorMonday && !Number.isNaN(anchorMonday.getTime())
        ? { week: state.anchor.week, monday: localDateKey(anchorMonday) }
        : null,
    fetchedAt: state.fetchedAt,
    customCourseRules: state.customCourseRules,
    hiddenSchoolCourses: state.hiddenSchoolCourses,
    officialExams: state.officialExams,
    customExams: state.customExams,
    examFetchedAt: state.examFetchedAt,
    tasks: state.tasks,
    grades: state.grades,
    gradeFetchedAt: state.gradeFetchedAt,
    reminderSettings: state.reminderSettings,
    automationSettings: {
      wearable: state.automationSettings.wearable,
      dnd: {
        enabled: state.automationSettings.dnd.enabled,
        includeExams: state.automationSettings.dnd.includeExams,
        leadMinutes: state.automationSettings.dnd.leadMinutes,
      },
    },
    courseNotes: state.courseNotes || {},
    themeMode: state.themeMode,
    weekendMode: state.weekendMode,
  });
  return JSON.stringify(payload, null, 2);
}

function handleParsedBackupText(rawText) {
  try {
    const parsed = parseBackupPayload(rawText);
    openBackupImportConfirm(parsed, { source: "file" });
  } catch (error) {
    toast(error?.message || "备份文件格式无效");
  }
}

// Private WebView storage. One transaction rotates a profile's recovery points.
const copyPreference="gdut-daily-copies";
const copyScope=()=>localStorage.getItem(profileKey)||(localStorage.getItem("gdut-copies-scope")||"device");
let copySerial=0;
function parseLocalCopy(data){
 return parseBackupPayload(JSON.stringify(data),{localRecovery:true});
}
function editCopies(scope,change,limit=7){
 return new Promise((resolve,reject)=>{
  const open=indexedDB.open("gdut-local-recovery",1);
  open.onupgradeneeded=()=>open.result.createObjectStore("profiles");
  open.onerror=()=>reject(open.error);
  open.onsuccess=()=>{
   const db=open.result,tx=db.transaction("profiles","readwrite"),store=tx.objectStore("profiles");
   let entries=[];
   tx.oncomplete=()=>{db.close();resolve(entries)};
   tx.onabort=()=>{db.close();reject(tx.error||Error("备份写入失败"))};
   if(scope===null){store.clear();return}
   const get=store.get(scope);
   get.onsuccess=()=>{
    entries=get.result||[];
    if(change){
     entries=change(entries).slice(0,limit);
     store.put(entries,scope);
    }
   };
  };
 });
}
function storedBackup(){
 const get=k=>JSON.parse(localStorage.getItem(k)||"null");
 const s=get(STORAGE_KEY)||{},e=get(EXAM_STORAGE_KEY)||{},g=get(GRADE_STORAGE_KEY)||{};
 const data=buildBackupPayload({...s,officialExams:e.officialExams||e.exams,customExams:e.customExams,
   examFetchedAt:e.fetchedAt,grades:g.grades,gradeFetchedAt:g.fetchedAt,tasks:get(TASKS_STORAGE_KEY)||[],
   courseNotes:get(COURSE_NOTES_STORAGE_KEY),automationSettings:get(AUTOMATION_STORAGE_KEY),
   reminderSettings:get(REMINDER_STORAGE_KEY),themeMode:localStorage.getItem(THEME_STORAGE_KEY)||"system",
   weekendMode:localStorage.getItem(WEEKEND_STORAGE_KEY)||"auto"});
 const d=data.data;
 if(![d.rawSchoolCourses,d.customCourseRules,d.officialExams,d.customExams,d.tasks,d.grades].some(a=>a.length)&&!Object.keys(d.courseNotes||{}).length)return null;
 return data;
}
function saveCopy(reason,scope=copyScope()){
 const data=storedBackup();
 if(!data)return Promise.resolve();
 const day=localDateKey(new Date()),id=Date.now()+"-"+(++copySerial);
 return editCopies(scope,entries=>{
  if(reason==="每日首次变更前"&&entries.some(x=>x.day===day&&x.reason===reason))return entries;
  return [{day,id,reason,data},...entries];
 });
}
function beforeDataChange(key,value){
 if(restoringCopy||![STORAGE_KEY,EXAM_STORAGE_KEY,GRADE_STORAGE_KEY,TASKS_STORAGE_KEY,COURSE_NOTES_STORAGE_KEY].includes(key))return;
 if(localStorage.getItem(copyPreference)==="off")return;
 const old=localStorage.getItem(key);
 if(old===value)return;
 if([STORAGE_KEY,EXAM_STORAGE_KEY,GRADE_STORAGE_KEY].includes(key)){
  const clean=str=>JSON.stringify(JSON.parse(str||"{}"),(k,v)=>["selectedWeek","fetchedAt","authenticated"].includes(k)?undefined:v);
  if(clean(old)===clean(value))return;
 }
 const scope=copyScope(),stamp=scope+localDateKey(new Date());
 if(beforeDataChange.stamp===stamp)return;
 if(!storedBackup())return;
 beforeDataChange.stamp=stamp;
 saveCopy("每日首次变更前",scope).catch(()=>{beforeDataChange.stamp="";toast("自动备份失败，请检查存储空间")});
}
appActions.beforeDataChange=beforeDataChange;
appActions.beforeSemesterChange=()=>{
 return saveCopy("切换学期前").catch(()=>{throw Error("备份失败，已保留原课表")});
};

function commitStorageBatch(entries){
  const old=entries.map(([key])=>[key,localStorage.getItem(key)]);
  const put=([key,value])=>value==null?localStorage.removeItem(key):localStorage.setItem(key,value);
  try{
    for(const pair of entries)put(pair);
  }catch(error){
    let failed=false;
    for(const [key,value] of old)try{
      if(localStorage.getItem(key)!==value)localStorage.removeItem(key);
    }catch{failed=true;}
    for(const pair of old)try{
      if(localStorage.getItem(pair[0])!==pair[1])put(pair);
    }catch{failed=true;}
    throw Error(failed?"存储异常，部分数据可能未恢复":"本地写入失败，已恢复原数据");
  }
}

let restoringCopy=false;
async function restoreWithCopy(parsed,localScope=null){
 if(restoringCopy||!parsed?.data)return false;
 const generation=state.dataEpoch,scope=copyScope();
 const blocked=()=>state.syncing||state.gradeSyncing||state.examSyncing||state.loginPending;
 if(blocked()){toast("请等待同步结束");return false}
 if(localScope!==null&&scope!==localScope)return false;
 restoringCopy=true;
 let staged=false,committed=false;
 const id=Date.now()+"-"+(++copySerial);
 try{
   const data=JSON.parse(buildCurrentBackupJson());
   parseLocalCopy(data);
   const point={day:localDateKey(new Date()),id,reason:"恢复前",data};
   // Keep the previous seven until the localStorage batch has committed.
   await editCopies(scope,entries=>[point,...entries],8);
   staged=true;
   if(generation!==state.dataEpoch||scope!==copyScope()||blocked())return false;
   const current=JSON.parse(buildCurrentBackupJson());
   if(JSON.stringify(current.data)!==JSON.stringify(data.data)){
     toast("本地数据已变化，请重新确认恢复");return false;
   }
   return applyRestoredBackup({...parsed,onCommitted:()=>{committed=true}});
 }catch(error){
   toast(committed?"数据已恢复，请重新打开应用刷新":"恢复失败："+error.message);
   return committed;
 }finally{
   if(staged){
     try{await editCopies(scope,entries=>committed?entries:entries.filter(x=>x.id!==id))}
     catch{toast("恢复点整理失败，请检查本机存储空间")}
   }
   restoringCopy=false;
 }
}
function applyRestoredBackup(parsed) {
  if (!parsed?.data) return;
  if(state.syncing||state.gradeSyncing||state.examSyncing||state.loginPending)return toast("请等教务同步完成后再恢复");
  loadExamState();
  loadGradeState();
  ensureTasksLoaded();
  const d = {...parsed.data};
  if(parsed.supplied){
    const current=JSON.parse(buildCurrentBackupJson()).data;
    for(const k of Object.keys(current))if(!parsed.supplied.includes(k)&&!(k==="rawSchoolCourses"&&parsed.supplied.includes("schoolCourses")))d[k]=current[k];
  }
  const before={...state};
  const switching=d.semester&&d.semester!==before.semester;
  if(switching&&parsed.supplied){
    // Old semester rows must never be carried over by a partial timetable.
    for(const key of ["customCourseRules","hiddenSchoolCourses","officialExams"]){
      if(!parsed.supplied.includes(key))d[key]=[];
    }
    for(const key of ["anchor","fetchedAt","examFetchedAt"]){
      if(!parsed.supplied.includes(key))d[key]=null;
    }
  }
  try {
  state.anchor=null;
  if (Array.isArray(d.rawSchoolCourses)) {
    state.schoolCourses = normalizeCourses(d.rawSchoolCourses);
    state.fetchedAt = d.fetchedAt || null;
  }
  if (typeof d.semester === "string" && /^\d{6}$/.test(d.semester)) {
    state.semester = d.semester;

  }
  if (d.anchor?.monday && Number(d.anchor?.week) > 0) {
    const restoredMonday = parseDateKey(d.anchor.monday) || new Date(d.anchor.monday);
    if (restoredMonday && !Number.isNaN(restoredMonday.getTime())) {
      state.anchor = { week: Number(d.anchor.week), monday: restoredMonday };
    }
  }
  state.customCourseRules = (Array.isArray(d.customCourseRules) ? d.customCourseRules : [])
    .map(normalizeCustomRule)
    .filter(Boolean);
  state.hiddenSchoolCourses = (Array.isArray(d.hiddenSchoolCourses) ? d.hiddenSchoolCourses : [])
    .map(normalizeHiddenCourse)
    .filter(Boolean);
  state.hasSynced = state.schoolCourses.length > 0 || state.customCourseRules.length > 0;

  if (Array.isArray(d.officialExams)) {
    state.officialExams = normalizeExams(d.officialExams, new Date());
    state.examFetchedAt = d.examFetchedAt ?? null;
    state.examHasSynced = d.officialExams.length > 0 || Boolean(d.examFetchedAt);
  }
  state.customExams = normalizeCustomExams(Array.isArray(d.customExams) ? d.customExams : [], new Date());
  state.tasks = normalizeTasks(Array.isArray(d.tasks) ? d.tasks : []).map((t) => ({
    ...t,
    pinnedToIsland: false,
  }));
  state.tasksLoaded = true;

  if (Array.isArray(d.grades)) {
    state.grades = normalizeGrades(d.grades);
    state.gradePartial = state.grades.some(g=>g.scoreFromCache||g.unverifiedAttempt);
    state.gradeCompleteAt = null;
    state.gradeFetchedAt = d.gradeFetchedAt ?? null;
    state.gradeHasSynced = d.grades.length > 0 || Boolean(d.gradeFetchedAt);
  }

  if (d.reminderSettings && typeof d.reminderSettings === "object") {
    state.reminderSettings = normalizeReminderSettings(d.reminderSettings);
  }
  if (d.automationSettings && typeof d.automationSettings === "object") {
    state.automationSettings = {
      wearable: {
        ...DEFAULT_AUTOMATION_SETTINGS.wearable,
        ...(d.automationSettings.wearable || {}),
      },
      dnd: {
        ...DEFAULT_AUTOMATION_SETTINGS.dnd,
        ...(d.automationSettings.dnd || {}),
        granted: state.automationSettings.dnd.granted,
      },
    };
  }
  state.weekendMode=d.weekendMode||"auto";
  if (d.courseNotes && typeof d.courseNotes === "object") {
    state.courseNotes = normalizeCourseNotes(d.courseNotes);
    if(Object.keys(state.courseNotes).length!==Object.keys(d.courseNotes).length)throw Error("笔记数据不完整");
  }

  for(const [key,rows] of Object.entries({rawSchoolCourses:state.schoolCourses,customCourseRules:state.customCourseRules,
    officialExams:state.officialExams,customExams:state.customExams,tasks:state.tasks,grades:state.grades,hiddenSchoolCourses:state.hiddenSchoolCourses})){
    if(d[key]?.length && rows.length!==d[key].length)throw Error("备份中存在无法读取的数据："+key);
  }
  state.selectedWeek=null;
  const writes=[
    [STORAGE_KEY,JSON.stringify(persistedState())],
    [EXAM_STORAGE_KEY,JSON.stringify(persistedExamState())],
    [GRADE_STORAGE_KEY,JSON.stringify(persistedGradeState())],
    [TASKS_STORAGE_KEY,JSON.stringify(state.tasks)],
    [REMINDER_STORAGE_KEY,JSON.stringify(state.reminderSettings)],
    [AUTOMATION_STORAGE_KEY,JSON.stringify(state.automationSettings)],
    [WEEKEND_STORAGE_KEY,state.weekendMode],
    [COURSE_NOTES_STORAGE_KEY,JSON.stringify(state.courseNotes)],
    [THEME_STORAGE_KEY,d.themeMode||"system"]
  ];
  if(d.semester&&d.semester!==before.semester){
    const archived=before.schoolCourses.length||before.customCourseRules.length;
    if(archived){
      const prior=JSON.parse(localStorage.getItem(STORAGE_KEY)||"null");
      if(prior?.semester===before.semester)writes.push(["academic-history-v1",JSON.stringify([prior,...academicHistory().filter(x=>x.semester!==prior.semester)].slice(0,24))]);
    }
  }
  commitStorageBatch(writes);
  parsed.onCommitted?.();
  }catch(error){
    Object.assign(state,before);
    toast("恢复失败："+error.message);
    return;
  }
  // Backup files do not contain account-scoped academic caches or semester archives.
  if(!parsed.supplied||parsed.supplied.some(k=>["semester","rawSchoolCourses","schoolCourses","grades","officialExams"].includes(k))){
    state.dataEpoch++;
    appActions.leaveHistory?.();
    appActions.invalidateRoomQuery?.();
  }
  detachPreviousPartner();
  refreshCourseOccurrences();
  applyThemeMode(d.themeMode||"system",{persist:false});
  try{
    window.GDUTSchedule?.setWearableConfig?.(JSON.stringify(state.automationSettings.wearable));
    window.GDUTSchedule?.setAutoDndConfig?.(JSON.stringify(state.automationSettings.dnd));
  }catch{toast("穿戴或勿扰设置未同步，请检查权限");}
  state.exams = mergeExamLists(state.officialExams, state.customExams, new Date());
  render();
  renderExams();
  renderGrades();
  renderTasks();
  renderCustomSchedule();
  renderPersonalize();
  updateScheduleSubTabBadges();
  renderAutomationUI();
  syncMineDataSummary();
  syncFocusSchedule();
  toast("备份已恢复，正在更新提醒");
  return true;
}

function initMinePhase1Features() {
  loadAutomationSettings();
  refreshNativeAutomationStatus({ pushLocalIfEmpty: true });
  syncMineDataSummary();

  for (const trigger of document.querySelectorAll(".mine-accordion-trigger")) {
    trigger.addEventListener("click", () => {
      const card = trigger.closest(".mine-accordion");
      if (!card) return;
      const open = card.classList.toggle("is-open");
      trigger.setAttribute("aria-expanded", open ? "true" : "false");
    });
  }

  // Theme & calendar summary hooks
  elements.themeControl?.addEventListener("click", () => {
    window.setTimeout(syncMineDataSummary, 0);
  });

  // Wearable relay handlers
  elements.wearableToggle?.addEventListener("click", () => {
    state.automationSettings.wearable.enabled = !state.automationSettings.wearable.enabled;
    saveAutomationSettings();
    window.GDUTSchedule?.setWearableConfig?.(JSON.stringify(state.automationSettings.wearable));
    renderAutomationUI();
    toast(state.automationSettings.wearable.enabled ? "已开启手表/手环转发" : "已关闭手表/手环转发");
  });
  const bindWearChip = (el, key) => {
    el?.addEventListener("click", () => {
      state.automationSettings.wearable[key] = !state.automationSettings.wearable[key];
      saveAutomationSettings();
      window.GDUTSchedule?.setWearableConfig?.(JSON.stringify(state.automationSettings.wearable));
      renderAutomationUI();
    });
  };
  bindWearChip(elements.wearableOptCourses, "courses");
  bindWearChip(elements.wearableOptExams, "exams");
  bindWearChip(elements.wearableOptTasks, "tasks");
  elements.wearableTestBtn?.addEventListener("click", () => {
    if (!window.GDUTSchedule?.sendWearableTest) {
      toast("请在 Android 设备上测试手表/手环转发");
      return;
    }
    const res = window.GDUTSchedule.sendWearableTest();
    if (res === "no_permission") {
      toast("请先开启本 App 通知权限，否则手机和手表都收不到提醒");
      window.GDUTSchedule.requestNotificationPermission?.();
    } else if (res === "ok") {
      toast("已发送标准测试通知；若手机亮屏时手表不震动，可点右侧「5秒息屏测试」");
    } else {
      toast("发送失败，请检查系统通知权限");
    }
  });
  elements.wearableDelayTestBtn?.addEventListener("click", () => {
    if (!window.GDUTSchedule?.sendWearableDelayedTest) {
      toast("请在 Android 设备上测试息屏推送");
      return;
    }
    const res = window.GDUTSchedule.sendWearableDelayedTest();
    if (res === "no_permission") {
      toast("请先开启本 App 通知权限，否则手机和手表都收不到提醒");
      window.GDUTSchedule.requestNotificationPermission?.();
    } else if (res === "ok") {
      toast("将在 5 秒后发送测试通知，请立刻锁屏等待手表震动");
    } else {
      toast("发送失败，请检查系统通知权限");
    }
  });
  elements.wearableGuideBtn?.addEventListener("click", () => {
    elements.wearableGuideBox?.classList.toggle("hidden");
  });

  // Auto-DND handlers
  elements.dndPermBtn?.addEventListener("click", () => {
    if (window.GDUTSchedule?.openDndSettings) {
      window.GDUTSchedule.openDndSettings();
      toast("请在系统设置中勾选「广工课表」后返回");
    } else {
      toast("请在 Android 手机上授予勿扰模式控制权限");
    }
  });
  elements.dndToggle?.addEventListener("click", () => {
    const hasNative = Boolean(window.GDUTSchedule?.getAutomationStatus);
    if (hasNative && !state.automationSettings.dnd.granted) {
      toast("请先点上方「去授权」开启勿扰权限");
      window.GDUTSchedule?.openDndSettings?.();
      return;
    }
    state.automationSettings.dnd.enabled = !state.automationSettings.dnd.enabled;
    saveAutomationSettings();
    window.GDUTSchedule?.setAutoDndConfig?.(JSON.stringify(state.automationSettings.dnd));
    syncAutoDndSchedule();
    renderAutomationUI();
    toast(state.automationSettings.dnd.enabled ? "已开启上课自动勿扰" : "已关闭上课自动勿扰");
  });
  elements.dndOptExams?.addEventListener("click", () => {
    state.automationSettings.dnd.includeExams = !state.automationSettings.dnd.includeExams;
    saveAutomationSettings();
    window.GDUTSchedule?.setAutoDndConfig?.(JSON.stringify(state.automationSettings.dnd));
    syncAutoDndSchedule();
    renderAutomationUI();
  });
  elements.dndOptLead5?.addEventListener("click", () => {
    state.automationSettings.dnd.leadMinutes =
      state.automationSettings.dnd.leadMinutes >= 5 ? 1 : 5;
    saveAutomationSettings();
    window.GDUTSchedule?.setAutoDndConfig?.(JSON.stringify(state.automationSettings.dnd));
    syncAutoDndSchedule();
    renderAutomationUI();
  });

  window.addEventListener("focus", () => {
    refreshNativeAutomationStatus({ pushLocalIfEmpty: false });
    refreshBackupAutoBanner();
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      refreshNativeAutomationStatus({ pushLocalIfEmpty: false });
      refreshBackupAutoBanner();
    }
  });
  refreshBackupAutoBanner();

  // Backup export & import handlers
  window.addEventListener("gdut-backup-export", (event) => {
    const detail = event?.detail || {};
    if (pendingBackupExportRequestId && detail.requestId !== pendingBackupExportRequestId) {
      return;
    }
    pendingBackupExportRequestId = "";
    const ok = Boolean(detail.success ?? detail.ok);
    const text = detail.text ?? detail.data ?? "";
    const errMsg = detail.message ?? detail.error ?? "";
    if (ok) {
      toast(text || "备份文件已保存成功");
      refreshBackupAutoBanner();
    } else {
      toast(errMsg || "导出备份失败");
    }
  });

  elements.backupExportBtn?.addEventListener("click", () => {
    if (pendingBackupExportRequestId) return;
    try {
      const content = buildCurrentBackupJson();
      const stamp = localDateKey(new Date()).replace(/-/g, "");
      const filename = `gdut-schedule-backup-${stamp}.json`;
      if (window.GDUTSchedule?.exportBackupFile) {
        pendingBackupExportRequestId = `backup-export-${Date.now()}`;
        const ok = window.GDUTSchedule.exportBackupFile(
          filename,
          content,
          pendingBackupExportRequestId,
        );
        if (!ok) {
          pendingBackupExportRequestId = "";
          toast("导出备份失败，请检查存储空间后重试");
        }
      } else {
        const blob = new Blob([content], { type: "application/json;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = filename;
        link.click();
        URL.revokeObjectURL(url);
        toast(`已导出 ${filename}`);
      }
    } catch (error) {
      pendingBackupExportRequestId = "";
      toast(`导出备份出错：${error?.message || "未知错误"}`);
    }
  });

  window.addEventListener("gdut-backup-import", (event) => {
    const detail = event?.detail || {};
    if (pendingBackupImportRequestId && detail.requestId !== pendingBackupImportRequestId) {
      return;
    }
    pendingBackupImportRequestId = "";
    const ok = Boolean(detail.success ?? detail.ok);
    const text = detail.text ?? detail.data ?? "";
    const errMsg = detail.message ?? detail.error ?? "";
    if (!ok) {
      if (errMsg && !errMsg.includes("取消")) {
        toast(errMsg);
      }
      return;
    }
    handleParsedBackupText(text);
  });

  elements.backupImportBtn?.addEventListener("click", openBackupSourcesModal);
  elements.backupAutoBannerBtn?.addEventListener("click", openBackupSourcesModal);
  elements.backupSourcePickFile?.addEventListener("click", openBackupFilePicker);
  elements.backupManualParseBtn?.addEventListener("click", () => {
    const raw = elements.backupManualText?.value || "";
    if (!raw.trim()) {
      toast("请先粘贴备份 JSON 文本");
      return;
    }
    handleParsedBackupText(raw);
  });

  elements.backupImportPickFile?.addEventListener("click", () => {
    pendingParsedBackup = null;
    closeDialog(elements.backupImportDialog);
    openBackupFilePicker();
  });

  elements.backupFileInput?.addEventListener("change", () => {
    const file = elements.backupFileInput.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => handleParsedBackupText(String(reader.result || ""));
    reader.onerror = () => toast("读取备份文件失败");
    reader.readAsText(file, "utf-8");
  });

  const closeBackupDialog = () => {
    pendingParsedBackup = null;
    closeDialog(elements.backupImportDialog);
  };
  elements.closeBackupImportDialog?.addEventListener("click", closeBackupDialog);
  elements.backupImportCancel?.addEventListener("click", closeBackupDialog);
  elements.backupImportDialog?.addEventListener("click", (event) => {
    if (event.target === elements.backupImportDialog) closeBackupDialog();
  });
  elements.backupImportConfirm?.addEventListener("click", () => {
    const target = pendingParsedBackup;
    closeBackupDialog();
    if (target)restoreWithCopy(target);
  });

  // On a fresh/empty install, automatically detect valid backup text in clipboard.
  window.setTimeout(() => {
    loadExamState();
    loadGradeState();
    ensureTasksLoaded();
    const isFreshEmpty =
      !state.courses.length &&
      !state.customCourseRules.length &&
      !state.exams.length &&
      !state.grades.length &&
      !state.tasks.length &&
      !state.customExams.length &&
      document.querySelectorAll(".dialog-backdrop:not(.hidden)").length === 0;
    if (!isFreshEmpty) return;
    const clipCandidate = readClipboardBackupCandidate();
    if (clipCandidate) {
      openBackupImportConfirm(clipCandidate, { source: "clipboard" });
    }
  }, 1200);
}

function partnerBlockMarkup(course, options = {}) {
  const original = course.original || course;
  const span = Math.max(1, Number(course.endPeriod || course.startPeriod) - Number(course.startPeriod) + 1);
  const partnerName = state.partnerSchedule?.label || "TA";
  const title = course.name || `${partnerName} 有课`;
  const meta = course.room ? `${partnerName} · ${course.room}` : partnerName;
  const label = `${partnerName} · ${title}${course.room ? `（${course.room}）` : ""} · 第${original.startPeriod}-${original.endPeriod}节`;
  const partnerIndex = Number.isInteger(options.partnerIndex) ? options.partnerIndex : -1;
  const stackMeta = stackCardMeta(options.stackIndex, options.stackSize, "partner", title);
  return `<article class="course-block partner-course${span <= 1 ? " compact" : ""}${stackMeta.className}" data-partner-index="${partnerIndex}" data-start-period="${course.startPeriod}" data-end-period="${course.endPeriod}" data-period-count="${span}" role="button"${stackMeta.attrs || ' tabindex="0"'} data-partner-label="${escapeHtml(label)}" aria-label="${escapeHtml(label)}">
    <span class="stack-kind-badge partner-stack-kind">${escapeHtml(partnerName)}</span>
    <strong>${escapeHtml(title)}</strong>
    <span class="course-room">${escapeHtml(meta)}</span>
  </article>`;
}

function initKeyboardDockGuard() {
  window.addEventListener("gdut-keyboard-change", (event) => {
    document.body.classList.toggle("is-keyboard-open", Boolean(event?.detail?.open));
  });

  const isTextInputEl = (el) => {
    if (!el || !el.matches) return false;
    return el.matches('input:not([type]), input[type="search"], input[type="text"], input[type="number"], input[type="url"], input[type="email"], input[type="tel"], input[type="password"], textarea');
  };

  document.addEventListener("focusin", (event) => {
    const target = event.target;
    if (isTextInputEl(target)) {
      document.body.classList.add("is-keyboard-open");
      if (target.closest && target.closest(".dialog")) {
        window.setTimeout(() => {
          if (document.activeElement === target && typeof target.scrollIntoView === "function") {
            target.scrollIntoView({ block: "nearest", behavior: "smooth" });
          }
        }, 280);
      }
    }
  });
  document.addEventListener("focusout", () => {
    window.setTimeout(() => {
      if (!isTextInputEl(document.activeElement)) {
        document.body.classList.remove("is-keyboard-open");
      }
    }, 120);
  });

  if (window.visualViewport) {
    let baseViewportHeight = window.visualViewport.height;
    window.visualViewport.addEventListener("resize", () => {
      const h = window.visualViewport.height;
      if (h > baseViewportHeight) baseViewportHeight = h;
      const keyboardLikelyOpen = baseViewportHeight - h > 140;
      if (keyboardLikelyOpen) {
        document.body.classList.add("is-keyboard-open");
      } else if (!isTextInputEl(document.activeElement)) {
        document.body.classList.remove("is-keyboard-open");
      }
    });
  }
}

function loadPartnerScheduleFromStorage() {
  try {
    const raw = localStorage.getItem(PARTNER_STORAGE_KEY);
    if (!raw) return null;
    const term=state.semester || SEMESTER;
    const original=JSON.parse(raw);
    const parsed = original?.bySemester?.[term] ?? (original?.bySemester ? null : original);

    const hasCourses = Array.isArray(parsed?.courses) && parsed.courses.length > 0;
    const hasExams = Array.isArray(parsed?.exams) && parsed.exams.length > 0;
    if (!parsed || (!hasCourses && !hasExams)) return null;
    if (parsed.semester && parsed.semester !== term) return null;
    if (!parsed.semester && !original.bySemester) {
      // Bind old untagged records once. A full storage device must not hide the current schedule.
      try { localStorage.setItem(PARTNER_STORAGE_KEY,partnerUpdate(raw,term,parsed)); } catch {}
    }
    return {
      ...parsed,semester:term,
      courses: Array.isArray(parsed.courses) ? parsed.courses : [],
      exams: Array.isArray(parsed.exams) ? parsed.exams : [],
      color: PARTNER_COLORS.includes(parsed.color) ? parsed.color : "rose",
    };
  } catch {
    return null;
  }
}

// The account switcher moves this single key atomically with the school profile.
// Read pre-migration single-friend records without rewriting on startup.
function partnerTerms(raw,fallback) {
  if (!raw) return {};
  try {
    const data=JSON.parse(raw);
    if (data?.bySemester && typeof data.bySemester==="object" && !Array.isArray(data.bySemester))
      return data.bySemester;
    const term=data?.semester || fallback;
    if (!term || !(Array.isArray(data?.courses)||Array.isArray(data?.exams))) return null;
    return {[term]:{...data,semester:term}};
  } catch {return null;}
}

function partnerUpdate(raw,term,friend,fallback=term) {
  const bySemester=partnerTerms(raw,fallback);
  if (!bySemester || !term) throw Error("好友课表数据异常，已保留原数据");
  if (friend) bySemester[term]={...friend,semester:term};
  else delete bySemester[term];
  return Object.keys(bySemester).length?JSON.stringify({bySemester}):null;
}

function saveCurrentPartner(friend) {
  const term=state.semester||SEMESTER;
  const value=partnerUpdate(localStorage.getItem(PARTNER_STORAGE_KEY),term,friend);
  commitStorageBatch([[PARTNER_STORAGE_KEY,value]]);
  state.partnerSchedule=friend?{...friend,semester:term}:null;
}

function applyPartnerColorTheme(color) {
  const next = PARTNER_COLORS.includes(color) ? color : "rose";
  document.documentElement.dataset.partnerColor = next;
  for (const btn of elements.partnerColorSwatches?.querySelectorAll("[data-partner-swatch]") || []) {
    const selected = btn.dataset.partnerSwatch === next;
    btn.classList.toggle("is-selected", selected);
    btn.setAttribute("aria-checked", selected ? "true" : "false");
    btn.textContent = selected ? "✓" : "";
  }
}

function renderPartnerControls(weekCourses, days) {
  const hasPartnerData = hasPartnerSchedule();
  const partnerLabel = state.partnerSchedule?.label || "TA";
  applyPartnerColorTheme(state.partnerSchedule?.color || "rose");

  elements.partnerToggleBtn?.classList.toggle(
    "is-active",
    hasPartnerData && state.partnerMode !== "me",
  );
  if (elements.partnerToggleBtn) {
    elements.partnerToggleBtn.textContent = hasPartnerData
      ? `${partnerLabel} · 对比`
      : "好友 / TA";
  }
  elements.partnerBar?.classList.toggle("hidden", !hasPartnerData);
  elements.partnerLayout.hidden = state.partnerMode !== "compare";
  const split = state.partnerLayout === "double";
  elements.partnerLayout.textContent = split ? "上下双卡" : "叠卡切换";
  elements.partnerLayout.setAttribute("aria-pressed", String(split));
  elements.partnerLayout.title = split ? "切换为叠卡模式" : "切换为上下双卡";
  elements.partnerLayout.setAttribute("aria-label", elements.partnerLayout.title);
  for (const btn of elements.partnerModeSeg?.querySelectorAll("[data-partner-mode]") || []) {
    const active = btn.dataset.partnerMode === state.partnerMode;
    btn.classList.toggle("is-active", active);
    btn.setAttribute("aria-selected", active ? "true" : "false");
    if (btn.dataset.partnerMode === "ta") {
      btn.textContent = `仅看 ${partnerLabel}`;
    }
  }
}

let partnerDraftColor = "rose";
let partnerShareIncludeCourses = true;
let partnerShareIncludeExams = true;

function syncPartnerShareScopeButtons() {
  if (elements.partnerShareCourses) {
    elements.partnerShareCourses.classList.toggle("is-on", partnerShareIncludeCourses);
    elements.partnerShareCourses.setAttribute("aria-pressed", String(partnerShareIncludeCourses));
    const lbl = elements.partnerShareCourses.querySelector("span:first-child");
    if (lbl) lbl.textContent = `分享课表 (${state.courses?.length || 0})`;
    const chk = elements.partnerShareCourses.querySelector(".partner-scope-check");
    if (chk) chk.textContent = partnerShareIncludeCourses ? "✓" : "";
  }
  if (elements.partnerShareExams) {
    elements.partnerShareExams.classList.toggle("is-on", partnerShareIncludeExams);
    elements.partnerShareExams.setAttribute("aria-pressed", String(partnerShareIncludeExams));
    const lbl = elements.partnerShareExams.querySelector("span:first-child");
    if (lbl) lbl.textContent = `分享考试 (${state.exams?.length || 0})`;
    const chk = elements.partnerShareExams.querySelector(".partner-scope-check");
    if (chk) chk.textContent = partnerShareIncludeExams ? "✓" : "";
  }
}

function openPartnerShareModal() {
  if (!elements.partnerShareDialog) return;
  loadExamState();
  if (elements.partnerImportError) elements.partnerImportError.textContent = "";
  if (elements.partnerCodeInput) elements.partnerCodeInput.value = "";
  if (elements.partnerNameInput) {
    elements.partnerNameInput.value = state.partnerSchedule?.label || "TA";
  }
  partnerDraftColor = state.partnerSchedule?.color || "rose";
  applyPartnerColorTheme(partnerDraftColor);
  syncPartnerShareScopeButtons();
  const hasAnyPartner = Boolean(
    state.partnerSchedule?.courses?.length || state.partnerSchedule?.exams?.length,
  );
  elements.partnerRemoveBtn?.classList.toggle("hidden", !hasAnyPartner);
  openDialog(elements.partnerShareDialog);
}

function initPartnerScheduleFeatures() {
  appActions.openPartnerShareModal = openPartnerShareModal;
  try {
    if (["split", "double"].includes(localStorage.getItem(PARTNER_LAYOUT_KEY))) state.partnerLayout = "double";
  } catch {}
  elements.partnerLayout.addEventListener("click", () => {
    state.partnerLayout = state.partnerLayout === "double" ? "stack" : "double";
    safeStorageSet(PARTNER_LAYOUT_KEY, state.partnerLayout);
    render();
    toast("已切换为" + elements.partnerLayout.textContent);
  });
  state.partnerSchedule = loadPartnerScheduleFromStorage();
  if (hasPartnerSchedule()) {
    state.partnerMode = "compare";
  }
  applyPartnerColorTheme(state.partnerSchedule?.color || "rose");

  elements.partnerToggleBtn?.addEventListener("click", () => {
    if (!hasPartnerSchedule()) {
      openPartnerShareModal();
      return;
    }
    state.partnerMode = state.partnerMode === "compare" ? "me" : "compare";
    render();
  });

  elements.partnerModeSeg?.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-partner-mode]");
    if (!btn) return;
    state.partnerMode = btn.dataset.partnerMode || "me";
    render();
  });

  elements.partnerManageBtn?.addEventListener("click", openPartnerShareModal);
  const closePartnerModal = () => {
    applyPartnerColorTheme(state.partnerSchedule?.color || "rose");
    if (elements.partnerCodeInput) elements.partnerCodeInput.value = "";
    if (elements.partnerImportError) elements.partnerImportError.textContent = "";
    closeDialog(elements.partnerShareDialog);
  };
  elements.closePartnerShare?.addEventListener("click", closePartnerModal);
  elements.partnerShareDialog?.addEventListener("click", (event) => {
    if (event.target === elements.partnerShareDialog) closePartnerModal();
  });

  elements.partnerShareCourses?.addEventListener("click", () => {
    if (partnerShareIncludeCourses && !partnerShareIncludeExams) {
      toast("课表和考试至少保留一项");
      return;
    }
    partnerShareIncludeCourses = !partnerShareIncludeCourses;
    syncPartnerShareScopeButtons();
  });

  elements.partnerShareExams?.addEventListener("click", () => {
    if (partnerShareIncludeExams && !partnerShareIncludeCourses) {
      toast("课表和考试至少保留一项");
      return;
    }
    partnerShareIncludeExams = !partnerShareIncludeExams;
    syncPartnerShareScopeButtons();
  });

  elements.partnerColorSwatches?.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-partner-swatch]");
    if (!btn) return;
    const color = btn.dataset.partnerSwatch || "rose";
    if (!PARTNER_COLORS.includes(color)) return;
    partnerDraftColor = color;
    applyPartnerColorTheme(color);
  });

  elements.partnerPasteCodeBtn?.addEventListener("click", async () => {
    let text = window.GDUTSchedule?.readClipboardText?.() || "";
    if (!text && navigator.clipboard?.readText) {
      try {
        text = await navigator.clipboard.readText();
      } catch {
        text = "";
      }
    }
    if (!text) {
      toast("剪贴板为空，请长按输入框手动粘贴");
      return;
    }
    if (elements.partnerCodeInput) {
      elements.partnerCodeInput.value = text;
    }
  });

  elements.partnerCopyCodeBtn?.addEventListener("click", async () => {
    loadExamState();
    const effectiveCourseCount = partnerShareIncludeCourses
      ? state.courses?.length || 0
      : 0;
    const effectiveExamCount = partnerShareIncludeExams
      ? state.exams?.length || 0
      : 0;
    if (effectiveCourseCount === 0 && effectiveExamCount === 0) {
      toast("当前勾选的分享范围里暂无数据，请先同步或调整勾选项");
      return;
    }
    const privacy = elements.partnerPrivacyToggle ? elements.partnerPrivacyToggle.checked : true;
    const code = encodeTimetableShareCode(state.courses, {
      semester: state.semester || SEMESTER,
      privacy,
      exams: state.exams,
      includeCourses: partnerShareIncludeCourses,
      includeExams: partnerShareIncludeExams,
    });
    let copied = false;
    try {
      copied = Boolean(window.GDUTSchedule?.writeClipboardText?.(code));
    } catch {
      copied = false;
    }
    if (!copied && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(code);
        copied = true;
      } catch {
        copied = false;
      }
    }
    if (!copied) {
      try {
        const helper = document.createElement("textarea");
        helper.value = code;
        helper.setAttribute("readonly", "");
        document.body.appendChild(helper);
        helper.select();
        copied = Boolean(document.execCommand("copy"));
        helper.remove();
      } catch {
        copied = false;
      }
    }
    if (copied) {
      toast(privacy ? "已复制隐私模式分享码（7天内有效），可直接发给对方" : "已复制完整分享码（7天内有效），可直接发给对方");
    } else {
      toast("复制失败，请检查剪贴板权限");
    }
  });

  elements.partnerImportBtn?.addEventListener("click", () => {
    const raw = elements.partnerCodeInput?.value || "";
    const label = elements.partnerNameInput?.value.trim() || "TA";
    if (!raw.trim() && state.partnerSchedule) {
      try { saveCurrentPartner({...state.partnerSchedule,label,color:partnerDraftColor}); }
      catch(error){toast(error.message);return;}
      applyPartnerColorTheme(partnerDraftColor);
      if (elements.partnerImportError) elements.partnerImportError.textContent = "";
      closePartnerModal();
      render();
      renderExams();
      toast("已更新称呼与标记颜色");
      return;
    }
    try {
      const decoded = decodeTimetableShareCode(raw);
      if (decoded.semester && decoded.semester !== (state.semester || SEMESTER)) {
        throw new Error("分享码学期为 " + decoded.semester + "，请导入当前学期的分享码");
      }
      saveCurrentPartner({
        semester: decoded.semester,
        label,
        color: partnerDraftColor,
        privacy: decoded.privacy,
        courses: decoded.courses || [],
        exams: decoded.exams || [],
        importedAt: Date.now(),
      });
      applyPartnerColorTheme(partnerDraftColor);
      state.partnerMode = "compare";
      if (elements.partnerImportError) elements.partnerImportError.textContent = "";
      closePartnerModal();
      render();
      renderExams();
      const parts = [];
      if (state.partnerSchedule.courses.length) parts.push(`${state.partnerSchedule.courses.length} 节课程`);
      if (state.partnerSchedule.exams.length) parts.push(`${state.partnerSchedule.exams.length} 场考试`);
      toast(`已导入「${label}」（${parts.join(" · ")}）`);
    } catch (error) {
      if (elements.partnerImportError) {
        elements.partnerImportError.textContent = error?.message || "密钥无效";
      }
    }
  });

  elements.partnerRemoveBtn?.addEventListener("click", () => {
    try {saveCurrentPartner(null);} catch(error){toast(error.message);return;}
    state.partnerMode = "me";
    state.examPartnerFilter = "all";
    closePartnerModal();
    render();
    renderExams();
    toast("已移除当前导入，恢复单人视图");
  });
}

function loadCourseNotesFromStorage() {
  try {
    return normalizeCourseNotes(
      JSON.parse(localStorage.getItem(COURSE_NOTES_STORAGE_KEY) || "{}"),
    );
  } catch {
    return {};
  }
}

function loadCreditAuditFromStorage() {
  try {
    const raw = JSON.parse(localStorage.getItem(CREDIT_AUDIT_STORAGE_KEY) || "null");
    return raw && typeof raw === "object" ? raw : null;
  } catch {
    return null;
  }
}

function requestCreditAuditViaBridge() {
  const api = window.GDUTSchedule;
  if (!api?.fetchCreditAudit) return null;
  const requestId = `audit-${Date.now()}`;
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      window.removeEventListener("gdut-credit-audit", listener);
      reject(new Error("读取培养方案学分超时"));
    }, 30_000);
    const listener = (event) => {
      const detail = event.detail;
      if (detail?.requestId !== requestId) return;
      clearTimeout(timeout);
      window.removeEventListener("gdut-credit-audit", listener);
      if (detail.success) resolve(detail.text);
      else reject(new Error(detail.message || "读取培养方案学分失败"));
    };
    window.addEventListener("gdut-credit-audit", listener);
    try {
      api.fetchCreditAudit(requestId);
    } catch (err) {
      clearTimeout(timeout);
      window.removeEventListener("gdut-credit-audit", listener);
      reject(err);
    }
  });
}

let auditRun=0;
let auditJob;
function resetCreditAudit(){
  auditJob=null;
  auditRun++;
  state.creditAudit=null;
  localStorage.removeItem(CREDIT_AUDIT_STORAGE_KEY);
  if(elements.gradeAuditSyncBtn){
    elements.gradeAuditSyncBtn.disabled=false;
    elements.gradeAuditSyncBtn.textContent="同步培养方案";
  }
  appActions.renderCreditAudit?.();
}
function syncCreditAudit({silent=false}={}) {
  if(auditJob && auditJob.epoch===state.dataEpoch)return auditJob.promise;
  const job={epoch:state.dataEpoch};
  auditJob=job;
  job.promise=readCreditAudit(silent).finally(()=>{if(auditJob===job)auditJob=null;});
  return job.promise;
}
async function readCreditAudit(silent) {
  const run=++auditRun,epoch=state.dataEpoch;
  if (elements.gradeAuditSyncBtn) {
    elements.gradeAuditSyncBtn.disabled = true;
    elements.gradeAuditSyncBtn.textContent = "同步中…";
  }
  try {
    const bridge = requestCreditAuditViaBridge();
    if (!bridge) {
      throw new Error("请在 Android 安装包内连接学校教务后同步培养方案");
    }
    const rawText = await bridge;
    if(run!==auditRun||epoch!==state.dataEpoch)return;
    const parsed = parseCreditAuditResponse(rawText);
    state.creditAudit = parsed;
    safeStorageSet(CREDIT_AUDIT_STORAGE_KEY, JSON.stringify(parsed));
    appActions.renderCreditAudit?.();
    appActions.refreshPlanAudit?.();
    if(!silent)toast("培养方案学分进度已更新");
  } catch (err) {
    if(!silent&&run===auditRun&&epoch===state.dataEpoch)toast(err?.message || "读取培养方案失败，请先确认教务登录状态");
    return false;
  } finally {
    if (run===auditRun && elements.gradeAuditSyncBtn) {
      elements.gradeAuditSyncBtn.disabled = false;
      elements.gradeAuditSyncBtn.textContent = "同步培养方案";
    }
  }
}

function initPhase4Features() {
  state.courseNotes = loadCourseNotesFromStorage();
  state.creditAudit = loadCreditAuditFromStorage();
  appActions.syncCreditAudit = syncCreditAudit;

  // 1. Course personal notes in #course-dialog
  const saveActiveCourseNote = () => {
    const courseName = String(state.activeCourseOccurrence?.name || "").trim();
    if (!courseName || !elements.courseNoteInput) return;
    const val = elements.courseNoteInput.value.trim().slice(0, 400);
    if (val) {
      state.courseNotes[courseName] = val;
    } else {
      delete state.courseNotes[courseName];
    }
    safeStorageSet(COURSE_NOTES_STORAGE_KEY, JSON.stringify(state.courseNotes));
    if (elements.courseNoteStatus) {
      elements.courseNoteStatus.textContent = val ? "已自动保存" : "";
    }
  };
  elements.courseNoteInput?.addEventListener("input", saveActiveCourseNote);
  elements.courseNoteTemplates?.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-note-tpl]");
    if (!btn || !elements.courseNoteInput) return;
    const cur = elements.courseNoteInput.value;
    elements.courseNoteInput.value = (cur ? `${cur}\n` : "") + btn.dataset.noteTpl;
    saveActiveCourseNote();
  });

  // 2. Empty classroom query bottom sheet
  let selectedRoomSlots = new Set(["3-4"]);
  let roomOnlyFree = true;
  let lastRoomDayRows = [];
  let lastInventoryRooms = [];
  let roomInventoryCache = {};
  try {
    roomInventoryCache = JSON.parse(localStorage.getItem(CLASSROOM_CACHE_STORAGE_KEY) || "{}") || {};
  } catch {
    roomInventoryCache = {};
  }

  let roomLoaded = false;
  const renderRoomResults = () => {
    if (!roomLoaded) return;
    if (!elements.roomQueryList) return;
    const filterText = elements.roomFilterInput?.value || "";
    const result = buildClassroomAvailability({
      inventoryRooms: lastInventoryRooms,
      dayRows: lastRoomDayRows,
      selectedSlotKeys: [...selectedRoomSlots],
      onlyFree: roomOnlyFree,
      filterText,
    });
    if (elements.roomQueryStatus) {
      elements.roomQueryStatus.textContent = result.totalCount
        ? `共识别 ${result.totalCount} 间教室 · 所选时段空闲 ${result.freeCount} 间`
        : "暂无该教学楼排课数据，请点「查询」同步";
    }
    if (!result.rooms.length) {
      elements.roomQueryList.innerHTML = `<p class="muted room-empty-msg">该筛选条件下暂无匹配教室</p>`;
      return;
    }
    elements.roomQueryList.innerHTML = result.rooms
      .map(
        (room) => `<div class="room-card">
          <div class="room-card-top">
            <strong>${escapeHtml(room.name)}</strong>
            <span class="room-badge ${room.isFree ? "is-free" : "is-busy"}">${room.isFree ? "所选时段空闲" : "部分有课"}</span>
          </div>
          <div class="room-timeline">
            ${room.slots
              .map(
                (slot) =>
                  `<span class="room-tl-slot ${slot.busy ? "is-busy" : "is-free"}">${escapeHtml(slot.key)}</span>`,
              )
              .join("")}
          </div>
        </div>`,
      )
      .join("");
  };

  let roomQuerySeq = 0;

  const resetRooms = () => {
    roomLoaded = false;
    lastRoomDayRows = [];
    lastInventoryRooms = [];
    if (elements.roomQueryList) elements.roomQueryList.textContent = "";
    if (elements.roomQueryStatus) elements.roomQueryStatus.textContent = "";
    if (elements.roomQueryRefresh) {
      elements.roomQueryRefresh.disabled = false;
      elements.roomQueryRefresh.textContent = "查询";
    }
    return ++roomQuerySeq;
  };
  appActions.invalidateRoomQuery = () => {
    resetRooms();
    roomInventoryCache = {};
    safeStorageSet(CLASSROOM_CACHE_STORAGE_KEY, "{}");
  };
  const queryClassrooms = async () => {
    const mySeq = resetRooms();
    const campus = elements.roomCampusInput?.value || "1";
    const building = elements.roomBuildingInput?.value || "0003";
    const week = elements.roomWeekInput?.value || "1";
    const weekday = elements.roomWeekdayInput?.value || "1";
    const cacheKey = `${state.semester || SEMESTER}:${campus}:${building}`;
    const cachedInv = roomInventoryCache[cacheKey];
    const invValid =
      cachedInv &&
      Array.isArray(cachedInv.rooms) &&
      cachedInv.rooms.length > 0 &&
      Date.now() - Number(cachedInv.savedAt || 0) < 7 * 86_400_000;

    if (!window.GDUTSchedule?.fetchClassrooms) {
      if (elements.roomQueryStatus) {
        elements.roomQueryStatus.textContent = "请在 Android 安装包内连接学校教务后查询实时空教室。";
      }
      return;
    }

    if (elements.roomQueryRefresh) {
      elements.roomQueryRefresh.disabled = true;
      elements.roomQueryRefresh.textContent = "查询中…";
    }
    if (elements.roomQueryStatus) {
      elements.roomQueryStatus.textContent = "正在读取教务全校课表反推空教室…";
    }
    const requestId = `rooms-${Date.now() * 100 + (mySeq % 100)}`;
    try {
      const payloadText = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          window.removeEventListener("gdut-classrooms", onRooms);
          reject(new Error("空教室查询超时，请重试"));
        }, 35_000);
        const onRooms = (event) => {
          const detail = event.detail;
          if (detail?.requestId !== requestId) return;
          clearTimeout(timer);
          window.removeEventListener("gdut-classrooms", onRooms);
          if (detail.success) resolve(detail.text);
          else reject(new Error(detail.message || "空教室查询失败"));
        };
        window.addEventListener("gdut-classrooms", onRooms);
        window.GDUTSchedule.fetchClassrooms(
          state.semester || SEMESTER,
          campus,
          building,
          week,
          weekday,
          !invValid,
          requestId,
        );
      });
      if (mySeq !== roomQuerySeq) return;
      const parsed = JSON.parse(payloadText || "{}");
      lastRoomDayRows = Array.isArray(parsed.dayRows) ? parsed.dayRows : [];
      if (Array.isArray(parsed.inventoryRooms) && parsed.inventoryRooms.length > 0) {
        lastInventoryRooms = parsed.inventoryRooms;
        roomInventoryCache[cacheKey] = { rooms: lastInventoryRooms, savedAt: Date.now() };
        safeStorageSet(CLASSROOM_CACHE_STORAGE_KEY, JSON.stringify(roomInventoryCache));
      } else if (invValid) {
        lastInventoryRooms = cachedInv.rooms;
      } else {
        lastInventoryRooms = [];
      }
      roomLoaded = true;
      renderRoomResults();
    } catch (err) {
      if (mySeq !== roomQuerySeq) return;
      if (elements.roomQueryStatus) {
        elements.roomQueryStatus.textContent = err?.message || "空教室查询失败，请重新登录教务";
      }
    } finally {
      if (mySeq === roomQuerySeq && elements.roomQueryRefresh) {
        elements.roomQueryRefresh.disabled = false;
        elements.roomQueryRefresh.textContent = "查询";
      }
    }
  };

  elements.openRoomQueryBtn?.addEventListener("click", () => {
    const defaultWeek = String(state.selectedWeek || state.anchor?.week || 1);
    const dow = new Date().getDay() || 7;
    if (elements.roomWeekInput) setPickerInputValue(elements.roomWeekInput, defaultWeek, { dispatch: false });
    if (elements.roomWeekdayInput) setPickerInputValue(elements.roomWeekdayInput, String(dow), { dispatch: false });
    syncAllPickerTriggers();
    openDialog(elements.roomQueryDialog);
    if (window.GDUTSchedule?.fetchClassrooms) {
      queryClassrooms();
    }
  });

  const closeRoomQuery = () => closeDialog(elements.roomQueryDialog);
  elements.closeRoomQuery?.addEventListener("click", closeRoomQuery);
  elements.roomQueryDialog?.addEventListener("click", (event) => {
    if (event.target === elements.roomQueryDialog) closeRoomQuery();
  });

  elements.roomCampusInput?.addEventListener("change", () => {
    const list = buildingOptionsForCampus(elements.roomCampusInput.value);
    if (list.length && elements.roomBuildingInput) {
      setPickerInputValue(elements.roomBuildingInput, list[0].value, { dispatch: false });
      syncAllPickerTriggers();
    }
    queryClassrooms();
  });
  elements.roomBuildingInput?.addEventListener("change", queryClassrooms);
  elements.roomWeekInput?.addEventListener("change", queryClassrooms);
  elements.roomWeekdayInput?.addEventListener("change", queryClassrooms);
  elements.roomQueryRefresh?.addEventListener("click", queryClassrooms);
  elements.roomFilterInput?.addEventListener("input", renderRoomResults);

  elements.roomPeriodStrip?.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-room-slot]");
    if (!btn) return;
    const key = btn.dataset.roomSlot;
    if (!key) return;
    if (selectedRoomSlots.has(key) && selectedRoomSlots.size > 1) {
      selectedRoomSlots.delete(key);
    } else {
      selectedRoomSlots.add(key);
    }
    for (const pill of elements.roomPeriodStrip.querySelectorAll("[data-room-slot]")) {
      const on = selectedRoomSlots.has(pill.dataset.roomSlot);
      pill.classList.toggle("is-on", on);
      pill.setAttribute("aria-pressed", on ? "true" : "false");
    }
    renderRoomResults();
  });

  elements.roomOnlyFreeBtn?.addEventListener("click", () => {
    roomOnlyFree = !roomOnlyFree;
    elements.roomOnlyFreeBtn.classList.toggle("is-active", roomOnlyFree);
    elements.roomOnlyFreeBtn.setAttribute("aria-pressed", roomOnlyFree ? "true" : "false");
    renderRoomResults();
  });
}


