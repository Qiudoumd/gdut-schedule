import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  BACKUP_APP_ID,
  BACKUP_SCHEMA_VERSION,
  buildAutoDndWindows,
  buildBackupPayload,
  parseBackupPayload,
} from "../app/src/backup.js";

test("buildBackupPayload and parseBackupPayload round-trip full data without credentials", () => {
  const payload = buildBackupPayload({
    semester: "202601",
    rawSchoolCourses: [{ kcmc: "数字图像处理", xnxqdm: "202601", xq: "1", jcdm: "0102" }],
    anchor: { week: 16, monday: "2026-12-14" },
    fetchedAt: 1797340000000,
    customCourseRules: [{ id: "c1", name: "深度学习研讨", weekday: 2, startPeriod: 3, endPeriod: 4 }],
    hiddenSchoolCourses: ["202601|1|1-2|数字图像处理"],
    officialExams: [{ id: "oe1", course: "数字图像处理", date: "2026-12-25" }],
    customExams: [{ id: "e1", course: "信号与系统", date: "2026-12-28", time: "14:40-16:40" }],
    examFetchedAt: 1797340001000,
    tasks: [
      { id: "t1", title: "实验三报告", dueAt: "2026-12-20T23:59:00", completed: false },
      { id: "t2", title: "已交作业", dueAt: "2026-12-10T18:00:00", completed: true },
    ],
    grades: [{ course: "现代通信网", score: "86", gpa: 3.6, credit: 2 }],
    gradeFetchedAt: 1797340002000,
    reminderSettings: { leadMinutes: 25, examLeadMinutes: 45, afterStartMinutes: 5 },
    automationSettings: {
      wearable: { enabled: true, courses: true, exams: true, tasks: false },
      dnd: { enabled: true, includeExams: true, leadMinutes: 5 },
    },
    themeMode: "dark",
    weekendMode: "show",
    now: new Date("2026-12-15T12:00:00.000Z"),
  });

  assert.equal(payload.app, BACKUP_APP_ID);
  assert.equal(payload.schemaVersion, BACKUP_SCHEMA_VERSION);
  assert.equal(payload.exportedAt, "2026-12-15T12:00:00.000Z");

  const serialized = JSON.stringify(payload);
  assert.equal(serialized.includes("Cookie"), false);
  assert.equal(serialized.includes("password"), false);

  const parsed = parseBackupPayload(serialized);
  assert.equal(parsed.summary.schoolCourseCount, 1);
  assert.equal(parsed.summary.customCourseCount, 1);
  assert.equal(parsed.summary.courseCount, 2);
  assert.equal(parsed.summary.hiddenCourseCount, 1);
  assert.equal(parsed.summary.examCount, 2);
  assert.equal(parsed.summary.customExamCount, 1);
  assert.equal(parsed.summary.taskCount, 2);
  assert.equal(parsed.summary.pendingTaskCount, 1);
  assert.equal(parsed.summary.gradeCount, 1);
  assert.equal(parsed.data.semester, "202601");
  assert.equal(parsed.data.themeMode, "dark");
  assert.equal(parsed.data.weekendMode, "show");
  assert.equal(parsed.data.automationSettings.wearable.enabled, true);
  assert.equal(parsed.data.automationSettings.dnd.leadMinutes, 5);

  // Backward compatibility with schemaVersion 1 backups
  const v1 = parseBackupPayload(
    JSON.stringify({
      app: BACKUP_APP_ID,
      schemaVersion: 1,
      exportedAt: "2026-12-15T10:00:00.000Z",
      data: { customCourseRules: [{ id: "c0" }], tasks: [] },
    }),
  );
  assert.equal(v1.summary.customCourseCount, 1);
  assert.equal(v1.summary.schoolCourseCount, 0);
});

test("parseBackupPayload rejects malformed or foreign JSON payloads", () => {
  assert.throws(() => parseBackupPayload("not-json"), /JSON/);
  assert.throws(() => parseBackupPayload('{"app":"other-app","schemaVersion":1,"data":{}}'), /广工课表/);
  assert.throws(() => parseBackupPayload('{"app":"gdut-schedule","schemaVersion":99,"data":{}}'), /版本/);
  assert.throws(() => parseBackupPayload('{"app":"gdut-schedule","schemaVersion":1}'), /缺少数据/);
});

test("buildAutoDndWindows merges adjacent classes and respects includeExams", () => {
  const now = new Date(2026, 11, 15, 7, 0, 0, 0); // 2026-12-15 07:00 (Tuesday, weekday=2)
  const monday = new Date(2026, 11, 14, 0, 0, 0, 0); // 2026-12-14 Monday
  const anchor = { week: 16, monday };

  const courses = [
    // Periods 1-2 (08:30-10:05) and 3-4 (10:25-12:00) -> 20 min gap, should stay separate
    { week: 16, weekday: 2, startPeriod: 1, endPeriod: 2 },
    { week: 16, weekday: 2, startPeriod: 3, endPeriod: 4 },
    // Adjacent periods 6-7 (14:40-16:15) and 8-8 (16:15? No, 16:15->16:30 gap is 15m, overlapping test:)
    { week: 16, weekday: 2, startPeriod: 6, endPeriod: 7 },
    { week: 16, weekday: 2, startPeriod: 7, endPeriod: 8 },
  ];
  const examStart = new Date(2026, 11, 16, 14, 40, 0, 0).getTime();
  const examEnd = new Date(2026, 11, 16, 16, 40, 0, 0).getTime();
  const exams = [{ startAt: examStart, endAt: examEnd }];

  const withExams = buildAutoDndWindows({
    courses,
    anchor,
    exams,
    now,
    daysAhead: 7,
    includeExams: true,
  });
  assert.equal(withExams.length, 4);
  assert.equal(withExams[2].startAt, new Date(2026, 11, 15, 14, 40, 0, 0).getTime());
  assert.equal(withExams[2].endAt, new Date(2026, 11, 15, 17, 15, 0, 0).getTime());
  assert.equal(withExams[3].startAt, examStart);

  const withoutExams = buildAutoDndWindows({
    courses,
    anchor,
    exams,
    now,
    daysAhead: 7,
    includeExams: false,
  });
  assert.equal(withoutExams.length, 3);
});

test("native backup export and import listeners read postEvent success/text/message fields", async () => {
  const appJs = await readFile(new URL("../app/src/app.js", import.meta.url), "utf8");
  const exportSection = appJs.match(/addEventListener\("gdut-backup-export",[\s\S]*?\}\);/)?.[0] || "";
  const importSection = appJs.match(/addEventListener\("gdut-backup-import",[\s\S]*?\}\);/)?.[0] || "";
  assert.match(exportSection, /detail\.success/);
  assert.match(exportSection, /detail\.text/);
  assert.match(exportSection, /detail\.message/);
  assert.match(importSection, /detail\.success/);
  assert.match(importSection, /detail\.text/);
  assert.match(importSection, /detail\.message/);
});

test("bundled WebView script includes backup.js functions", async () => {
  const bundleJs = await readFile(
    new URL("../native-android/assets/public/src/bundle.js", import.meta.url),
    "utf8",
  );
  assert.match(bundleJs, /function buildBackupPayload\(/);
  assert.match(bundleJs, /function parseBackupPayload\(/);
  assert.match(bundleJs, /function buildAutoDndWindows\(/);
});

test("parseBackupPayload counts pending tasks via done flag and app.js avoids background clipboard reads", async () => {
  const parsed = parseBackupPayload(
    JSON.stringify({
      app: BACKUP_APP_ID,
      schemaVersion: 2,
      exportedAt: "2026-12-16T10:00:00.000Z",
      data: {
        tasks: [
          { id: "1", done: true },
          { id: "2", done: false },
        ],
      },
    }),
  );
  assert.equal(parsed.summary.taskCount, 2);
  assert.equal(parsed.summary.pendingTaskCount, 1);

  const appJs = await readFile(new URL("../app/src/app.js", import.meta.url), "utf8");
  const buildBackupFn = appJs.match(/function buildCurrentBackupJson\(\)[\s\S]*?\n\}/)?.[0] || "";
  const applyBackupFn = appJs.match(/function applyRestoredBackup\(parsed\)[\s\S]*?\n\}/)?.[0] || "";
  const refreshBannerFn = appJs.match(/function refreshBackupAutoBanner\(\)[\s\S]*?\n\}/)?.[0] || "";
  assert.match(buildBackupFn, /ensureTasksLoaded\(\)/);
  assert.doesNotMatch(applyBackupFn, /resetAcademicHistory|academicSync\.reset/);
  assert.match(applyBackupFn, /syncFocusSchedule\(\)/);
  assert.doesNotMatch(refreshBannerFn, /readClipboardBackupCandidate/);
});

test("拒绝空壳、错误类型和损坏的备份，记录旧备份缺失类别",()=>{
 const parse=data=>parseBackupPayload(JSON.stringify({app:BACKUP_APP_ID,schemaVersion:2,data}));
 for(const fields of [{rawSchoolCourses:null},{schoolCourses:null},{rawSchoolCourses:null,schoolCourses:[]},{rawSchoolCourses:[],schoolCourses:null}]){
   assert.throws(()=>parse({...fields,tasks:[{title:"作业"}]}),/损坏/);
 }
 assert.deepEqual(parse({rawSchoolCourses:[],tasks:[{title:"作业"}]}).data.rawSchoolCourses,[]);
 for(const data of [{},{courseNotes:"bad"},{courseNotes:[]},{courseNotes:{数学:" "}},{grades:[]},{grades:[null]},{tasks:"bad"},{tasks:[{}],grades:false}])assert.throws(()=>parse(data));
 assert.deepEqual(parse({tasks:[{title:"作业"}]}).supplied,["tasks"]);
});

test("仅含待办的备份不能覆盖学期、周次和同步时间",()=>{
 const parsed=parseBackupPayload(JSON.stringify({app:BACKUP_APP_ID,schemaVersion:2,data:{
   semester:"202602",anchor:{week:3,monday:"2027-03-15"},fetchedAt:42,gradeFetchedAt:42,examFetchedAt:42,
   tasks:[{title:"作业"}]
 }}));
 assert.deepEqual(parsed.supplied,["tasks"]);
 const legacy=parseBackupPayload(JSON.stringify({app:BACKUP_APP_ID,schemaVersion:1,data:{
   semester:"202602",schoolCourses:[{kcmc:"新课"}]
 }}));
 assert.ok(legacy.supplied.includes("semester"));
});
test("仅内部保护性快照可以恢复到只有设置的状态",()=>{
 const text=JSON.stringify(buildBackupPayload({themeMode:"dark",weekendMode:"hide"}));
 assert.throws(()=>parseBackupPayload(text),/没有可恢复/);
 const local=parseBackupPayload(text,{localRecovery:true});
 assert.equal(local.data.themeMode,"dark");
 assert.equal(local.data.weekendMode,"hide");
 assert.throws(()=>parseBackupPayload(JSON.stringify({app:BACKUP_APP_ID,schemaVersion:2,data:{}}),{localRecovery:true}));
});
