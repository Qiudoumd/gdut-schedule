import { parsePeriods } from "./schedule.js";

export const COURSE_NOTES_STORAGE_KEY = "gdut-course-notes-v1";
export const CREDIT_AUDIT_STORAGE_KEY = "gdut-credit-audit-v1";
export const CLASSROOM_CACHE_STORAGE_KEY = "gdut-classroom-cache-v1";

export const CAMPUS_OPTIONS = [
  { value: "1", label: "1-大学城校区" },
  { value: "2", label: "2-龙洞校区" },
  { value: "3", label: "3-东风路校区" },
  { value: "4", label: "4-番禺校区" },
  { value: "108291461", label: "5-揭阳校区" },
];

export const BUILDING_OPTIONS_BY_CAMPUS = {
  "1": [
    { value: "0003", label: "教学二号楼 (城)" },
    { value: "0008", label: "教学一号楼 (城)" },
    { value: "0001", label: "独立大课室 (城)" },
    { value: "0004", label: "教学三号楼 (城)" },
    { value: "0005", label: "教学四号楼 (城)" },
    { value: "0006", label: "教学五号楼 (城)" },
    { value: "0007", label: "教学六号楼 (城)" },
    { value: "0009", label: "工学一号馆 (城)" },
    { value: "0010", label: "工学二号馆 (城)" },
    { value: "0011", label: "工学三号馆 (城)" },
    { value: "0012", label: "工学四号馆 (城)" },
    { value: "0002", label: "实验一号楼 (城)" },
    { value: "0013", label: "实验二号楼 (城)" },
    { value: "0014", label: "实验三号楼 (城)" },
    { value: "0015", label: "实验四号楼 (城)" },
  ],
  "2": [
    { value: "0021", label: "教学楼 (龙洞)" },
    { value: "0022", label: "实验楼 (龙洞)" },
    { value: "0023", label: "行政综合楼 (龙洞)" },
  ],
  "3": [
    { value: "0016", label: "教学二号楼 (东)" },
    { value: "0017", label: "教学一号楼 (东)" },
    { value: "0018", label: "教学三号楼 (东)" },
  ],
  "4": [
    { value: "0028", label: "教学楼 (番禺)" },
  ],
  "108291461": [
    { value: "108446977", label: "教学一号楼 (揭)" },
    { value: "108446979", label: "教学二号楼 (揭)" },
  ],
};

export const CLASSROOM_SLOTS = [
  { key: "1-2", periods: [1, 2] },
  { key: "3-4", periods: [3, 4] },
  { key: "5", periods: [5] },
  { key: "6-7", periods: [6, 7] },
  { key: "8-9", periods: [8, 9] },
  { key: "10-12", periods: [10, 11, 12] },
];

export const WEEKDAY_CHOICE_OPTIONS = [
  { value: "1", label: "周一" },
  { value: "2", label: "周二" },
  { value: "3", label: "周三" },
  { value: "4", label: "周四" },
  { value: "5", label: "周五" },
  { value: "6", label: "周六" },
  { value: "7", label: "周日" },
];

export function buildingOptionsForCampus(campusValue) {
  return BUILDING_OPTIONS_BY_CAMPUS[String(campusValue || "1")] || BUILDING_OPTIONS_BY_CAMPUS["1"];
}

export function buildClassroomAvailability({
  inventoryRooms = [],
  dayRows = [],
  selectedSlotKeys = ["3-4"],
  onlyFree = true,
  filterText = "",
} = {}) {
  const roomSet = new Set(
    (inventoryRooms || []).map((r) => String(r || "").trim()).filter(Boolean),
  );
  const busyByRoom = new Map();

  for (const row of dayRows || []) {
    const room = String(row?.jxcdmc || row?.room || "").trim();
    if (!room) continue;
    roomSet.add(room);
    const periods = parsePeriods(row?.jcdm2, row?.jcdm);
    if (!periods.length) continue;
    let busySlots = busyByRoom.get(room);
    if (!busySlots) {
      busySlots = new Set();
      busyByRoom.set(room, busySlots);
    }
    for (const slot of CLASSROOM_SLOTS) {
      if (slot.periods.some((p) => periods.includes(p))) {
        busySlots.add(slot.key);
      }
    }
  }

  const selected = Array.isArray(selectedSlotKeys) && selectedSlotKeys.length
    ? selectedSlotKeys
    : ["3-4"];
  const query = String(filterText || "").trim().toLowerCase();

  const allRooms = [...roomSet]
    .filter((name) => !query || name.toLowerCase().includes(query))
    .sort((a, b) => a.localeCompare(b, "zh-CN", { numeric: true }))
    .map((name) => {
      const busy = busyByRoom.get(name) || new Set();
      const slots = CLASSROOM_SLOTS.map((slot) => ({
        key: slot.key,
        busy: busy.has(slot.key),
      }));
      const isFree = selected.every((key) => !busy.has(key));
      return { name, isFree, slots };
    });

  const freeCount = allRooms.filter((r) => r.isFree).length;
  const visibleRooms = onlyFree ? allRooms.filter((r) => r.isFree) : allRooms;
  return {
    rooms: visibleRooms,
    freeCount,
    totalCount: allRooms.length,
  };
}

export function parseCreditAuditResponse(rawText) {
  let payload;
  try {
    payload = typeof rawText === "string" ? JSON.parse(rawText.replace(/^\uFEFF/, "").trim()) : rawText;
  } catch {
    throw new Error("学习情况接口返回了无法识别的数据");
  }
  // Never apply a minor's requirements or arbitrarily pick one of two plans.
  const rows=Array.isArray(payload)?payload:Array.isArray(payload?.rows)?payload.rows:[payload];
  const candidates=rows.filter(r=>r && typeof r==="object" && Object.keys(r).some(k=>/^tjmc\d+$/.test(k)));
  const eligible=candidates.filter(r=>!/(辅修|微专业|第二专业|双学位)/.test(
    [r.jhlxmc,r.sydx,r.planName,r.tjmc1].join(" ")));
  const majors=eligible.filter(r=>/主修|培养方案/.test([r.jhlxmc,r.planName,r.tjmc1].join(" ")));
  const distinct=majors.length?majors:eligible;
  if(distinct.length>1)throw new Error("教务返回多套培养方案，无法确认主修学分");
  const row=distinct[0];
  if (!row || typeof row !== "object") {
    throw new Error("暂未获取到培养方案学分进度");
  }

  let gpa = "";
  let failedCount = "";
  let totalEarned = null;
  let totalReq = null;
  const items = [];

  const indexes=Object.keys(row).filter(k=>/^tjmc\d+$/.test(k)).map(k=>k.slice(4)).sort((a,b)=>Number(a)-Number(b));
  for (const i of indexes) {
    const label = String(row[`tjmc${i}`] || "").trim();
    const rawVal = String(row[`tjz${i}`] ?? "").trim();
    if (!label) continue;

    if (label === "平均绩点") {
      gpa = rawVal;
      continue;
    }
    if (label === "不及格门数") {
      failedCount = rawVal;
      continue;
    }

    const reqMatch = label.normalize("NFKC").replace(/\s+/g,"").match(/^(.+?)(?:大于等于|不少于|不低于|至少|>=|≥)\s*(\d+(?:\.\d+)?)\s*(学分|分)?$/);
    if (reqMatch) {
      let cleanName = /总学分$/.test(reqMatch[1]) ? reqMatch[1] : reqMatch[1].replace(/学分$/, "");
      const req = Number(reqMatch[2]);
      const unit = reqMatch[3] || "学分";
      const numeric=rawVal.normalize("NFKC").replace(/\s*(?:学分|分)$/,"").trim();
      if (!/^\d+(?:\.\d+)?$/.test(numeric)) continue;
      const have = Number(numeric);
      if (!Number.isFinite(have) || !Number.isFinite(req)) continue;
      const done = have >= req;
      const remaining = Math.max(0, Math.round((req - have) * 100) / 100);
      const pct = req > 0 ? Math.min(100, Math.round((have / req) * 100)) : 0;

      if (/^(?:毕业|课内|毕业要求)?总学分(?:[(（][^()（）]*[)）])?$/.test(cleanName) && req>0 && unit==="学分") {
        if(totalReq!=null&&(totalReq!==req||totalEarned!==have))throw new Error("教务总学分数据不一致");
        totalEarned = have;
        totalReq = req;
      } else {
        cleanName = cleanName.replace(/要求总分$/, "要求");
        items.push({ name: cleanName, have, req, unit, done, remaining, pct });
      }
    }
  }

  if (totalEarned == null && !items.length) {
    throw new Error("培养方案统计字段为空");
  }

  return {
    gpa,
    failedCount,
    totalEarned,
    totalReq,
    totalRemaining:
      totalEarned != null && totalReq != null
        ? Math.max(0, Math.round((totalReq - totalEarned) * 100) / 100)
        : null,
    totalPct:
      totalEarned != null && totalReq != null && totalReq > 0
        ? Math.min(100, Math.round((totalEarned / totalReq) * 100))
        : 0,
    items,
  };
}

function courseExactKey(c) {
  return [
    Number(c?.week),
    Number(c?.weekday),
    Number(c?.startPeriod),
    Number(c?.endPeriod || c?.startPeriod),
    String(c?.name || "").trim(),
    String(c?.room || "").trim(),
  ].join("|");
}

function courseSlotKey(c) {
  return [
    Number(c?.week),
    Number(c?.weekday),
    Number(c?.startPeriod),
    Number(c?.endPeriod || c?.startPeriod),
    String(c?.name || "").trim(),
  ].join("|");
}

const DIFF_WEEKDAYS = ["", "周一", "周二", "周三", "周四", "周五", "周六", "周日"];

function formatSlotLabel(c) {
  const wd = DIFF_WEEKDAYS[Number(c?.weekday)] || `周${c?.weekday}`;
  const sp = Number(c?.startPeriod);
  const ep = Number(c?.endPeriod || sp);
  const pText = sp === ep ? `第${sp}节` : `${sp}-${ep}节`;
  return `${wd} ${pText}`;
}

export function diffSchoolCourses(prevCourses = [], nextCourses = []) {
  if (!Array.isArray(prevCourses) || !prevCourses.length) {
    return { changes: [], hasChanges: false };
  }
  const prevExact = new Set(prevCourses.map(courseExactKey));
  const nextExact = new Set((nextCourses || []).map(courseExactKey));

  const removed = prevCourses.filter((c) => !nextExact.has(courseExactKey(c)));
  const added = (nextCourses || []).filter((c) => !prevExact.has(courseExactKey(c)));
  if (!removed.length && !added.length) {
    return { changes: [], hasChanges: false };
  }

  const changes = [];
  const usedRemoved = new Set();
  const usedAdded = new Set();

  // 1. Room change (same week, weekday, periods, name, different room)
  const removedBySlot = new Map();
  removed.forEach((c, idx) => {
    const key = courseSlotKey(c);
    if (!removedBySlot.has(key)) removedBySlot.set(key, []);
    removedBySlot.get(key).push({ c, idx });
  });
  added.forEach((c, aIdx) => {
    const list = removedBySlot.get(courseSlotKey(c));
    if (!list) return;
    const match = list.find((item) => !usedRemoved.has(item.idx));
    if (!match) return;
    usedRemoved.add(match.idx);
    usedAdded.add(aIdx);
    changes.push({
      type: "room",
      tag: "换教室",
      course: c.name,
      detail: `第 ${c.week} 周 ${formatSlotLabel(c)}：${match.c.room || "待定"} → ${c.room || "待定"}`,
    });
  });

  // 2. Time change (same week & course name)
  removed.forEach((r, rIdx) => {
    if (usedRemoved.has(rIdx)) return;
    const aIdx = added.findIndex(
      (a, idx) =>
        !usedAdded.has(idx) &&
        Number(a.week) === Number(r.week) &&
        String(a.name || "").trim() === String(r.name || "").trim(),
    );
    if (aIdx === -1) return;
    usedRemoved.add(rIdx);
    usedAdded.add(aIdx);
    const a = added[aIdx];
    changes.push({
      type: "time",
      tag: "调时间",
      course: a.name,
      detail: `第 ${a.week} 周：${formatSlotLabel(r)} → ${formatSlotLabel(a)}${a.room ? `（${a.room}）` : ""}`,
    });
  });

  // 3. Remaining added / removed
  added.forEach((a, aIdx) => {
    if (usedAdded.has(aIdx)) return;
    changes.push({
      type: "add",
      tag: "新增排课",
      course: a.name,
      detail: `第 ${a.week} 周 ${formatSlotLabel(a)}${a.room ? ` · ${a.room}` : ""}`,
    });
  });
  removed.forEach((r, rIdx) => {
    if (usedRemoved.has(rIdx)) return;
    changes.push({
      type: "remove",
      tag: "取消排课",
      course: r.name,
      detail: `第 ${r.week} 周 ${formatSlotLabel(r)}${r.room ? ` · ${r.room}` : ""}`,
    });
  });

  return { changes, hasChanges: changes.length > 0 };
}

export function normalizeCourseNotes(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out = {};
  for (const [k, v] of Object.entries(raw)) {
    const name = String(k || "").trim();
    const note = String(v || "").trim().slice(0, 400);
    if (name && note) out[name] = note;
  }
  return out;
}
