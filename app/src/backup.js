import { clockForPeriod, parseDateKey } from "./schedule.js";

export const BACKUP_APP_ID = "gdut-schedule";
export const BACKUP_SCHEMA_VERSION = 2;

function backupCloneArray(value) {
  return Array.isArray(value) ? JSON.parse(JSON.stringify(value)) : [];
}

function backupCloneObject(value) {
  return value && typeof value === "object" && !Array.isArray(value)
    ? JSON.parse(JSON.stringify(value))
    : null;
}

export function buildBackupPayload({
  semester = "",
  rawSchoolCourses = [],
  anchor = null,
  fetchedAt = null,
  customCourseRules = [],
  hiddenSchoolCourses = [],
  officialExams = [],
  customExams = [],
  examFetchedAt = null,
  tasks = [],
  grades = [],
  gradeFetchedAt = null,
  reminderSettings = null,
  automationSettings = null,
  courseNotes = null,
  themeMode = "system",
  weekendMode = "auto",
  now = new Date(),
} = {}) {
  return {
    app: BACKUP_APP_ID,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: new Date(now).toISOString(),
    data: {
      semester: typeof semester === "string" ? semester : "",
      rawSchoolCourses: backupCloneArray(rawSchoolCourses),
      anchor: backupCloneObject(anchor),
      fetchedAt: fetchedAt ?? null,
      customCourseRules: backupCloneArray(customCourseRules),
      hiddenSchoolCourses: backupCloneArray(hiddenSchoolCourses),
      officialExams: backupCloneArray(officialExams),
      customExams: backupCloneArray(customExams),
      examFetchedAt: examFetchedAt ?? null,
      tasks: backupCloneArray(tasks),
      grades: backupCloneArray(grades),
      gradeFetchedAt: gradeFetchedAt ?? null,
      reminderSettings: backupCloneObject(reminderSettings),
      automationSettings: backupCloneObject(automationSettings),
      courseNotes: backupCloneObject(courseNotes) || {},
      themeMode:
        themeMode === "light" || themeMode === "dark" || themeMode === "system"
          ? themeMode
          : "system",
      weekendMode:
        weekendMode === "show" || weekendMode === "hide" || weekendMode === "auto"
          ? weekendMode
          : "auto",
    },
  };
}

export function parseBackupPayload(rawText, { localRecovery = false } = {}) {
  let parsed;
  try {
    parsed = JSON.parse(String(rawText || "").replace(/^\uFEFF/, "").trim());
  } catch {
    throw new Error("备份文件不是有效的 JSON 格式");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("备份文件格式无效");
  }
  if (parsed.app !== BACKUP_APP_ID) {
    throw new Error("这不是广工课表的备份文件");
  }
  const schemaVersion = Number(parsed.schemaVersion);
  if (!Number.isInteger(schemaVersion) || schemaVersion < 1 || schemaVersion > BACKUP_SCHEMA_VERSION) {
    throw new Error("备份文件版本不受支持");
  }
  const rawData = parsed.data;
  if (!rawData || typeof rawData !== "object" || Array.isArray(rawData)) {
    throw new Error("备份文件缺少数据内容");
  }

  const collections=["rawSchoolCourses","customCourseRules","hiddenSchoolCourses","officialExams","customExams","tasks","grades"];
  // Validate both spellings before resolving the legacy alias. Null is not an empty list.
  for(const key of ["rawSchoolCourses","schoolCourses"]){
    if(Object.prototype.hasOwnProperty.call(rawData,key)&&!Array.isArray(rawData[key]))
      throw new Error("备份内容缺失或损坏："+key);
  }
  const content=collections.map(k=>k==="rawSchoolCourses"?rawData[k]??rawData.schoolCourses:rawData[k]);
  for(const [i,list] of content.entries()){
    if(list===undefined)continue;
    if(!Array.isArray(list)||list.some(v=>!(i===2&&typeof v==="string")&&(!v||typeof v!=="object"||Array.isArray(v))))
      throw new Error("备份内容缺失或损坏："+collections[i]);
  }
  for(const key of ["courseNotes","reminderSettings","automationSettings","anchor"]){
    const value=rawData[key];
    if(value!=null&&(typeof value!=="object"||Array.isArray(value)))throw new Error("备份内容损坏："+key);
  }
  if(Object.entries(rawData.courseNotes||{}).some(([name,text])=>!name.trim()||typeof text!=="string"||!text.trim()))
    throw new Error("备份课程笔记格式错误");
  // Only internal snapshots can represent an empty library before the first import.
  const emptySnapshot=localRecovery && collections.every(k=>Array.isArray(rawData[k])) &&
    ["system","light","dark"].includes(rawData.themeMode) && ["auto","show","hide"].includes(rawData.weekendMode);
  if(!emptySnapshot&&!content.some(list=>list?.length)&&!Object.keys(rawData.courseNotes||{}).length)
    throw new Error("备份没有可恢复的记录，已保留本地数据");
  if(rawData.semester&&!/^\d{6}$/.test(rawData.semester))throw new Error("备份学期无效");
  const rawSchoolCourses = backupCloneArray(rawData.rawSchoolCourses ?? rawData.schoolCourses);
  const customCourseRules = backupCloneArray(rawData.customCourseRules);
  const hiddenSchoolCourses = backupCloneArray(rawData.hiddenSchoolCourses);
  const officialExams = backupCloneArray(rawData.officialExams);
  const customExams = backupCloneArray(rawData.customExams);
  const tasks = backupCloneArray(rawData.tasks);
  const grades = backupCloneArray(rawData.grades);
  const reminderSettings = backupCloneObject(rawData.reminderSettings);
  const automationSettings = backupCloneObject(rawData.automationSettings);
  const courseNotes = backupCloneObject(rawData.courseNotes) || {};
  const anchor = backupCloneObject(rawData.anchor);
  const semester = typeof rawData.semester === "string" ? rawData.semester : "";
  const fetchedAt = rawData.fetchedAt ?? null;
  const examFetchedAt = rawData.examFetchedAt ?? null;
  const gradeFetchedAt = rawData.gradeFetchedAt ?? null;
  const themeMode =
    rawData.themeMode === "light" || rawData.themeMode === "dark" || rawData.themeMode === "system"
      ? rawData.themeMode
      : "system";
  const weekendMode =
    rawData.weekendMode === "show" || rawData.weekendMode === "hide" || rawData.weekendMode === "auto"
      ? rawData.weekendMode
      : "auto";

  const pendingTaskCount = tasks.filter((item) => !item?.done && !item?.completed).length;

  return {
    exportedAt: typeof parsed.exportedAt === "string" ? parsed.exportedAt : "",
    supplied:Object.keys(rawData).filter(k=>{
      const school=Array.isArray(rawData.rawSchoolCourses)||Array.isArray(rawData.schoolCourses);
      if(["semester","anchor","fetchedAt","hiddenSchoolCourses"].includes(k))return school;
      if(k==="examFetchedAt")return Array.isArray(rawData.officialExams);
      if(k==="gradeFetchedAt")return Array.isArray(rawData.grades);
      return true;
    }),
    summary: {
      schoolCourseCount: rawSchoolCourses.length,
      customCourseCount: customCourseRules.length,
      courseCount: rawSchoolCourses.length + customCourseRules.length,
      hiddenCourseCount: hiddenSchoolCourses.length,
      examCount: officialExams.length + customExams.length,
      customExamCount: customExams.length,
      taskCount: tasks.length,
      pendingTaskCount,
      gradeCount: grades.length,
    },
    data: {
      semester,
      rawSchoolCourses,
      anchor,
      fetchedAt,
      customCourseRules,
      hiddenSchoolCourses,
      officialExams,
      customExams,
      examFetchedAt,
      tasks,
      grades,
      gradeFetchedAt,
      reminderSettings,
      automationSettings,
      courseNotes,
      themeMode,
      weekendMode,
    },
  };
}

function backupDateAtMidnight(value) {
  const date = new Date(value);
  date.setHours(0, 0, 0, 0);
  return date;
}

export function buildAutoDndWindows({
  courses = [],
  anchor = null,
  exams = [],
  now = new Date(),
  daysAhead = 150,
  includeExams = true,
} = {}) {
  const nowMs = new Date(now).getTime();
  const horizonMs = nowMs + Math.max(1, Number(daysAhead) || 150) * 24 * 60 * 60 * 1000;
  const monday = anchor?.monday ? backupDateAtMidnight(anchor.monday) : null;
  const hasValidAnchor =
    monday && !Number.isNaN(monday.getTime()) && Number(anchor?.week);

  const windows = [];

  for (const course of courses || []) {
    const week = Number(course?.week);
    const weekday = Number(course?.weekday);
    const startPeriod = Number(course?.startPeriod);
    const endPeriod = Number(course?.endPeriod);
    const startClock = clockForPeriod(startPeriod, "start");
    const endClock = clockForPeriod(endPeriod, "end") || startClock;
    if (!week || weekday < 1 || weekday > 7 || !startClock || !endClock) continue;

    const [startHour, startMinute] = startClock.split(":").map(Number);
    const [endHour, endMinute] = endClock.split(":").map(Number);
    const explicitDate = parseDateKey(course?.dateKey);
    if (!explicitDate && !hasValidAnchor) continue;

    const startDate = explicitDate
      ? new Date(
          explicitDate.getFullYear(),
          explicitDate.getMonth(),
          explicitDate.getDate(),
          startHour,
          startMinute,
          0,
          0,
        )
      : new Date(
          monday.getFullYear(),
          monday.getMonth(),
          monday.getDate() + (week - Number(anchor.week)) * 7 + weekday - 1,
          startHour,
          startMinute,
          0,
          0,
        );
    const endDate = new Date(
      startDate.getFullYear(),
      startDate.getMonth(),
      startDate.getDate(),
      endHour,
      endMinute,
      0,
      0,
    );
    const startAt = startDate.getTime();
    const endAt = endDate.getTime();
    if (!Number.isFinite(startAt) || !Number.isFinite(endAt) || endAt <= startAt) continue;
    if (endAt <= nowMs || startAt > horizonMs) continue;
    windows.push({ startAt, endAt });
  }

  if (includeExams) {
    for (const exam of exams || []) {
      const startAt = Number(exam?.startAt);
      if (!Number.isFinite(startAt)) continue;
      const rawEnd = Number(exam?.endAt);
      const endAt =
        Number.isFinite(rawEnd) && rawEnd > startAt
          ? rawEnd
          : startAt + 2 * 60 * 60 * 1000;
      if (endAt <= nowMs || startAt > horizonMs) continue;
      windows.push({ startAt, endAt });
    }
  }

  windows.sort((a, b) => a.startAt - b.startAt || a.endAt - b.endAt);
  const merged = [];
  const MERGE_GAP_MS = 2 * 60 * 1000;
  for (const item of windows) {
    const prev = merged[merged.length - 1];
    if (prev && item.startAt <= prev.endAt + MERGE_GAP_MS) {
      prev.endAt = Math.max(prev.endAt, item.endAt);
    } else {
      merged.push({ startAt: item.startAt, endAt: item.endAt });
    }
  }
  return merged;
}
