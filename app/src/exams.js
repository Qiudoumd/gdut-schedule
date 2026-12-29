const EXAM_FIELDS = {
  id: ["id", "ksid", "examId"],
  course: ["kcmc", "kcmc_mc", "courseName", "course"],
  date: ["ksrq", "ksrq_str", "examDate", "date"],
  time: ["kssj", "kssjms", "examTime", "time"],
  location: ["kscdmc", "kscd", "examRoom", "location"],
  teachers: ["jkteaxms", "jkteaxm", "examTeachers", "teachers", "teacher"],
  campus: ["ksxqmc", "ksxq", "campusName", "campus"],
  form: ["ksxsmc", "ksxs", "ksfsmc", "ksfs", "examForm", "form"],
  week: ["kszc", "ksz", "examWeek", "week"],
  weekday: ["xqmc", "xq", "examWeekday", "weekday"],
  periods: ["ksjcdm", "zyjc", "ksjc", "jcdm", "periods"],
  paperNo: ["sjbh", "kssjbh", "paperNo"],
  arrangementType: ["ksaplxmc", "aplxmc", "aplx", "arrangementType"],
  category: ["kslbmc", "kslb", "category"],
  source: ["source", "examSource"],
  createdAt: ["createdAt"],
};

const WEEKDAY_LABELS = ["", "周一", "周二", "周三", "周四", "周五", "周六", "周日"];
export const EXAM_REMINDER_AFTER_START_MINUTES = 5;
const EXAM_REMINDER_AFTER_START_MS =
  EXAM_REMINDER_AFTER_START_MINUTES * 60 * 1000;

function cleanText(value) {
  if (value == null) return "";
  if (Array.isArray(value)) {
    return value.map(cleanText).filter(Boolean).join("、");
  }
  return String(value).replace(/\s+/g, " ").trim();
}

function field(record, aliases) {
  const lowerCaseRecord = Object.fromEntries(
    Object.entries(record).map(([key, value]) => [key.toLowerCase(), value]),
  );
  for (const alias of aliases) {
    const value = record[alias] ?? lowerCaseRecord[alias.toLowerCase()];
    const text = cleanText(value);
    if (text) return text;
  }
  return "";
}

function pad(value) {
  return String(value).padStart(2, "0");
}

export function parseExamDate(value) {
  const text = cleanText(value);
  if (!text) return "";

  let match = text.match(/(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})/);
  if (!match) match = text.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (!match) return "";

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return "";
  }
  return `${year}-${pad(month)}-${pad(day)}`;
}

function clockParts(value) {
  const normalized = cleanText(value)
    .replace(/[０-９]/g, (digit) => String.fromCharCode(digit.charCodeAt(0) - 0xfee0))
    .replace(/：/g, ":")
    .replace(/[—–－~～至到]/g, "-")
    .replace(/-{3,}/g, "--");

  let match = normalized.match(
    /(\d{1,2})\s*:\s*(\d{1,2})(?:\s*-+\s*(\d{1,2})\s*:\s*(\d{1,2}))?/,
  );
  if (!match) {
    match = normalized.match(/^(\d{2})(\d{2})(?:\s*-+\s*(\d{2})(\d{2}))?$/);
  }
  if (!match) return null;

  const startHour = Number(match[1]);
  const startMinute = Number(match[2]);
  const endHour = match[3] == null ? startHour : Number(match[3]);
  const endMinute = match[4] == null ? startMinute : Number(match[4]);
  if (
    startHour < 0 ||
    startHour > 23 ||
    endHour < 0 ||
    endHour > 23 ||
    startMinute < 0 ||
    startMinute > 59 ||
    endMinute < 0 ||
    endMinute > 59
  ) {
    return null;
  }

  return {
    start: `${pad(startHour)}:${pad(startMinute)}`,
    end: `${pad(endHour)}:${pad(endMinute)}`,
    startMinutes: startHour * 60 + startMinute,
    endMinutes: endHour * 60 + endMinute,
  };
}

export function normalizeExamTime(value) {
  const parsed = clockParts(value);
  if (!parsed) return "";
  return parsed.start === parsed.end ? parsed.start : `${parsed.start}-${parsed.end}`;
}

export function examPeriodRange(exam, periodTimes = []) {
  const parsed = clockParts(exam?.time);
  if (parsed) {
    const startMinutes = parsed.startMinutes;
    const endMinutes =
      parsed.endMinutes > parsed.startMinutes
        ? parsed.endMinutes
        : parsed.startMinutes + 1;
    const overlaps = (periodTimes || [])
      .filter((period) => {
        const periodStart = clockParts(period?.start)?.startMinutes;
        const periodEnd = clockParts(period?.end)?.endMinutes;
        return (
          Number.isFinite(periodStart) &&
          Number.isFinite(periodEnd) &&
          periodStart < endMinutes &&
          periodEnd > startMinutes
        );
      })
      .sort((a, b) => Number(a.period) - Number(b.period));
    if (overlaps.length) {
      return {
        startPeriod: Number(overlaps[0].period),
        endPeriod: Number(overlaps[overlaps.length - 1].period),
      };
    }
  }

  const periodText = cleanText(exam?.periods);
  if (periodText) {
    const nums = [...periodText.matchAll(/\d{1,2}/g)]
      .map((m) => Number(m[0]))
      .filter((n) => n >= 1 && n <= 12);
    if (nums.length) {
      return {
        startPeriod: Math.min(...nums),
        endPeriod: Math.max(...nums),
      };
    }
  }
  return null;
}

function dateParts(value) {
  const canonical = parseExamDate(value);
  if (!canonical) return null;
  const [year, month, day] = canonical.split("-").map(Number);
  return { year, month, day, canonical };
}

function localTimestamp(parts, hour, minute) {
  return new Date(parts.year, parts.month - 1, parts.day, hour, minute, 0, 0).getTime();
}

function weekdayLabel(value) {
  const text = cleanText(value);
  if (!text) return "";
  const numeric = Number(text);
  if (Number.isInteger(numeric) && numeric >= 1 && numeric <= 7) {
    return WEEKDAY_LABELS[numeric];
  }
  return text;
}

function normalizeExam(record, index, forcedSource = null) {
  const date = parseExamDate(field(record, EXAM_FIELDS.date));
  const dateInfo = dateParts(date);
  const timeInfo = clockParts(field(record, EXAM_FIELDS.time));
  const time = timeInfo
    ? timeInfo.start === timeInfo.end
      ? timeInfo.start
      : `${timeInfo.start}-${timeInfo.end}`
    : "";

  let startAt = null;
  let endAt = null;
  if (dateInfo && timeInfo) {
    startAt = localTimestamp(dateInfo, Number(timeInfo.start.slice(0, 2)), Number(timeInfo.start.slice(3, 5)));
    if (timeInfo.end !== timeInfo.start) {
      endAt = localTimestamp(dateInfo, Number(timeInfo.end.slice(0, 2)), Number(timeInfo.end.slice(3, 5)));
      if (endAt < startAt) endAt = startAt;
    }
  }

  const id = field(record, EXAM_FIELDS.id);
  const source =
    forcedSource ||
    (field(record, EXAM_FIELDS.source) === "custom" ? "custom" : "official");
  return {
    id: id || `exam-${index}-${date}-${time}-${field(record, EXAM_FIELDS.course)}`,
    course: field(record, EXAM_FIELDS.course) || "未命名考试",
    date,
    dateLabel: date
      ? `${date.slice(0, 4)}年${Number(date.slice(5, 7))}月${Number(date.slice(8, 10))}日`
      : "日期待定",
    time,
    startAt,
    endAt,
    location: field(record, EXAM_FIELDS.location),
    teachers: field(record, EXAM_FIELDS.teachers),
    campus: field(record, EXAM_FIELDS.campus),
    form: field(record, EXAM_FIELDS.form),
    week: field(record, EXAM_FIELDS.week),
    weekday: weekdayLabel(field(record, EXAM_FIELDS.weekday)),
    periods: field(record, EXAM_FIELDS.periods),
    paperNo: field(record, EXAM_FIELDS.paperNo),
    arrangementType: field(record, EXAM_FIELDS.arrangementType),
    category: field(record, EXAM_FIELDS.category),
    source,
    createdAt: Number(record.createdAt) || null,
  };
}

function dateMidnight(value) {
  const parts = dateParts(value);
  return parts ? new Date(parts.year, parts.month - 1, parts.day).getTime() : null;
}

function examSortTime(exam) {
  if (Number.isFinite(exam?.startAt)) return Number(exam.startAt);
  return dateMidnight(exam?.date) ?? Number.POSITIVE_INFINITY;
}

export function examCountdown(exam, now = new Date()) {
  const nowDate = new Date(now);
  const todayParts = dateParts(
    `${nowDate.getFullYear()}-${pad(nowDate.getMonth() + 1)}-${pad(nowDate.getDate())}`,
  );
  const examDate = dateParts(exam?.date);
  if (!todayParts || !examDate) {
    return { ended: false, days: null, label: "日期待定" };
  }

  const todayUtc = Date.UTC(todayParts.year, todayParts.month - 1, todayParts.day);
  const examUtc = Date.UTC(examDate.year, examDate.month - 1, examDate.day);
  const days = Math.round((examUtc - todayUtc) / 86_400_000);
  const nowMs = nowDate.getTime();
  const ended =
    (Number.isFinite(exam?.endAt) && Number(exam.endAt) <= nowMs) ||
    (!Number.isFinite(exam?.endAt) && days < 0);

  if (ended) return { ended: true, days, label: "已结束" };
  if (days === 0) return { ended: false, days, label: "今天" };
  if (days === 1) return { ended: false, days, label: "明天" };
  if (days > 1) return { ended: false, days, label: `还有 ${days} 天` };
  return { ended: false, days, label: "即将开始" };
}

export function sortExams(exams, now = new Date()) {
  return [...(exams || [])].sort((left, right) => {
    const leftEnded = examCountdown(left, now).ended;
    const rightEnded = examCountdown(right, now).ended;
    if (leftEnded !== rightEnded) return leftEnded ? 1 : -1;

    const leftTime = examSortTime(left);
    const rightTime = examSortTime(right);
    if (leftTime !== rightTime) {
      return leftEnded ? rightTime - leftTime : leftTime - rightTime;
    }
    return String(left.course || "").localeCompare(String(right.course || ""), "zh-CN");
  });
}

function examReminderDetail(exams) {
  return exams
    .map((exam) => {
      const time = [exam.dateLabel, exam.time].filter(Boolean).join(" ");
      return [
        exam.course || "考试提醒",
        time || "时间待定",
        exam.location || "地点待定",
      ].join(" · ");
    })
    .join("\n\n");
}

/**
 * Build two island reminders per exam start time: one at the same clock time on
 * the previous calendar day, and one using the configurable lead time before
 * the exam begins. The same-day island is removed five minutes after the exam
 * starts. Days without an exam intentionally produce no reminder.
 */
export function buildExamReminderEvents(exams, now = new Date(), options = {}) {
  const nowMs = new Date(now).getTime();
  const rawLead = options?.leadMinutes;
  const parsedLeadMinutes =
    rawLead === null || rawLead === undefined || rawLead === ""
      ? Number.NaN
      : Number(rawLead);
  const leadMinutes = Number.isFinite(parsedLeadMinutes)
    ? Math.min(60, Math.max(0, Math.round(parsedLeadMinutes)))
    : 30;
  const groups = new Map();
  const seenKeys = new Set();
  for (const exam of exams || []) {
    const startAt = Number(exam?.startAt);
    const sameDayExpireAt = startAt + EXAM_REMINDER_AFTER_START_MS;
    if (!Number.isFinite(startAt) || sameDayExpireAt <= nowMs) continue;
    const dedupeKey = `${startAt}|${cleanText(exam.course)}|${cleanText(exam.location)}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);
    if (!groups.has(startAt)) groups.set(startAt, []);
    groups.get(startAt).push(exam);
  }

  const events = [];
  for (const [startAt, group] of groups) {
    const names = [...new Set(group.map((exam) => exam.course).filter(Boolean))];
    const dayBefore = new Date(startAt);
    dayBefore.setDate(dayBefore.getDate() - 1);
    const dayBeforeAt = dayBefore.getTime();
    const dayBeforeExpireAt = dayBeforeAt + 10 * 60 * 1000;
    const sameDayExpireAt = startAt + EXAM_REMINDER_AFTER_START_MS;
    const groupEndAt = Math.max(
      startAt + 60 * 60 * 1000,
      ...group.map((exam) =>
        Number.isFinite(Number(exam.endAt)) ? Number(exam.endAt) : 0,
      ),
    );
    const subjectLabel = names.join("、") || "考试提醒";
    const detail = examReminderDetail(group);
    const firstExam = group[0] || {};
    const firstStartClock = String(firstExam.time || "").split("-")[0].trim();

    if (dayBeforeExpireAt > nowMs) {
      events.push({
        id: `exam-day-${startAt}`,
        kind: "exam-day",
        title: "明日考试提醒",
        startAt,
        endAt: groupEndAt,
        notifyAt: dayBeforeAt,
        expireAt: dayBeforeExpireAt,
        chipLeft: "明日有考试安排",
        chipRight: "",
        chipBadge: firstStartClock,
        content: detail,
        examCount: group.length,
      });
    }

    if (sameDayExpireAt > nowMs) {
      events.push({
        id: `exam-soon-${startAt}`,
        kind: "exam-soon",
        title: "考试即将开始",
        startAt,
        endAt: groupEndAt,
        notifyAt: startAt - leadMinutes * 60 * 1000,
        expireAt: sameDayExpireAt,
        chipLeft: subjectLabel,
        chipRight: leadMinutes === 0 ? "现在开考" : `${leadMinutes}分钟后开考`,
        chipBadge: firstStartClock,
        content: detail,
        examCount: group.length,
      });
    }
  }

  return events.sort((left, right) => left.notifyAt - right.notifyAt);
}

export function normalizeExams(records, now = new Date()) {
  const exams = (records || [])
    .filter((record) => record && typeof record === "object" && !Array.isArray(record))
    .map((record, index) => normalizeExam(record, index, "official"))
    .filter((exam) => exam.date || exam.time || exam.location || exam.course !== "未命名考试");
  return sortExams(exams, now);
}

export function normalizeCustomExams(records, now = new Date()) {
  const exams = (records || [])
    .filter((record) => record && typeof record === "object" && !Array.isArray(record))
    .map((record, index) => normalizeExam(record, index, "custom"))
    .filter(
      (exam) =>
        exam.course !== "未命名考试" &&
        (exam.date || exam.time || exam.location),
    );
  return sortExams(exams, now);
}

export function mergeExamLists(officialExams, customExams, now = new Date()) {
  return sortExams(
    [...(officialExams || []), ...(customExams || [])],
    now,
  );
}

export function parseExamResponse(text, now = new Date()) {
  let payload;
  try {
    payload = JSON.parse(String(text || "").replace(/^\uFEFF/, "").trim());
  } catch {
    throw new Error("考试接口返回了无法识别的数据格式");
  }

  const rows = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.rows)
      ? payload.rows
      : Array.isArray(payload?.data?.rows)
        ? payload.data.rows
        : Array.isArray(payload?.data)
          ? payload.data
          : null;
  if (!rows || payload?.success === false || payload?.data?.success === false) {
    const message = cleanText(payload?.message || payload?.msg);
    throw new Error(message || "考试接口返回了无法识别的数据格式");
  }
  const total=payload?.total ?? payload?.data?.total;
  if (total != null && (!/^\d+$/.test(String(total).trim()) || Number(total)!==rows.length))
    throw new Error("考试安排读取不完整，请重试");
  const exams=normalizeExams(rows, now);
  if (exams.length!==rows.length) throw new Error("考试安排数据异常，请重试");
  const seen=new Set(), ids=new Set(), reserved=new Set(exams.map(e=>e.id));
  return exams.filter(exam=>{
    const {id,...fields}=exam;
    const key=JSON.stringify(fields);
    if (seen.has(key)) return false;
    seen.add(key);
    if (ids.has(id)) {
      let suffix=2;
      while (reserved.has(id+"-"+suffix) || ids.has(id+"-"+suffix)) suffix++;
      exam.id=id+"-"+suffix;
    }
    ids.add(exam.id);
    return true;
  });
}
