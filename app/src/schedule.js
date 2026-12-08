const DAY_NAMES = ["", "周一", "周二", "周三", "周四", "周五", "周六", "周日"];
export const PERIOD_TIMES = [
  { period: 1, start: "08:30", end: "09:15" },
  { period: 2, start: "09:20", end: "10:05" },
  { period: 3, start: "10:25", end: "11:10" },
  { period: 4, start: "11:15", end: "12:00" },
  { period: 5, start: "13:50", end: "14:35" },
  { period: 6, start: "14:40", end: "15:25" },
  { period: 7, start: "15:30", end: "16:15" },
  { period: 8, start: "16:30", end: "17:15" },
  { period: 9, start: "17:20", end: "18:05" },
  { period: 10, start: "18:30", end: "19:15" },
  { period: 11, start: "19:20", end: "20:05" },
  { period: 12, start: "20:10", end: "20:55" },
];

export function repairJson(text) {
  let output = "";
  let inString = false;
  let escaped = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];

    if (!inString) {
      if (char === '"') inString = true;
      output += char;
      continue;
    }

    if (escaped) {
      escaped = false;
      output += char;
      continue;
    }

    if (char === "\\") {
      escaped = true;
      output += char;
      continue;
    }

    if (char === '"') {
      let nextIndex = index + 1;
      while (nextIndex < text.length && /\s/.test(text[nextIndex])) {
        nextIndex += 1;
      }
      const nextChar = text[nextIndex];
      if (nextIndex >= text.length || [",", "}", ":", "]"].includes(nextChar)) {
        inString = false;
        output += char;
      } else {
        output += '\\"';
      }
      continue;
    }

    output += char;
  }

  return output;
}

export function parseApiResponse(text) {
  const cleaned = String(text || "").replace(/^\uFEFF/, "");
  const payload = JSON.parse(repairJson(cleaned));
  if (!Array.isArray(payload) || !Array.isArray(payload[0])) {
    throw new Error("课表接口返回了无法识别的数据格式");
  }
  return payload;
}

export function mergeSemesterWithWeek(fullText, weekText) {
  const fullPayload = parseApiResponse(fullText);
  const weekPayload = parseApiResponse(weekText);
  const weekCourse = (weekPayload[0] || []).find((record) => Number(record.zc) > 0);
  const week = Number(weekCourse?.zc || 0);
  return {
    records: fullPayload[0] || [],
    calendarRows: weekPayload[1] || [],
    week,
  };
}

function addPeriod(periods, value) {
  const period = Number(value);
  if (Number.isInteger(period) && period > 0 && period <= 12) periods.add(period);
}

function addPeriodRange(periods, start, end) {
  const first = Number(start);
  const last = Number(end);
  if (!Number.isInteger(first) || !Number.isInteger(last) || first <= 0 || last <= 0) return;
  const from = Math.min(first, last);
  const to = Math.max(first, last);
  if (to - from > 24) return;
  for (let period = from; period <= to; period += 1) addPeriod(periods, period);
}

function addCompactPeriods(periods, token) {
  if (token.length <= 2) {
    addPeriod(periods, token);
    return;
  }

  const pairs = [];
  for (let index = 0; index + 1 < token.length; index += 2) {
    const pair = token.slice(index, index + 2);
    if (!/^\d{2}$/.test(pair)) break;
    pairs.push(Number(pair));
  }
  if (pairs.length > 0 && pairs.length * 2 === token.length && pairs.every((period) => period > 0 && period <= 12)) {
    for (const period of pairs) addPeriod(periods, period);
    return;
  }

  if ([...token].every((digit) => digit >= "1" && digit <= "9")) {
    for (const digit of token) addPeriod(periods, digit);
    return;
  }

  // Handle mixed compact strings such as "8910" or "91011".
  const parsed = [];
  let cursor = 0;
  while (cursor < token.length) {
    if (cursor + 1 < token.length) {
      const two = Number(token.slice(cursor, cursor + 2));
      if (two >= 10 && two <= 12) {
        parsed.push(two);
        cursor += 2;
        continue;
      }
    }
    const one = Number(token[cursor]);
    if (one >= 1 && one <= 9) {
      parsed.push(one);
      cursor += 1;
      continue;
    }
    return;
  }
  for (const period of parsed) addPeriod(periods, period);
}

/**
 * Read periods from one or more API fields. GDUT has used jcdm2 and jcdm
 * together in different rows, and some rows use a compact 01020304 form.
 */
export function parsePeriods(...values) {
  const periods = new Set();
  for (const value of values) {
    const text = Array.isArray(value) ? value.join(",") : String(value || "");
    if (!text) continue;

    const normalized = text
      .replace(/[０-９]/g, (digit) => String.fromCharCode(digit.charCodeAt(0) - 0xfee0))
      .replace(/[，,；;、]/g, " ")
      .replace(/[—–－~～至到]/g, "-");

    let remaining = normalized;
    for (const match of normalized.matchAll(/(?:^|[^0-9])(\d{1,2})\s*-\s*(\d{1,2})(?=[^0-9]|$)/g)) {
      addPeriodRange(periods, match[1], match[2]);
      remaining = remaining.replace(match[0], " ");
    }

    for (const token of remaining.split(/[^0-9]+/)) {
      if (token) addCompactPeriods(periods, token);
    }
  }
  return [...periods].sort((left, right) => left - right);
}

function crossesSessionBreak(leftEnd, rightStart) {
  return (leftEnd === 4 && rightStart === 5) || (leftEnd === 9 && rightStart === 10);
}

function periodsTouch(left, right) {
  if (!left.length || !right.length) return false;
  const leftSet = new Set(left);
  if (right.some((period) => leftSet.has(period))) return true;
  const leftMin = Math.min(...left);
  const leftMax = Math.max(...left);
  const rightMin = Math.min(...right);
  const rightMax = Math.max(...right);
  if (leftMax + 1 === rightMin) return !crossesSessionBreak(leftMax, rightMin);
  if (rightMax + 1 === leftMin) return !crossesSessionBreak(rightMax, leftMin);
  return false;
}

function mergePeriodLists(left, right) {
  return [...new Set([...left, ...right])].sort((a, b) => a - b);
}

function mergeCourseContent(left, right) {
  const values = [left, right].map((value) => String(value || "").trim()).filter(Boolean);
  return [...new Set(values)].join("\n");
}

function mergeCourseRecords(courses) {
  const ordered = [...courses].sort(
    (left, right) =>
      left.week - right.week ||
      left.weekday - right.weekday ||
      left.startPeriod - right.startPeriod ||
      left.endPeriod - right.endPeriod ||
      String(left.id || "").localeCompare(String(right.id || "")),
  );
  const result = [];
  for (const course of ordered) {
    if (!course.periods.length) {
      result.push(course);
      continue;
    }

    const key = [
      course.week,
      course.weekday,
      course.name,
      course.teacher,
      course.room,
    ].join("\u001f");
    const existing = result.find(
      (candidate) =>
        candidate._mergeKey === key && periodsTouch(candidate.periods, course.periods),
    );
    if (!existing) {
      result.push({ ...course, _mergeKey: key });
      continue;
    }

    existing.periods = mergePeriodLists(existing.periods, course.periods);
    existing.startPeriod = existing.periods[0];
    existing.endPeriod = existing.periods[existing.periods.length - 1];
    existing.content = mergeCourseContent(existing.content, course.content);
  }

  return result
    .map(({ _mergeKey, ...course }) => course)
    .sort(
      (left, right) =>
        left.week - right.week ||
        left.weekday - right.weekday ||
        left.startPeriod - right.startPeriod ||
        left.name.localeCompare(right.name, "zh-CN"),
    );
}

export function normalizeCourses(records) {
  const normalized = records.map((record) => {
    const periods = parsePeriods(record.jcdm2, record.jcdm);

    return {
      id: String(record.dgksdm || `${record.zc}-${record.xq}-${periods.join(",")}-${record.kcmc}`),
      name: String(record.kcmc || "未命名课程").trim(),
      teacher: String(record.teaxms || "").trim(),
      weekday: Number(record.xq || 0),
      periods,
      startPeriod: periods.length ? Math.min(...periods) : 0,
      endPeriod: periods.length ? Math.max(...periods) : 0,
      week: Number(record.zc || 0),
      room: String(record.jxcdmc || "").trim(),
      classes: String(record.jxbmc || "").trim(),
      teachingType: String(record.jxhjmc || "").trim(),
      content: String(record.sknrjj || "").trim(),
      source: "school",
    };
  });
  return mergeCourseRecords(normalized);
}

export function serializeCourses(courses) {
  return courses.map((course) => ({
    dgksdm: course.id,
    kcmc: course.name,
    teaxms: course.teacher,
    xq: String(course.weekday),
    jcdm2: course.periods.map((period) => String(period).padStart(2, "0")).join(","),
    zc: String(course.week),
    jxcdmc: course.room,
    jxbmc: course.classes,
    jxhjmc: course.teachingType,
    sknrjj: course.content,
  }));
}

export function groupByWeek(courses) {
  const weeks = new Map();
  for (const course of courses) {
    if (!weeks.has(course.week)) weeks.set(course.week, []);
    weeks.get(course.week).push(course);
  }
  for (const weekCourses of weeks.values()) {
    weekCourses.sort(
      (a, b) => a.weekday - b.weekday || a.startPeriod - b.startPeriod || a.name.localeCompare(b.name, "zh-CN"),
    );
  }
  return weeks;
}

export function coursesForWeek(courses, week) {
  return courses
    .filter((course) => course.week === Number(week))
    .sort((a, b) => a.weekday - b.weekday || a.startPeriod - b.startPeriod);
}

export function getWeekAnchor(calendarRows) {
  for (const row of calendarRows) {
    const weekday = Number(row.xqmc);
    if (Number.isInteger(weekday) && weekday >= 1 && weekday <= 7 && row.rq) {
      const match = String(row.rq).match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (!match) continue;
      const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
      const monday = new Date(date);
      monday.setDate(monday.getDate() - (weekday - 1));
      return monday;
    }
  }
  return null;
}

export function detectCurrentWeek(courses, today = new Date(), anchor = null) {
  const availableWeeks = [...new Set(courses.map((course) => course.week).filter(Boolean))].sort((a, b) => a - b);
  if (!availableWeeks.length) return null;

  if (anchor?.week && anchor?.monday) {
    const anchorMonday = dateAtMidnight(anchor.monday);
    if (!Number.isNaN(anchorMonday.getTime())) {
      const diffDays = Math.floor(
        (Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()) -
          Date.UTC(anchorMonday.getFullYear(), anchorMonday.getMonth(), anchorMonday.getDate())) /
          86_400_000,
      );
      const calculated = anchor.week + Math.floor(diffDays / 7);
      if (availableWeeks.includes(calculated)) return calculated;
      return availableWeeks.reduce((nearest, week) =>
        Math.abs(week - calculated) < Math.abs(nearest - calculated) ? week : nearest,
      );
    }
  }

  const weekAnchor = fallbackAcademicStartMonday(today);
  const diffDays = Math.floor(
    (Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()) -
      Date.UTC(weekAnchor.getFullYear(), weekAnchor.getMonth(), weekAnchor.getDate())) /
      86_400_000,
  );
  const calculated = Math.max(1, Math.floor(diffDays / 7) + 1);

  if (availableWeeks.includes(calculated)) return calculated;
  return availableWeeks.reduce((nearest, week) =>
    Math.abs(week - calculated) < Math.abs(nearest - calculated) ? week : nearest,
  );
}

function fallbackAcademicStartMonday(today = new Date()) {
  const year = today.getFullYear();
  const month = today.getMonth() + 1;
  const reference =
    month >= 8
      ? new Date(year, 8, 1)
      : month === 1
        ? new Date(year - 1, 8, 1)
        : new Date(year, 2, 1);
  return getFirstWeekMonday(reference);
}

export function getFirstWeekMonday(today = new Date()) {
  const date = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const day = date.getDay();
  const offset = day === 0 ? 6 : day - 1;
  date.setDate(date.getDate() - offset);
  return date;
}

export function formatCourseTime(course) {
  if (!course.periods.length) return DAY_NAMES[course.weekday] || "";
  return `${DAY_NAMES[course.weekday] || ""} 第${course.startPeriod}-${course.endPeriod}节`;
}

function clockForPeriod(period, edge) {
  return PERIOD_TIMES.find((item) => item.period === Number(period))?.[edge] || "";
}

function uniqueValues(values) {
  return [...new Set(values.filter(Boolean))];
}

function boundedInteger(value, minimum, maximum, fallback) {
  if (value === null || value === undefined || value === "") return fallback;
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(maximum, Math.max(minimum, Math.round(number)));
}

function reminderClock(value, fallback = { hour: 18, minute: 0 }) {
  const match = String(value || "").match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return fallback;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return fallback;
  return { hour, minute };
}

export function localDateKey(date) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function parseDateKey(value) {
  const match = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (
    date.getFullYear() !== Number(match[1]) ||
    date.getMonth() !== Number(match[2]) - 1 ||
    date.getDate() !== Number(match[3])
  ) {
    return null;
  }
  return date;
}

function dateAtMidnight(value) {
  if (typeof value === "string") {
    const parsed = parseDateKey(value.trim());
    if (parsed) return parsed;
  }
  const date = new Date(value);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function mondayAtMidnight(value) {
  const date = dateAtMidnight(value);
  const weekday = date.getDay() || 7;
  date.setDate(date.getDate() - weekday + 1);
  return date;
}

function dateForWeekday(anchor, week, weekday) {
  if (!anchor?.monday || !Number(anchor.week)) return null;
  const monday = mondayAtMidnight(anchor.monday);
  const date = new Date(monday);
  date.setDate(
    date.getDate() + (Number(week) - Number(anchor.week)) * 7 + Number(weekday) - 1,
  );
  return date;
}

export function academicWeekForDate(value, anchor) {
  if (!anchor?.monday || !Number(anchor.week)) return null;
  const monday = mondayAtMidnight(value);
  const anchorMonday = mondayAtMidnight(anchor.monday);
  if (Number.isNaN(monday.getTime()) || Number.isNaN(anchorMonday.getTime())) {
    return null;
  }
  const diffDays = Math.round(
    (Date.UTC(monday.getFullYear(), monday.getMonth(), monday.getDate()) -
      Date.UTC(
        anchorMonday.getFullYear(),
        anchorMonday.getMonth(),
        anchorMonday.getDate(),
      )) /
      86_400_000,
  );
  return Number(anchor.week) + Math.floor(diffDays / 7);
}

export function schoolOccurrenceKey(course) {
  const datePart = course?.dateKey || `${course?.week || 0}-${course?.weekday || 0}`;
  return [
    "school",
    course?.id || course?.name || "course",
    datePart,
    course?.periods?.join("-") || `${course?.startPeriod || 0}-${course?.endPeriod || 0}`,
  ].join(":");
}

export function materializeSchoolCourses(courses, anchor) {
  return (courses || [])
    .map((course) => {
      const date = dateForWeekday(anchor, course.week, course.weekday);
      const dateKey = date ? localDateKey(date) : course.dateKey || "";
      const materialized = {
        ...course,
        source: "school",
        dateKey,
      };
      materialized.schoolOccurrenceKey = schoolOccurrenceKey(materialized);
      return materialized;
    })
    .filter((course) => Number(course.week) > 0 && Number(course.weekday) > 0);
}

function customRuleDateRange(rule) {
  const start = parseDateKey(rule?.startDate);
  const end = rule?.repeat ? parseDateKey(rule?.endDate) : parseDateKey(rule?.startDate);
  if (!start || !end || end < start) return [];
  const dates = [];
  const cursor = new Date(start);
  const finalAt = end.getTime();
  const step = rule?.repeat ? 7 : 1;
  while (cursor.getTime() <= finalAt && dates.length <= 60) {
    dates.push(new Date(cursor));
    cursor.setDate(cursor.getDate() + step);
  }
  return dates;
}

export function expandCustomCourseRule(rule, anchor) {
  if (!rule?.id || !rule?.name || !Number(rule.startPeriod)) return [];
  const excluded = new Set((rule.excludedDates || []).map(String));
  const startPeriod = Number(rule.startPeriod);
  const endPeriod = Math.max(startPeriod, Number(rule.endPeriod) || startPeriod);
  const periods = [];
  for (let period = startPeriod; period <= endPeriod; period += 1) periods.push(period);

  return customRuleDateRange(rule)
    .filter((date) => !excluded.has(localDateKey(date)))
    .map((date) => {
      const dateKey = localDateKey(date);
      const weekday = date.getDay() || 7;
      return {
        id: `custom:${rule.id}:${dateKey}`,
        name: String(rule.name).trim(),
        teacher: String(rule.teacher || "").trim(),
        weekday,
        periods,
        startPeriod,
        endPeriod,
        week: academicWeekForDate(date, anchor) || 0,
        room: String(rule.room || "").trim(),
        classes: "",
        teachingType: "自定义课程",
        content: String(rule.note || "").trim(),
        source: "custom",
        customRuleId: rule.id,
        recurring: Boolean(rule.repeat),
        recurrenceStart: rule.startDate,
        recurrenceEnd: rule.endDate || rule.startDate,
        dateKey,
      };
    })
    .filter((course) => course.week > 0);
}

export function buildVisibleCourseOccurrences(
  schoolCourses,
  customRules,
  hiddenSchoolKeys = [],
  anchor = null,
) {
  const hidden = new Set(
    (hiddenSchoolKeys || []).map((entry) =>
      typeof entry === "string" ? entry : entry?.key,
    ),
  );
  const school = materializeSchoolCourses(schoolCourses, anchor).filter(
    (course) => !hidden.has(course.schoolOccurrenceKey),
  );
  const custom = (customRules || []).flatMap((rule) =>
    expandCustomCourseRule(rule, anchor),
  );
  return [...school, ...custom].sort(
    (left, right) =>
      String(left.dateKey || "").localeCompare(String(right.dateKey || "")) ||
      Number(left.startPeriod) - Number(right.startPeriod) ||
      String(left.name || "").localeCompare(String(right.name || ""), "zh-CN"),
  );
}

function periodsOverlap(left, right) {
  const leftSet = new Set(left || []);
  return (right || []).some((period) => leftSet.has(Number(period)));
}

export function findCustomCourseConflicts(
  rule,
  schoolCourses,
  customRules,
  anchor,
  hiddenSchoolKeys = [],
) {
  const candidate = expandCustomCourseRule(rule, anchor);
  const hidden = new Set(
    (hiddenSchoolKeys || []).map((entry) =>
      typeof entry === "string" ? entry : entry?.key,
    ),
  );
  const school = materializeSchoolCourses(schoolCourses, anchor).filter(
    (course) => !hidden.has(course.schoolOccurrenceKey),
  );
  const existingCustom = (customRules || [])
    .filter((existing) => existing.id !== rule.id)
    .flatMap((existing) => expandCustomCourseRule(existing, anchor));
  const conflicts = [];

  for (const occurrence of candidate) {
    const occSet = new Set(occurrence.periods || []);
    for (const existing of [...school, ...existingCustom]) {
      if (existing.dateKey !== occurrence.dateKey) continue;
      const overlap = (existing.periods || [])
        .map(Number)
        .filter((period) => occSet.has(period))
        .sort((a, b) => a - b);
      if (!overlap.length) continue;
      conflicts.push({
        source: existing.source,
        course: existing.name,
        dateKey: occurrence.dateKey,
        startPeriod: overlap[0],
        endPeriod: overlap[overlap.length - 1],
      });
    }
  }
  return conflicts.sort(
    (left, right) =>
      left.dateKey.localeCompare(right.dateKey) ||
      left.startPeriod - right.startPeriod ||
      left.course.localeCompare(right.course, "zh-CN"),
  );
}

export function describeCourseConflict(conflict) {
  const period =
    Number(conflict.startPeriod) === Number(conflict.endPeriod)
      ? `第${conflict.startPeriod}节`
      : `第${conflict.startPeriod}-${conflict.endPeriod}节`;
  const source = conflict.source === "custom" ? "自定义课程" : "学校课程";
  return `${conflict.dateKey} ${period} 与${source}《${conflict.course}》冲突`;
}

/**
 * Turn normalized course records into absolute, grouped reminder events.
 * endAt intentionally means the time the reminder should disappear
 * (afterStartMinutes after the course starts), not the end of the course.
 */
export function buildCourseEvents(
  courses,
  anchor,
  now = new Date(),
  options = {},
) {
  const monday = anchor?.monday ? dateAtMidnight(anchor.monday) : null;
  const hasValidAnchor =
    monday && !Number.isNaN(monday.getTime()) && Number(anchor?.week);

  const nowMs = new Date(now).getTime();
  const groups = new Map();
  const leadMinutes = boundedInteger(options?.leadMinutes, 0, 60, 30);
  const afterStartMinutes = boundedInteger(
    options?.afterStartMinutes,
    0,
    15,
    5,
  );

  for (const course of courses || []) {
    const week = Number(course.week);
    const weekday = Number(course.weekday);
    const startPeriod = Number(course.startPeriod);
    const endPeriod = Number(course.endPeriod);
    const startClock = clockForPeriod(startPeriod, "start");
    const endClock = clockForPeriod(endPeriod, "end") || startClock;
    if (!week || weekday < 1 || weekday > 7 || !startClock) continue;

    const [hour, minute] = startClock.split(":").map(Number);
    const explicitDate = parseDateKey(course.dateKey);
    if (!explicitDate && !hasValidAnchor) continue;
    const date = explicitDate
      ? new Date(
          explicitDate.getFullYear(),
          explicitDate.getMonth(),
          explicitDate.getDate(),
          hour,
          minute,
          0,
          0,
        )
      : new Date(
          monday.getFullYear(),
          monday.getMonth(),
          monday.getDate() + (week - Number(anchor.week)) * 7 + weekday - 1,
          hour,
          minute,
          0,
          0,
        );
    if (Number.isNaN(date.getTime())) continue;

    const startAt = date.getTime();
    const endAt = startAt + afterStartMinutes * 60 * 1000;
    const expireAt =
      leadMinutes === 0 && afterStartMinutes === 0
        ? startAt + 60 * 1000
        : endAt;
    if (expireAt <= nowMs) continue;

    const key = String(startAt);
    if (!groups.has(key)) {
      groups.set(key, { startAt, endAt, expireAt, courses: [] });
    }
    groups.get(key).courses.push({
      name: course.name,
      teacher: course.teacher,
      room: course.room,
      startPeriod,
      endPeriod,
      startTime: startClock,
      endTime: endClock,
      source: course.source || "school",
      dateKey: course.dateKey || "",
    });
  }

  return [...groups.values()]
    .sort((left, right) => left.startAt - right.startAt)
    .map((group) => {
      const names = uniqueValues(group.courses.map((course) => course.name));
      const rooms = uniqueValues(group.courses.map((course) => course.room));
      const timeRanges = uniqueValues(
        group.courses.map((course) => `${course.startTime}-${course.endTime}`),
      );
      const content = [timeRanges.join(" / "), rooms.join(" / "), names.join("、")]
        .filter(Boolean)
        .join(" · ");
      const timeLabel = timeRanges.join(" / ");
      const room = rooms.join(" / ");
      const name = names.join("、");
      const first = group.courses[0];
      const periodLabel =
        first.startPeriod === first.endPeriod
          ? `第${first.startPeriod}节`
          : `第${first.startPeriod}-${first.endPeriod}节`;

      return {
        id: `focus-${group.startAt}`,
        kind: "course",
        title: "即将上课",
        content,
        timeLabel,
        room,
        course: name,
        periodLabel,
        startAt: group.startAt,
        endAt: group.endAt,
        expireAt: group.expireAt,
        anchorTitle: `${name} · ${timeLabel}`,
        notifyAt: group.startAt - leadMinutes * 60 * 1000,
        courses: group.courses,
        dateKey: localDateKey(new Date(group.startAt)),
        source: group.courses.some((course) => course.source === "custom")
          ? group.courses.every((course) => course.source === "custom")
            ? "custom"
            : "mixed"
          : "school",
      };
    });
}

/**
 * Build the daily reminder for tomorrow's classes. The expanded island only
 * needs course names, so times and rooms are deliberately left out.
 */
export function buildDailyCourseReminderEvents(
  courses,
  anchor,
  now = new Date(),
  days = 30,
  options = {},
) {
  const displayMinutes = boundedInteger(options?.displayMinutes, 1, 30, 10);
  const clock = reminderClock(options?.reminderTime);
  const groupedCourses = new Map();
  for (const course of courses || []) {
    let dateKey = course.dateKey;
    if (!dateKey && anchor?.monday) {
      const date = dateForWeekday(anchor, course.week, course.weekday);
      dateKey = date ? localDateKey(date) : "";
    }
    if (!dateKey) continue;
    if (!groupedCourses.has(dateKey)) groupedCourses.set(dateKey, []);
    groupedCourses.get(dateKey).push(course);
  }

  if (!groupedCourses.size) return [];

  const periodRangeLabel = (course) => {
    const start = Math.max(1, Number(course.startPeriod) || 1);
    const end = Math.max(start, Number(course.endPeriod) || start);
    return start === end ? `${start}节` : `${start}-${end}节`;
  };

  const firstCourseMeta = (rows) => {
    if (!rows.length) return { period: "", start: "" };
    const first = rows[0];
    const startIdx = Math.max(1, Math.min(PERIOD_TIMES.length, Number(first.startPeriod) || 1));
    return {
      period: periodRangeLabel(first),
      start: PERIOD_TIMES[startIdx - 1]?.start || "",
    };
  };

  const courseGroupsForDate = (date) => {
    const rows = [...(groupedCourses.get(localDateKey(date)) || [])].sort(
      (left, right) => Number(left.startPeriod) - Number(right.startPeriod),
    );
    const formatBucket = (label, list) =>
      uniqueValues(
        list.map((course) => `${label} ${periodRangeLabel(course)} · ${course.name}`),
      );
    const morning = formatBucket(
      "上午",
      rows.filter((course) => Number(course.startPeriod) <= 4),
    );
    const afternoon = formatBucket(
      "下午",
      rows.filter(
        (course) => Number(course.startPeriod) >= 5 && Number(course.startPeriod) <= 9,
      ),
    );
    const evening = formatBucket(
      "晚上",
      rows.filter((course) => Number(course.startPeriod) >= 10),
    );
    const lines = [...morning, ...afternoon, ...evening];
    return { rows, morning, afternoon, evening, lines, first: firstCourseMeta(rows) };
  };

  const detailForDay = (groups) => groups.lines.join("\n");
  const upcomingSuffix = (date) => {
    if (typeof options?.upcomingSummaryForDate !== "function") return "";
    const text = String(options.upcomingSummaryForDate(date) || "").trim();
    return text ? `📌 ${text}` : "";
  };

  const nowDate = new Date(now);
  const firstReminder = new Date(
    nowDate.getFullYear(),
    nowDate.getMonth(),
    nowDate.getDate(),
    clock.hour,
    clock.minute,
    0,
    0,
  );
  if (firstReminder.getTime() <= nowDate.getTime()) {
    firstReminder.setDate(firstReminder.getDate() + 1);
  }

  const events = [];
  const count = Math.max(1, Math.min(Number(days) || 30, 90));
  for (let index = 0; index < count; index += 1) {
    const reminderAt = new Date(firstReminder);
    reminderAt.setDate(firstReminder.getDate() + index);
    const target = new Date(
      reminderAt.getFullYear(),
      reminderAt.getMonth(),
      reminderAt.getDate() + 1,
    );
    const notifyAt = reminderAt.getTime();

    if (reminderAt.getDay() === 5) {
      const saturday = new Date(target);
      const sunday = new Date(
        target.getFullYear(),
        target.getMonth(),
        target.getDate() + 1,
      );
      const saturdayGroups = courseGroupsForDate(saturday);
      const sundayGroups = courseGroupsForDate(sunday);
      if (!saturdayGroups.rows.length && !sundayGroups.rows.length) continue;
      const names = uniqueValues([
        ...saturdayGroups.rows.map((course) => course.name),
        ...sundayGroups.rows.map((course) => course.name),
      ]);
      const totalWeekend = saturdayGroups.lines.length + sundayGroups.lines.length;
      const firstWeekend = saturdayGroups.rows.length
        ? saturdayGroups.first
        : sundayGroups.first;
      events.push({
        id: `course-weekend-${localDateKey(saturday)}`,
        kind: "course-day",
        title: `周末共 ${totalWeekend} 门课程`,
        startAt: notifyAt,
        endAt: notifyAt + displayMinutes * 60 * 1000,
        notifyAt,
        expireAt: notifyAt + displayMinutes * 60 * 1000,
        chipLeft: `周末 ${totalWeekend} 门课`,
        chipRight: firstWeekend.period ? `首节 ${firstWeekend.period}` : "周末有课程安排",
        chipBadge: firstWeekend.start,
        content: [
          saturdayGroups.rows.length ? `周六\n${detailForDay(saturdayGroups)}` : "",
          sundayGroups.rows.length ? `周日\n${detailForDay(sundayGroups)}` : "",
          upcomingSuffix(reminderAt),
        ]
          .filter(Boolean)
          .join("\n\n"),
        courseNames: names,
        targetDate: `${localDateKey(saturday)}/${localDateKey(sunday)}`,
      });
      continue;
    }
    if (reminderAt.getDay() === 6) {
      // Friday 18:00 already covers both Saturday and Sunday.
      continue;
    }

    const targetGroups = courseGroupsForDate(target);
    const hasCourses = targetGroups.rows.length > 0;
    const dayCount = targetGroups.lines.length;
    events.push({
      id: `course-day-${localDateKey(target)}`,
      kind: "course-day",
      title: hasCourses ? `明日共 ${dayCount} 门课程` : "明日无课程",
      startAt: notifyAt,
      endAt: notifyAt + displayMinutes * 60 * 1000,
      notifyAt,
      expireAt: notifyAt + displayMinutes * 60 * 1000,
      chipLeft: hasCourses ? `明日 ${dayCount} 门课` : "明日无课程",
      chipRight: hasCourses
        ? targetGroups.first.period
          ? `首节 ${targetGroups.first.period}`
          : "明天有课程安排"
        : "",
      chipBadge: hasCourses ? targetGroups.first.start : "",
      content: [
        hasCourses ? detailForDay(targetGroups) : "明日无课程",
        upcomingSuffix(reminderAt),
      ]
        .filter(Boolean)
        .join("\n\n"),
      courseNames: uniqueValues(targetGroups.rows.map((course) => course.name)),
      targetDate: localDateKey(target),
    });
  }
  return events;
}

function escapeIcsText(value) {
  return String(value || "")
    .replace(/\\/g, "\\\\")
    .replace(/\r?\n/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
}

export function toIcs(courses, firstWeekMonday = getFirstWeekMonday()) {
  const baseMonday = dateAtMidnight(firstWeekMonday);
  const pad = (value) => String(value).padStart(2, "0");
  const stamp = (date) =>
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}T${pad(date.getUTCHours())}${pad(
      date.getUTCMinutes(),
    )}00Z`;

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//GDUT Schedule//ZH-CN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
  ];

  for (const course of courses) {
    if (!course.week || !course.weekday || !course.startPeriod) continue;
    const startClock = clockForPeriod(course.startPeriod, "start");
    const endClock = clockForPeriod(course.endPeriod, "end");
    if (!startClock || !endClock) continue;
    const explicitDate = parseDateKey(course.dateKey);
    const date = explicitDate
      ? new Date(explicitDate)
      : new Date(baseMonday);
    if (!explicitDate) {
      if (Number.isNaN(date.getTime())) continue;
      date.setDate(baseMonday.getDate() + (course.week - 1) * 7 + (course.weekday - 1));
    }
    const [startHour, startMinute] = startClock.split(":").map(Number);
    const [endHour, endMinute] = endClock.split(":").map(Number);
    const start = new Date(
      date.getFullYear(),
      date.getMonth(),
      date.getDate(),
      startHour,
      startMinute,
      0,
      0,
    );
    const end = new Date(
      date.getFullYear(),
      date.getMonth(),
      date.getDate(),
      endHour,
      endMinute,
      0,
      0,
    );

    const title = `${course.name}${course.teacher ? ` - ${course.teacher}` : ""}`;
    const location =
      course.room ||
      String(course.content || "").split(/[，,。\r\n]/)[0].trim();
    lines.push(
      "BEGIN:VEVENT",
      `UID:${course.id}-${course.week}-${course.weekday}-${course.startPeriod}-${course.endPeriod}@gdut-schedule`,
      `DTSTAMP:${stamp(new Date())}`,
      `DTSTART:${stamp(start)}`,
      `DTEND:${stamp(end)}`,
      `SUMMARY:${escapeIcsText(title)}`,
      `LOCATION:${escapeIcsText(location)}`,
      `DESCRIPTION:${escapeIcsText(`第${course.week}周\n${course.classes || ""}`)}`,
      "END:VEVENT",
    );
  }

  lines.push("END:VCALENDAR");
  return lines.join("\r\n");
}

export function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

/**
 * Maps a finished horizontal drag on the timetable board to a week step.
 * Returns 1 for "next week" (drag left), -1 for "previous week" (drag right)
 * and 0 when the gesture was a tap, a vertical scroll or too slow.
 */
export function swipeWeekDelta({ dx, dy, duration, minDistance = 48, maxDuration = 900 }) {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return 0;
  if (Number.isFinite(duration) && duration > maxDuration) return 0;
  const horizontal = Math.abs(dx);
  if (horizontal < minDistance) return 0;
  if (horizontal < Math.abs(dy) * 1.4) return 0;
  return dx < 0 ? 1 : -1;
}
