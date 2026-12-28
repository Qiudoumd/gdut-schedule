export const PARTNER_STORAGE_KEY = "gdut-partner-schedule-v1";
export const SHARE_KEY_V3_PREFIX = "G3-";
export const SHARE_KEY_DEFAULT_TTL_DAYS = 7;

function socialDayIndexFromMs(ms = Date.now()) {
  const d = new Date(Number.isFinite(Number(ms)) ? Number(ms) : Date.now());
  return Math.floor((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(2020, 0, 1)) / 86_400_000);
}
export const PARTNER_COLORS = ["rose", "teal", "purple", "orange", "sky", "indigo"];

const SOCIAL_WEEKDAY_MAP = {
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  日: 7,
  天: 7,
};

const SOCIAL_WEEKDAY_NAMES = ["", "一", "二", "三", "四", "五", "六", "日"];

function socialPad2(num) {
  return String(num).padStart(2, "0");
}

function socialDateKey(date) {
  return `${date.getFullYear()}-${socialPad2(date.getMonth() + 1)}-${socialPad2(date.getDate())}`;
}

function socialUtf8ToBytes(str) {
  return new TextEncoder().encode(str);
}

function socialBytesToUtf8(bytes) {
  return new TextDecoder().decode(bytes);
}

function socialBytesToBase64Url(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function socialBase64UrlToBytes(b64url) {
  const b64 = String(b64url || "").replace(/-/g, "+").replace(/_/g, "/");
  const padded = b64.padEnd(Math.ceil(b64.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function socialBase64ToUtf8(b64) {
  return socialBytesToUtf8(socialBase64UrlToBytes(b64));
}

function socialRandomSalt(length = 4) {
  const salt = new Uint8Array(length);
  if (typeof globalThis.crypto?.getRandomValues === "function") {
    globalThis.crypto.getRandomValues(salt);
    return salt;
  }
  for (let i = 0; i < length; i += 1) {
    salt[i] = Math.floor(Math.random() * 256);
  }
  return salt;
}

function socialCleanNoticeText(rawText) {
  return String(rawText || "")
    .replace(/@所有人|@全体成员|@[\u4e00-\u9fa5\w-]+/g, " ")
    .replace(/\[[^\]]{1,8}\]/g, " ")
    .replace(/^(?:各位同学|同学们|大家好|通知|温馨提示|提醒)[：:，,\s]*/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function socialStripFillerWords(text) {
  return String(text || "")
    .replace(/请大家|麻烦大家|请各位同学|请各位|自行/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function socialParseExamTimestamps(dateKey, timeRange) {
  const m = String(dateKey || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return { startAt: null, endAt: null, weekday: "" };
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const d = Number(m[3]);
  const dayDate = new Date(y, mo, d);
  const weekday = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"][dayDate.getDay()] || "";
  const tm = String(timeRange || "").match(/(\d{1,2}):(\d{2})(?:\s*[-–~]\s*(\d{1,2}):(\d{2}))?/);
  if (!tm) return { startAt: null, endAt: null, weekday };
  const startAt = new Date(y, mo, d, Number(tm[1]), Number(tm[2]), 0, 0).getTime();
  let endAt = tm[3]
    ? new Date(y, mo, d, Number(tm[3]), Number(tm[4]), 0, 0).getTime()
    : startAt + 2 * 60 * 60 * 1000;
  if (!Number.isFinite(endAt) || endAt <= startAt) {
    endAt = startAt + 2 * 60 * 60 * 1000;
  }
  return { startAt, endAt, weekday };
}

export function parseHomeworkNotice(rawText, knownCourseNames = [], now = new Date()) {
  const cleaned = socialCleanNoticeText(rawText);
  const bodyForTitle = socialStripFillerWords(cleaned);
  const baseDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const curDow = baseDate.getDay() || 7;

  const sortedCourses = [
    ...new Set((knownCourseNames || []).map((c) => String(c || "").trim()).filter(Boolean)),
  ].sort((a, b) => b.length - a.length);
  const matchedCourse = sortedCourses.find((name) => cleaned.includes(name)) || "";

  let targetDate = new Date(baseDate);
  let dateMatched = false;
  let dateHint = "";

  const ymdMatch = cleaned.match(/(\d{4})\s*[年/.-]\s*(\d{1,2})\s*[月/.-]\s*(\d{1,2})\s*[日号]?/);
  const cnMdMatch = cleaned.match(/(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]?/);
  const sepMdMatch = cleaned.match(
    /(?:^|[^.\dvV第])(\d{1,2})\s*([/.-])\s*(\d{1,2})(?![.\d节章讲次周课分秒元个小时题页])/,
  );
  const mdMatch = cnMdMatch || (sepMdMatch ? [sepMdMatch[0], sepMdMatch[1], sepMdMatch[3]] : null);
  const daysLaterMatch = cleaned.match(/(\d{1,2})\s*天\s*[内后]/);
  const weekMatch = cleaned.match(/(?:(本|这|下)周?\s*)?(?:周|星期|礼拜)\s*([一二三四五六日天])/);

  if (ymdMatch) {
    const y = Number(ymdMatch[1]);
    const m = Number(ymdMatch[2]);
    const d = Number(ymdMatch[3]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      targetDate = new Date(y, m - 1, d);
      dateMatched = true;
      dateHint = `${y}-${socialPad2(m)}-${socialPad2(d)}`;
    }
  } else if (mdMatch) {
    const m = Number(mdMatch[1]);
    const d = Number(mdMatch[2]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      let cand = new Date(baseDate.getFullYear(), m - 1, d);
      if (baseDate.getTime() - cand.getTime() > 60 * 86_400_000) {
        cand = new Date(baseDate.getFullYear() + 1, m - 1, d);
      }
      targetDate = cand;
      dateMatched = true;
      dateHint = `${m}月${d}日`;
    }
  } else if (/大后天/.test(cleaned)) {
    targetDate.setDate(baseDate.getDate() + 3);
    dateMatched = true;
    dateHint = "大后天";
  } else if (/后天/.test(cleaned)) {
    targetDate.setDate(baseDate.getDate() + 2);
    dateMatched = true;
    dateHint = "后天";
  } else if (/明天|明晚|明日|次日/.test(cleaned)) {
    targetDate.setDate(baseDate.getDate() + 1);
    dateMatched = true;
    dateHint = "明天";
  } else if (/今天|今晚|今日|当天/.test(cleaned)) {
    dateMatched = true;
    dateHint = "今天";
  } else if (daysLaterMatch) {
    const n = Math.min(60, Math.max(1, Number(daysLaterMatch[1])));
    targetDate.setDate(baseDate.getDate() + n);
    dateMatched = true;
    dateHint = `${n}天内`;
  } else if (weekMatch) {
    const targetDow = SOCIAL_WEEKDAY_MAP[weekMatch[2]] || curDow;
    const weekPrefix = weekMatch[1] || "";
    const isNextWeek = weekPrefix === "下";
    let offset = (isNextWeek ? 7 : 0) + (targetDow - curDow);
    if (!weekPrefix && offset < 0) offset += 7;
    targetDate.setDate(baseDate.getDate() + offset);
    dateMatched = true;
    dateHint = `${weekPrefix ? `${weekPrefix}周` : "周"}${SOCIAL_WEEKDAY_NAMES[targetDow]}`;
  } else if (/本周内?|这周内?|本周末/.test(cleaned)) {
    targetDate.setDate(baseDate.getDate() + (7 - curDow));
    dateMatched = true;
    dateHint = "本周 → 本周日";
  } else if (/下周内?|下周末/.test(cleaned)) {
    targetDate.setDate(baseDate.getDate() + (14 - curDow));
    dateMatched = true;
    dateHint = "下周 → 下周日";
  } else if (/本月底|月底/.test(cleaned)) {
    targetDate = new Date(baseDate.getFullYear(), baseDate.getMonth() + 1, 0);
    dateMatched = true;
    dateHint = "本月底";
  }

  if (!dateMatched) {
    targetDate.setDate(baseDate.getDate() + 1);
    dateHint = "未提到具体日期，默认明天";
  }

  let dueTime = "23:59";
  const colonTime = cleaned.match(/(上午|早上|中午|下午|晚上|今晚|晚)?\s*(\d{1,2})\s*[:：]\s*(\d{2})/);
  const cnTime = cleaned.match(/(上午|早上|中午|下午|晚上|今晚|晚)?\s*(\d{1,2})\s*点\s*(半|(\d{1,2})\s*分?)?/);
  if (colonTime) {
    let hour = Number(colonTime[2]);
    const min = Math.min(59, Math.max(0, Number(colonTime[3])));
    const mer = colonTime[1] || "";
    if (/晚上|今晚|晚/.test(mer) && hour === 12 && min === 0) {
      dueTime = "23:59";
    } else {
      if (/下午|晚上|今晚|晚/.test(mer) && hour >= 1 && hour <= 11) hour += 12;
      if (/中午/.test(mer) && hour >= 1 && hour <= 10) hour += 12;
      if (hour >= 0 && hour <= 23) {
        dueTime = `${socialPad2(hour)}:${socialPad2(min)}`;
      }
    }
  } else if (cnTime) {
    let hour = Number(cnTime[2]);
    const min = cnTime[3] === "半" ? 30 : cnTime[4] ? Math.min(59, Number(cnTime[4])) : 0;
    const mer = cnTime[1] || "";
    if (/晚上|今晚|晚/.test(mer) && hour === 12 && min === 0) {
      dueTime = "23:59";
    } else {
      if (/下午|晚上|今晚|晚/.test(mer) && hour >= 1 && hour <= 11) hour += 12;
      if (/中午/.test(mer) && hour >= 1 && hour <= 10) hour += 12;
      if (hour >= 0 && hour <= 23) {
        dueTime = `${socialPad2(hour)}:${socialPad2(min)}`;
      }
    }
  }

  const platformMatch = bodyForTitle.match(
    /(智慧树|学习通|超星|雨课堂|中国大学MOOC|慕课|PTA|头歌|问卷星|实验平台|教务系统)/,
  );
  const platform = platformMatch ? platformMatch[1] : "";

  const chapterMatch = bodyForTitle.match(
    /(第\s*[一二三四五六七八九十百\d]+\s*(?:[和与及、至到-]\s*[一二三四五六七八九十百\d]+)?\s*[章节讲次单元周课](?:内容|视频|测试|测验|作业|习题|网课)?|实验[一二三四五六七八九十\d]*\s*报告?|论文综述|课程设计|大作业|实验报告|书面作业|预习报告|课后作业|章节测试|单元测试|网课|作业|报告|实验|测试|测验|问卷|打卡|评教)/,
  );
  const taskNoun = chapterMatch ? chapterMatch[1].replace(/\s+/g, "") : "";

  const actionMatch = bodyForTitle.match(
    /(观看学习|观看|学习|提交|上交|完成|填写|补交|上传|打卡|预习|复习)/,
  );
  const action = actionMatch ? actionMatch[1] : "";

  let title = "";
  if (matchedCourse && taskNoun) {
    title = `${matchedCourse} ${taskNoun}`;
  } else if (matchedCourse) {
    title = `${matchedCourse} 作业/任务`;
  } else if (platform && action && taskNoun) {
    title = `${platform}：${action}${taskNoun}`;
  } else if (platform && taskNoun) {
    title = `${platform}：${taskNoun}`;
  } else if (action && taskNoun) {
    title = `${action}${taskNoun}`;
  } else if (taskNoun) {
    title = taskNoun;
  } else {
    title = bodyForTitle.slice(0, 20) || "新待办事项";
  }

  const dueDate = socialDateKey(targetDate);
  return {
    title,
    course: matchedCourse,
    dueDate,
    dueTime,
    note: cleaned.slice(0, 120),
    matchedCourse: Boolean(matchedCourse),
    dateHint: cleaned
      ? `已识别：${dateHint} (${dueDate})${platform ? ` · 平台：${platform}` : ""}`
      : "",
  };
}

function writeVarint(out, num) {
  let n = Math.max(0, Math.floor(num));
  while (n >= 0x80) {
    out.push((n & 0x7f) | 0x80);
    n >>>= 7;
  }
  out.push(n & 0x7f);
}

function readVarint(bytes, stateRef) {
  let result = 0;
  let shift = 0;
  while (stateRef.pos < bytes.length) {
    const b = bytes[stateRef.pos++];
    result |= (b & 0x7f) << shift;
    if ((b & 0x80) === 0) return result >>> 0;
    shift += 7;
    if (shift > 35) throw new Error("密钥格式异常");
  }
  throw new Error("密钥数据截断");
}

function writeStr(out, str) {
  const s = String(str || "");
  const chars = [...s];
  writeVarint(out, chars.length);
  for (const ch of chars) {
    const cp = ch.codePointAt(0);
    if (cp <= 0x7f) {
      out.push(cp);
    } else if (cp >= 0x4e00 && cp <= 0x8dff) {
      const off = cp - 0x4e00; // 0..16383 fits in 14 bits
      out.push(0x80 | (off >> 8), off & 0xff);
    } else {
      out.push(0xc0);
      writeVarint(out, cp);
    }
  }
}

function readStr(bytes, stateRef) {
  const count = readVarint(bytes, stateRef);
  let out = "";
  for (let i = 0; i < count; i += 1) {
    if (stateRef.pos >= bytes.length) throw new Error("密钥数据截断");
    const b0 = bytes[stateRef.pos++];
    if (b0 < 0x80) {
      out += String.fromCodePoint(b0);
    } else if ((b0 & 0xc0) === 0x80) {
      if (stateRef.pos >= bytes.length) throw new Error("密钥数据截断");
      const b1 = bytes[stateRef.pos++];
      const off = ((b0 & 0x3f) << 8) | b1;
      out += String.fromCodePoint(0x4e00 + off);
    } else {
      out += String.fromCodePoint(readVarint(bytes, stateRef));
    }
  }
  return out;
}

const EPOCH_2020_MS = Date.UTC(2020, 0, 1);

function packExamDate(dateStr) {
  const m = String(dateStr || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const days = Math.round((Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) - EPOCH_2020_MS) / 86_400_000);
  return days >= 0 && days <= 65535 ? days : null;
}

function unpackExamDate(days) {
  const d = new Date(EPOCH_2020_MS + days * 86_400_000);
  return `${d.getUTCFullYear()}-${socialPad2(d.getUTCMonth() + 1)}-${socialPad2(d.getUTCDate())}`;
}

function packExamTime(timeStr) {
  const m = String(timeStr || "").match(/^(\d{1,2}):(\d{2})\s*[-–~]\s*(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const s = Number(m[1]) * 60 + Number(m[2]);
  const e = Number(m[3]) * 60 + Number(m[4]);
  if (s >= 1440 || e >= 1440 || e < s) return null;
  return [s, e];
}

function unpackExamTime(s, e) {
  return `${socialPad2(Math.floor(s / 60))}:${socialPad2(s % 60)}-${socialPad2(Math.floor(e / 60))}:${socialPad2(e % 60)}`;
}

// Optional CRC-16/CCITT-FALSE trailer for accidental copy errors.
// Old G3 readers ignore trailing fields. This is not authentication.
function shareContentCrc(bytes) {
  let crc = 0xffff;
  for (const b of bytes) {
    crc ^= b << 8;
    for (let i = 0; i < 8; i++) {
      crc = ((crc << 1) ^ ((crc & 0x8000) ? 0x1021 : 0)) & 0xffff;
    }
  }
  return crc;
}

export function encodeTimetableShareCode(
  courses,
  {
    semester = "",
    privacy = true,
    exams = [],
    includeCourses = true,
    includeExams = false,
    ttlDays = SHARE_KEY_DEFAULT_TTL_DAYS,
    nowMs = Date.now(),
  } = {},
) {
  const sem = String(semester || "").trim();
  const strings = [];
  const strIdxMap = new Map();
  const internStr = (text) => {
    const val = String(text || "");
    if (strIdxMap.has(val)) return strIdxMap.get(val);
    const idx = strings.length;
    strings.push(val);
    strIdxMap.set(val, idx);
    return idx;
  };

  // Group identical (weekday, startPeriod, endPeriod, name, room) across weeks into a compact bitmask
  const patternMap = new Map();
  if (includeCourses) {
    for (const item of courses || []) {
      const w = Number(item?.week);
      const d = Number(item?.weekday);
      const s = Number(item?.startPeriod);
      const e = Number(item?.endPeriod || item?.startPeriod);
      if (!w || d < 1 || d > 7 || s < 1 || s > 15 || e < s || e > 15) continue;
      const name = privacy ? "" : String(item?.name || "课程").trim().slice(0, 18);
      const room = privacy ? "" : String(item?.room || "").trim().slice(0, 14);
      const times = packExamTime(item.startTime + "-" + item.endTime);
      const key = JSON.stringify([d, s, e, name, room, times]);
      let entry = patternMap.get(key);
      if (!entry) {
        entry = {
          d,
          s,
          e,
          times,
          nameIdx: privacy ? 0 : internStr(name),
          roomIdx: privacy ? 0 : internStr(room),
          mask: 0,
          extraWeeks: [],
        };
        patternMap.set(key, entry);
      }
      if (w >= 1 && w <= 24) {
        entry.mask |= 1 << (w - 1);
      } else if (w > 24 && w <= 255 && !entry.extraWeeks.includes(w)) {
        entry.extraWeeks.push(w);
      }
    }
  }

  const examRows = [];
  if (includeExams) {
    const seenExams = new Set();
    for (const exam of exams || []) {
      const date = String(exam?.date || "").trim();
      const time = String(exam?.time || "").trim();
      if (!date) continue;
      const courseName = privacy
        ? "TA 考试"
        : String(exam?.course || "考试").trim().slice(0, 22);
      const location = privacy ? "" : String(exam?.location || "").trim().slice(0, 18);
      const key = `${date}-${time}-${courseName}`;
      if (seenExams.has(key)) continue;
      seenExams.add(key);
      examRows.push({
        date,
        time,
        courseIdx: privacy ? 0 : internStr(courseName),
        locIdx: privacy ? 0 : internStr(location),
      });
    }
  }

  const patterns = [...patternMap.values()];
  const ttl = Number(ttlDays);
  const hasExpire = Number.isFinite(ttl) && ttl > 0;
  const expireDay = hasExpire
    ? Math.max(1, Math.min(65535, socialDayIndexFromMs(nowMs) + Math.round(ttl)))
    : 0;
  const out = [];
  const timed = patterns.some(p => p.times);
  const flags =
    64 | (timed ? 32 : 0) |
    (privacy ? 1 : 0) |
    (sem ? 2 : 0) |
    (patterns.length ? 4 : 0) |
    (examRows.length ? 8 : 0) |
    (hasExpire ? 16 : 0);
  out.push(flags);
  if (hasExpire) {
    out.push(expireDay & 0xff, (expireDay >> 8) & 0xff);
  }
  if (sem) writeStr(out, sem);

  if (strings.length) {
    writeVarint(out, strings.length);
    for (const s of strings) writeStr(out, s);
  }

  if (patterns.length) {
    writeVarint(out, patterns.length);
    for (const p of patterns) {
      out.push(((p.d & 0x07) << 4) | (p.s & 0x0f));
      const hasExtra = p.extraWeeks.length > 0;
      out.push((p.e & 0x0f) | (hasExtra ? 0x80 : 0));
      out.push(p.mask & 0xff, (p.mask >> 8) & 0xff, (p.mask >> 16) & 0xff);
      if (hasExtra) {
        writeVarint(out, p.extraWeeks.length);
        for (const w of p.extraWeeks) out.push(w & 0xff);
      }
      if (!privacy) {
        writeVarint(out, p.nameIdx);
        writeVarint(out, p.roomIdx);
      }
    }
  }

  if (examRows.length) {
    writeVarint(out, examRows.length);
    for (const ex of examRows) {
      const days = packExamDate(ex.date);
      const mins = packExamTime(ex.time);
      if (days !== null && mins !== null) {
        out.push(1, days & 0xff, (days >> 8) & 0xff);
        out.push(mins[0] & 0xff, (mins[0] >> 8) & 0xff);
        out.push(mins[1] & 0xff, (mins[1] >> 8) & 0xff);
      } else {
        out.push(0);
        writeStr(out, ex.date);
        writeStr(out, ex.time);
      }
      if (!privacy) {
        writeVarint(out, ex.courseIdx);
        writeVarint(out, ex.locIdx);
      }
    }
  }

  // Optional trailing times keep the original v3 course and exam records intact.
  if (timed) {
    for (const pattern of patterns) {
      const [start, end] = pattern.times || [0, 0];
      writeVarint(out, start);
      writeVarint(out, end);
    }
  }
  const crc = shareContentCrc(out);
  out.push(crc & 255,crc >>> 8);
  const plainBytes = Uint8Array.from(out);
  const salt = socialRandomSalt(1)[0];
  const cipher = new Uint8Array(1 + plainBytes.length + 1);
  cipher[0] = salt;
  let c1 = 0x5a;
  for (let i = 0; i < plainBytes.length; i += 1) {
    const mask = (salt ^ ((i * 31 + 17) & 0xff)) & 0xff;
    cipher[1 + i] = plainBytes[i] ^ mask;
    c1 = (c1 + plainBytes[i] + (i & 7)) & 0xff;
  }
  cipher[1 + plainBytes.length] = c1;
  return `${SHARE_KEY_V3_PREFIX}${socialBytesToBase64Url(cipher)}`;
}

function socialNormalizeDecodedCourses(rawRows, privacy) {
  const courses = [];
  for (const row of rawRows || []) {
    if (!Array.isArray(row) || row.length < 4) continue;
    const week = Number(row[0]);
    const weekday = Number(row[1]);
    const startPeriod = Number(row[2]);
    const endPeriod = Number(row[3]);
    if (!week || weekday < 1 || weekday > 7 || !startPeriod || endPeriod < startPeriod) {
      continue;
    }
    const periods = [];
    for (let p = startPeriod; p <= endPeriod; p += 1) periods.push(p);
    courses.push({
      week,
      weekday,
      startPeriod,
      endPeriod,
      periods,
      ...(row[6] && row[7] ? { startTime: row[6], endTime: row[7] } : {}),
      name: privacy ? "TA 有课" : String(row[4] || "TA 课程").trim(),
      room: privacy ? "" : String(row[5] || "").trim(),
      source: "partner",
    });
  }
  return courses;
}

function socialNormalizeDecodedExams(rawRows, privacy) {
  const exams = [];
  let idx = 0;
  for (const row of rawRows || []) {
    if (!Array.isArray(row) || row.length < 1) continue;
    const date = String(row[0] || "").trim();
    const time = String(row[1] || "").trim();
    if (!date) continue;
    const course = privacy ? "TA 考试" : String(row[2] || "TA 考试").trim();
    const location = privacy ? "已隐藏地点" : String(row[3] || "地点待定").trim();
    const { startAt, endAt, weekday } = socialParseExamTimestamps(date, time);
    const [, month = "", day = ""] = date.split("-");
    exams.push({
      id: `partner-exam-${idx}-${date}`,
      course,
      date,
      dateLabel: month && day ? `${Number(month)}/${Number(day)}` : date,
      weekday,
      time,
      location,
      campus: "",
      teachers: "",
      startAt,
      endAt,
      source: "partner",
    });
    idx += 1;
  }
  return exams;
}

export function decodeTimetableShareCode(rawText, { nowMs = Date.now() } = {}) {
  const input = String(rawText || "");
  const v3Match = input.match(/G3-([A-Za-z0-9_-]+)/);
  if (!v3Match) {
    throw new Error("未检测到有效的课表密钥（G3-...）");
  }
  try {
    const arr = socialBase64UrlToBytes(v3Match[1]);
    if (socialBytesToBase64Url(arr) !== v3Match[1]) throw new Error("密钥格式异常");
    if (arr.length < 4) throw new Error("密钥长度异常");
    const salt = arr[0];
    const bodyLen = arr.length - 2;
    const plain = new Uint8Array(bodyLen);
    let c1 = 0x5a;
    for (let i = 0; i < bodyLen; i += 1) {
      const mask = (salt ^ ((i * 31 + 17) & 0xff)) & 0xff;
      plain[i] = arr[1 + i] ^ mask;
      c1 = (c1 + plain[i] + (i & 7)) & 0xff;
    }
    if (c1 !== arr[1 + bodyLen]) {
      throw new Error("密钥校验失败，请确认完整复制后再试");
    }
    const ref = { pos: 0 };
    const flags = plain[ref.pos++];
    const privacy = Boolean(flags & 1);
    const hasSemester = Boolean(flags & 2);
    const hasCourses = Boolean(flags & 4);
    const hasExams = Boolean(flags & 8);
    const hasExpire = Boolean(flags & 16);
    const expireDay = hasExpire ? plain[ref.pos++] | (plain[ref.pos++] << 8) : 0;
    const todayDay = socialDayIndexFromMs(nowMs);
    if (hasExpire && todayDay > expireDay) {
      throw new Error("分享码已过有效期（超过 7 天），请让对方重新生成");
    }
    const semester = hasSemester ? readStr(plain, ref) : "";
    const strings = [];
    if (!privacy) {
      const strCount = readVarint(plain, ref);
      for (let i = 0; i < strCount; i += 1) {
        strings.push(readStr(plain, ref));
      }
    }
    // The encoder interns only labels referenced by an emitted course or exam.
    const referencedLabels = new Set();
    const readLabel = () => {
      const index = readVarint(plain, ref);
      if (index >= strings.length) throw new Error("密钥字段异常");
      referencedLabels.add(index);
      return strings[index];
    };
    const rawCourseRows = [];
    const patternRanges = [];
    if (hasCourses) {
      const patternCount = readVarint(plain, ref);
      for (let i = 0; i < patternCount; i += 1) {
        const b0 = plain[ref.pos++];
        const b1 = plain[ref.pos++];
        const weekday = (b0 >> 4) & 0x07;
        const startPeriod = b0 & 0x0f;
        const hasExtra = Boolean(b1 & 0x80);
        const endPeriod = b1 & 0x0f;
        const mask =
          plain[ref.pos++] |
          (plain[ref.pos++] << 8) |
          (plain[ref.pos++] << 16);
        const weeks = [];
        for (let w = 1; w <= 24; w += 1) {
          if (mask & (1 << (w - 1))) weeks.push(w);
        }
        if (hasExtra) {
          const extraCount = readVarint(plain, ref);
          for (let k = 0; k < extraCount; k += 1) {
            weeks.push(plain[ref.pos++]);
          }
        }
        const name = privacy ? "" : readLabel() || "TA 课程";
        const room = privacy ? "" : readLabel() || "";
        patternRanges.push([rawCourseRows.length, weeks.length]);
        for (const w of weeks) {
          rawCourseRows.push(privacy ? [w, weekday, startPeriod, endPeriod] : [w, weekday, startPeriod, endPeriod, name, room]);
        }
      }
    }
    const rawExamRows = [];
    if (hasExams) {
      const examCount = readVarint(plain, ref);
      for (let i = 0; i < examCount; i += 1) {
        const packed = plain[ref.pos++];
        let date = "";
        let time = "";
        if (packed === 1) {
          const days = plain[ref.pos++] | (plain[ref.pos++] << 8);
          const s = plain[ref.pos++] | (plain[ref.pos++] << 8);
          const e = plain[ref.pos++] | (plain[ref.pos++] << 8);
          date = unpackExamDate(days);
          time = unpackExamTime(s, e);
        } else {
          date = readStr(plain, ref);
          time = readStr(plain, ref);
        }
        const courseName = privacy ? "TA 考试" : readLabel() || "TA 考试";
        const location = privacy ? "" : readLabel() || "";
        rawExamRows.push([date, time, courseName, location]);
      }
    }
    if (flags & 32) {
      for (const [row, count] of patternRanges) {
        const start = readVarint(plain, ref);
        const end = readVarint(plain, ref);
        if (start >= end || end >= 1440) continue;
        const [a, b] = unpackExamTime(start, end).split("-");
        for (let j = row; j < row + count; j++) {
          rawCourseRows[j][6] = a;
          rawCourseRows[j][7] = b;
        }
      }
    }
    if (flags & 64) {
      const end=ref.pos;
      if (plain.length !== end+2 || shareContentCrc(plain.subarray(0,end)) !== (plain[end] | (plain[end+1]<<8))) {
        throw new Error("分享码内容校验失败，请重新复制");
      }
      ref.pos += 2;
    }
    if (referencedLabels.size !== strings.length || ref.pos !== plain.length) throw new Error("密钥长度异常");
    const courses = socialNormalizeDecodedCourses(rawCourseRows, privacy);
    const exams = socialNormalizeDecodedExams(rawExamRows, privacy);
    if (!courses.length && !exams.length) {
      throw new Error("密钥中没有有效的课程或考试时段");
    }
    return {
      version: 3,
      semester,
      privacy,
      expireAt: hasExpire ? unpackExamDate(expireDay) : "",
      remainingDays: hasExpire ? Math.max(0, expireDay - todayDay) : null,
      courses,
      exams,
    };
  } catch (err) {
    throw new Error(err?.message?.includes("校验") || err?.message?.includes("有效") ? err.message : "密钥解析失败，请确认完整复制后再试");
  }
}
