import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  buildClassroomAvailability,
  diffSchoolCourses,
  normalizeCourseNotes,
  parseCreditAuditResponse,
} from "../app/src/phase4.js";
import { buildBackupPayload, parseBackupPayload } from "../app/src/backup.js";

test("buildClassroomAvailability infers free rooms from building inventory minus occupied day rows", () => {
  const res = buildClassroomAvailability({
    inventoryRooms: ["教2-305", "教2-420", "教2-527"],
    dayRows: [
      { jxcdmc: "教2-420", jcdm: "0304" },
      { jxcdmc: "教2-527", jcdm: "0102" },
    ],
    selectedSlotKeys: ["3-4"],
    onlyFree: true,
  });

  assert.equal(res.totalCount, 3);
  assert.equal(res.freeCount, 2);
  assert.deepEqual(
    res.rooms.map((r) => r.name),
    ["教2-305", "教2-527"],
  );

  const filtered = buildClassroomAvailability({
    inventoryRooms: ["教2-305", "教2-420", "教2-527"],
    dayRows: [{ jxcdmc: "教2-420", jcdm: "0304" }],
    selectedSlotKeys: ["3-4"],
    onlyFree: false,
    filterText: "420",
  });
  assert.equal(filtered.rooms.length, 1);
  assert.equal(filtered.rooms[0].isFree, false);
});

test("parseCreditAuditResponse parses official xxzyxx!xxzyList.action summary rows", () => {
  const sample = JSON.stringify([
    {
      tjmc1: "信息工程[培养方案]课程获得学分",
      tjz1: "120.5",
      tjmc2: "平均绩点",
      tjz2: "3.45",
      tjmc3: "不及格门数",
      tjz3: "0",
      tjmc4: "专业基础课学分大于等于40.5学分",
      tjz4: "36",
      tjmc5: "公共选修课学分大于等于12学分",
      tjz5: "12",
      tjmc6: "总学分(计划内+公选)学分大于等于163学分",
      tjz6: "132.5",
      tjmc7: "体测要求总分大于等于50分",
      tjz7: "78",
    },
  ]);

  const parsed = parseCreditAuditResponse(sample);
  assert.equal(parsed.gpa, "3.45");
  assert.equal(parsed.failedCount, "0");
  assert.equal(parsed.totalEarned, 132.5);
  assert.equal(parsed.totalReq, 163);
  assert.equal(parsed.totalRemaining, 30.5);
  assert.equal(parsed.items.length, 3);
  assert.equal(parsed.items[0].name, "专业基础课");
  assert.equal(parsed.items[0].done, false);
  assert.equal(parsed.items[0].remaining, 4.5);
  assert.equal(parsed.items[1].done, true);
  assert.equal(parsed.items[2].unit, "分");
});

test("diffSchoolCourses detects room changes, time changes, additions, and removals", () => {
  const prev = [
    { week: 16, weekday: 3, startPeriod: 1, endPeriod: 2, name: "数字图像处理", room: "教2-527" },
    { week: 16, weekday: 4, startPeriod: 6, endPeriod: 7, name: "现代通信网", room: "教3-301" },
    { week: 17, weekday: 1, startPeriod: 1, endPeriod: 2, name: "形势与政策", room: "3号大教室" },
  ];
  const next = [
    { week: 16, weekday: 3, startPeriod: 1, endPeriod: 2, name: "数字图像处理", room: "教2-420" },
    { week: 16, weekday: 5, startPeriod: 3, endPeriod: 4, name: "现代通信网", room: "教3-301" },
    { week: 17, weekday: 2, startPeriod: 8, endPeriod: 9, name: "机器学习导论", room: "教4-105" },
  ];

  const diff = diffSchoolCourses(prev, next);
  assert.equal(diff.hasChanges, true);
  assert.equal(diff.changes.length, 4);
  assert.deepEqual(
    diff.changes.map((c) => c.type),
    ["room", "time", "add", "remove"],
  );
  assert.match(diff.changes[0].detail, /教2-527 → 教2-420/);
  assert.match(diff.changes[1].detail, /周四 6-7节 → 周五 3-4节/);
});

test("normalizeCourseNotes and backup round-trip preserve personal course notes", () => {
  const notes = normalizeCourseNotes({
    " 数字图像处理 ": "平时20% + 期末60%",
    "空备注": "   ",
  });
  assert.deepEqual(notes, { 数字图像处理: "平时20% + 期末60%" });

  const payload = buildBackupPayload({ courseNotes: notes });
  const restored = parseBackupPayload(JSON.stringify(payload));
  assert.deepEqual(restored.data.courseNotes, notes);
});

test("bundled WebView script includes Phase 4 functions", async () => {
  const bundleJs = await readFile(
    new URL("../native-android/assets/public/src/bundle.js", import.meta.url),
    "utf8",
  );
  assert.match(bundleJs, /function buildClassroomAvailability\(/);
  assert.match(bundleJs, /function parseCreditAuditResponse\(/);
  assert.match(bundleJs, /function diffSchoolCourses\(/);
});
