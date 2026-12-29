import test from "node:test";
import assert from "node:assert/strict";
import {
  buildExamReminderEvents,
  examCountdown,
  examPeriodRange,
  mergeExamLists,
  normalizeCustomExams,
  normalizeExamTime,
  normalizeExams,
  parseExamDate,
  parseExamResponse,
} from "../app/src/exams.js";
import { PERIOD_TIMES } from "../app/src/schedule.js";

const row = (overrides = {}) => ({
  kcmc: "数字图像处理",
  ksrq: "2026-11-03",
  kssj: "09:00--11:00",
  kscdmc: "教2-527",
  jkteaxms: "何家峰",
  ...overrides,
});

test("parses the confirmed GDUT exam fields and keeps display metadata", () => {
  const [exam] = parseExamResponse(
    JSON.stringify({
      rows: [
        row({
          ksxqmc: "大学城校区",
          ksxs: "闭卷",
          ksjcdm: "第3-4节",
          sjbh: "A-2026-01",
          ksaplxmc: "期末考试",
          kslbmc: "专业课",
        }),
      ],
      total: 1,
    }),
    new Date(2026, 9, 29, 12, 0),
  );

  assert.equal(exam.course, "数字图像处理");
  assert.equal(exam.date, "2026-11-03");
  assert.equal(exam.dateLabel, "2026年11月3日");
  assert.equal(exam.time, "09:00-11:00");
  assert.equal(exam.location, "教2-527");
  assert.equal(exam.teachers, "何家峰");
  assert.equal(exam.campus, "大学城校区");
  assert.equal(exam.form, "闭卷");
  assert.equal(exam.periods, "第3-4节");
  assert.equal(exam.paperNo, "A-2026-01");
  assert.equal(exam.arrangementType, "期末考试");
  assert.equal(exam.category, "专业课");
  assert.ok(exam.startAt < exam.endAt);
});

test("an empty rows array is a valid no-exams result", () => {
  assert.deepEqual(parseExamResponse('{"rows":[],"total":0}'), []);
});

test("accepts a data-wrapped rows response", () => {
  const exams = parseExamResponse(JSON.stringify({ data: { rows: [row()] } }));
  assert.equal(exams.length, 1);
  assert.equal(exams[0].course, "数字图像处理");
});

test("cached normalized exams survive a reload with their display metadata", () => {
  const [first] = normalizeExams([
    row({
      jkteaxms: "何家峰、李老师",
      ksxs: "闭卷",
      ksxqmc: "大学城校区",
    }),
  ]);
  const [cached] = normalizeExams([first]);
  assert.equal(cached.teachers, "何家峰、李老师");
  assert.equal(cached.form, "闭卷");
  assert.equal(cached.campus, "大学城校区");
  assert.equal(cached.startAt, first.startAt);
});

test("keeps an incomplete exam row but marks missing date and time", () => {
  const [exam] = normalizeExams([{ kcmc: "课程设计答辩", kscdmc: "待定" }]);
  assert.equal(exam.course, "课程设计答辩");
  assert.equal(exam.dateLabel, "日期待定");
  assert.equal(exam.time, "");
  assert.equal(exam.location, "待定");
  assert.equal(exam.startAt, null);
});

test("ignores malformed dates and times without inventing timestamps", () => {
  const [exam] = normalizeExams([
    row({ ksrq: "2026-02-31", kssj: "25:90--27:00" }),
  ]);
  assert.equal(exam.date, "");
  assert.equal(exam.time, "");
  assert.equal(exam.startAt, null);
  assert.equal(exam.endAt, null);
});

test("normalizes common school date and clock formats", () => {
  assert.equal(parseExamDate("2026年11月3日"), "2026-11-03");
  assert.equal(parseExamDate("20261103"), "2026-11-03");
  assert.equal(normalizeExamTime("9：00 至 11：00"), "09:00-11:00");
  assert.equal(normalizeExamTime("0900--1100"), "09:00-11:00");
  assert.equal(normalizeExamTime("14:30"), "14:30");
});

test("sorts upcoming exams soonest first and ended exams newest first", () => {
  const now = new Date(2026, 9, 29, 12, 0);
  const exams = normalizeExams(
    [
      row({ kcmc: "已结束较早", ksrq: "2026-10-20" }),
      row({ kcmc: "即将第二场", ksrq: "2026-11-05" }),
      row({ kcmc: "即将第一场", ksrq: "2026-10-30" }),
      row({ kcmc: "已结束较近", ksrq: "2026-10-25" }),
    ],
    now,
  );
  assert.deepEqual(
    exams.map((exam) => exam.course),
    ["即将第一场", "即将第二场", "已结束较近", "已结束较早"],
  );
});

test("uses natural calendar days for today, tomorrow and later", () => {
  const now = new Date(2026, 9, 29, 23, 50);
  assert.equal(
    examCountdown({ date: "2026-10-29", endAt: now.getTime() + 60_000 }, now).label,
    "今天",
  );
  assert.equal(examCountdown({ date: "2026-10-30", endAt: null }, now).label, "明天");
  assert.equal(examCountdown({ date: "2026-11-03", endAt: null }, now).label, "还有 5 天");
  assert.equal(
    examCountdown({ date: "2026-10-29", endAt: now.getTime() - 1 }, now).label,
    "已结束",
  );
});

test("builds day-before and configurable same-day exam island reminders", () => {
  const now = new Date(2026, 9, 29, 12, 0);
  const exams = normalizeExams(
    [
      row({
        kcmc: "通信原理",
        ksrq: "2026-11-03",
        kssj: "16:00--18:00",
        kscdmc: "教3-101",
      }),
    ],
    now,
  );
  const events = buildExamReminderEvents(exams, now);

  assert.equal(events.length, 2);
  assert.equal(events[0].kind, "exam-day");
  assert.equal(events[0].notifyAt, new Date(2026, 10, 2, 16, 0).getTime());
  assert.equal(events[0].expireAt - events[0].notifyAt, 10 * 60 * 1000);
  assert.equal(events[0].chipLeft, "明日有考试安排");
  assert.equal(events[0].chipRight, "");
  assert.doesNotMatch(JSON.stringify(events), /明日无考试安排/);
  assert.equal(
    events[0].content,
    "通信原理 · 2026年11月3日 16:00-18:00 · 教3-101",
  );
  assert.doesNotMatch(events[0].content, /科目：|时间：|地点：/);

  assert.equal(events[1].kind, "exam-soon");
  assert.equal(events[1].notifyAt, new Date(2026, 10, 3, 15, 30).getTime());
  assert.equal(
    events[1].expireAt,
    new Date(2026, 10, 3, 16, 5).getTime(),
  );
  assert.equal(events[1].chipLeft, "通信原理");
  assert.equal(events[1].chipRight, "30分钟后开考");
  assert.equal(events[1].content, events[0].content);
  assert.deepEqual(buildExamReminderEvents([], now), []);
});

test("supports 0-minute and 60-minute same-day exam reminder leads", () => {
  const now = new Date(2026, 9, 29, 12, 0);
  const exams = normalizeExams(
    [
      row({
        kcmc: "通信原理",
        ksrq: "2026-11-03",
        kssj: "16:00--18:00",
        kscdmc: "教3-101",
      }),
    ],
    now,
  );

  const atStart = buildExamReminderEvents(exams, now, { leadMinutes: 0 }).find(
    (event) => event.kind === "exam-soon",
  );
  assert.equal(atStart.notifyAt, new Date(2026, 10, 3, 16, 0).getTime());
  assert.equal(atStart.chipRight, "现在开考");

  const oneHour = buildExamReminderEvents(exams, now, { leadMinutes: 60 }).find(
    (event) => event.kind === "exam-soon",
  );
  assert.equal(oneHour.notifyAt, new Date(2026, 10, 3, 15, 0).getTime());
  assert.equal(oneHour.chipRight, "60分钟后开考");
});

test("maps exam clock ranges onto the timetable periods they overlap", () => {
  assert.deepEqual(
    examPeriodRange({ time: "08:30-10:05" }, PERIOD_TIMES),
    { startPeriod: 1, endPeriod: 2 },
  );
  assert.deepEqual(
    examPeriodRange({ time: "16:30-17:15" }, PERIOD_TIMES),
    { startPeriod: 8, endPeriod: 8 },
  );
  assert.deepEqual(
    examPeriodRange({ time: "14:30-16:30" }, PERIOD_TIMES),
    { startPeriod: 5, endPeriod: 7 },
  );
  assert.deepEqual(
    examPeriodRange({ time: "09:00" }, PERIOD_TIMES),
    { startPeriod: 1, endPeriod: 1 },
  );
  assert.equal(examPeriodRange({ time: "12:10-13:20" }, PERIOD_TIMES), null);
  assert.equal(examPeriodRange({ time: "" }, PERIOD_TIMES), null);
});

test("rejects a response without a rows array", () => {
  assert.throws(() => parseExamResponse('{"success":false,"message":"登录已失效"}'), /登录已失效/);
  assert.throws(() => parseExamResponse("<html>login</html>"), /无法识别/);
});

test("normalizes custom exams separately and preserves their source", () => {
  const [custom] = normalizeCustomExams(
    [
      {
        id: "custom-exam-1",
        course: "通信原理",
        date: "2026-11-06",
        time: "14:30-16:30",
        location: "教3-101",
        source: "custom",
        createdAt: 123,
      },
    ],
    new Date(2026, 9, 29, 12),
  );
  assert.equal(custom.source, "custom");
  assert.equal(custom.course, "通信原理");
  assert.equal(custom.time, "14:30-16:30");
  assert.equal(custom.startAt, new Date(2026, 10, 6, 14, 30).getTime());
  assert.equal(custom.createdAt, 123);
});

test("merges official and custom exams without mutating either list", () => {
  const official = normalizeExams([row({ kcmc: "官方考试" })]);
  const custom = normalizeCustomExams([
    {
      id: "custom-merge",
      course: "自定义考试",
      date: "2026-11-01",
      time: "09:00-10:00",
      location: "教1-101",
    },
  ]);
  const originalOfficial = structuredClone(official);
  const originalCustom = structuredClone(custom);
  const merged = mergeExamLists(official, custom, new Date(2026, 9, 29, 12));

  assert.deepEqual(
    merged.map((exam) => [exam.course, exam.source]),
    [
      ["自定义考试", "custom"],
      ["官方考试", "official"],
    ],
  );
  assert.deepEqual(official, originalOfficial);
  assert.deepEqual(custom, originalCustom);
});

test("single-time exam without end time is not immediately ended at start time and keeps active reminders", () => {
  const [exam] = normalizeCustomExams(
    [
      {
        id: "single-time",
        course: "电路分析",
        date: "2026-11-03",
        time: "09:00",
        location: "教1-101",
      },
    ],
    new Date(2026, 10, 3, 9, 0),
  );
  assert.equal(exam.endAt, null);
  assert.equal(examCountdown(exam, new Date(2026, 10, 3, 9, 1)).ended, false);
  assert.equal(examCountdown(exam, new Date(2026, 10, 3, 9, 1)).label, "今天");

  const active = buildExamReminderEvents([exam], new Date(2026, 10, 3, 9, 2));
  assert.equal(active.length, 1);
  assert.equal(active[0].kind, "exam-soon");
});

test("拒绝缺页、失败和损坏的考试响应，保留明确空列表",()=>{
 for(const bad of [{rows:[],total:3},{data:{rows:[row()],total:2}},{rows:[],success:false},
    {rows:[null],total:1}])
   assert.throws(()=>parseExamResponse(JSON.stringify(bad)));
 assert.deepEqual(parseExamResponse('{"rows":[],"total":"0"}'),[]);
});

test("考试按原始总数检查缺页，再合并相同安排，保留撞号的不同考试",()=>{
 const a={id:"same",course:"物理",date:"2026-12-12"};
 const rows=[a,{...a},{...a,course:"数学"},{...a,id:"same-2",course:"英语"}];
 const result=parseExamResponse(JSON.stringify({total:4,rows}));
 assert.equal(result.length,3);
 assert.equal(new Set(result.map(x=>x.id)).size,3);
 assert.throws(()=>parseExamResponse(JSON.stringify({total:5,rows})));
 assert.equal(parseExamResponse(JSON.stringify({rows:[row(),row()]})).length,1);
});
