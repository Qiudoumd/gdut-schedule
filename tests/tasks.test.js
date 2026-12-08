import test from "node:test";
import assert from "node:assert/strict";

import {
  buildTaskReminderEvents,
  buildUpcomingScheduleSummary,
  normalizeTasks,
  taskCountdown,
} from "../app/src/tasks.js";
import { buildDailyCourseReminderEvents } from "../app/src/schedule.js";

test("normalizeTasks preserves date/time and milestone defaults", () => {
  const tasks = normalizeTasks([
    {
      id: "t1",
      title: "计网大作业提交",
      course: "计算机网络",
      dueDate: "2026-12-12",
      dueTime: "23:59",
    },
    { title: "" },
  ]);

  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].dueDate, "2026-12-12");
  assert.equal(tasks[0].dueTime, "23:59");
  assert.deepEqual(tasks[0].milestones, ["7d", "3d", "1d", "0d"]);
});

test("buildTaskReminderEvents emits silent 09:00 milestones and 2-hour single-alert sprint", () => {
  const now = new Date(2026, 11, 4, 8, 0, 0);
  const [task] = normalizeTasks([
    {
      id: "t-ddl",
      title: "数字图像实验报告",
      dueDate: "2026-12-12",
      dueTime: "23:59",
      milestones: ["7d", "3d", "1d", "0d"],
    },
  ]);

  const events = buildTaskReminderEvents([task], now);
  assert.equal(events.length, 5);
  assert.deepEqual(
    events.map((e) => e.id),
    [
      "task-t-ddl-7d",
      "task-t-ddl-3d",
      "task-t-ddl-1d",
      "task-t-ddl-0d-am",
      "task-t-ddl-2h",
    ],
  );
  assert.equal(events[0].silent, true);
  assert.equal(events[3].silent, true);
  assert.equal(events[4].silent, false);
  assert.equal(
    events[4].notifyAt,
    new Date(2026, 11, 12, 21, 59, 0).getTime(),
  );
  assert.equal(
    events[4].expireAt,
    new Date(2026, 11, 13, 0, 4, 0).getTime(),
  );

  // Completed tasks must cancel all upcoming reminders
  assert.equal(buildTaskReminderEvents([{ ...task, done: true }], now).length, 0);
});

test("daily course reminders append 7-day upcoming schedule summary", () => {
  const now = new Date(2026, 11, 4, 10, 0, 0);
  const [task] = normalizeTasks([
    {
      id: "t-soon",
      title: "计网大作业",
      dueDate: "2026-12-07",
      dueTime: "23:59",
    },
  ]);
  const courses = [
    {
      id: "c1",
      name: "数字图像处理",
      room: "教2-527",
      dateKey: "2026-12-05",
      startPeriod: 1,
      endPeriod: 2,
    },
  ];
  const daily = buildDailyCourseReminderEvents(courses, null, now, 2, {
    reminderTime: "18:00",
    upcomingSummaryForDate: (date) =>
      buildUpcomingScheduleSummary([], [task], date, 7),
  });
  assert.equal(daily.length, 1);
  assert.match(daily[0].content, /📌 7天内日程\(1\)：计网大作业\(3天后\)/);
  assert.equal(taskCountdown(task, now).label, "剩3天");

  // A task due tomorrow must say (明天), never (今天), when the evening reminder fires today,
  // while an already-passed task earlier today is excluded and tonight's DDL says (今天23:59).
  const [pastTodayTask, tonightTask, tomorrowTask] = normalizeTasks([
    {
      id: "t-past-today",
      title: "早间实验提交",
      dueDate: "2026-12-04",
      dueTime: "12:00",
    },
    {
      id: "t-tonight",
      title: "今晚小测",
      dueDate: "2026-12-04",
      dueTime: "23:59",
    },
    {
      id: "t-tomorrow",
      title: "离散数学作业",
      dueDate: "2026-12-05",
      dueTime: "23:59",
    },
  ]);
  const dailyTomorrow = buildDailyCourseReminderEvents(courses, null, now, 2, {
    reminderTime: "18:00",
    upcomingSummaryForDate: (date) =>
      buildUpcomingScheduleSummary([], [pastTodayTask, tonightTask, tomorrowTask], date, 7),
  });
  assert.doesNotMatch(dailyTomorrow[0].content, /早间实验提交/);
  assert.match(dailyTomorrow[0].content, /今晚小测\(今天23:59\)/);
  assert.match(dailyTomorrow[0].content, /离散数学作业\(明天\)/);
});

test("conciseChipTitle preserves emoji surrogate pairs without splitting", () => {
  const now = new Date(2026, 11, 4, 8, 0, 0);
  const [task] = normalizeTasks([
    {
      id: "t-emoji",
      title: "📝🔥计网实验报告",
      dueDate: "2026-12-04",
      dueTime: "23:59",
      milestones: ["0d"],
    },
  ]);
  const events = buildTaskReminderEvents([task], now);
  assert.ok(events.length >= 1);
  // No lone UTF-16 surrogate halves in chipLeft
  for (const ev of events) {
    assert.doesNotMatch(ev.chipLeft, /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/);
  }
});

test("2-hour sprint still fires when 0d morning reminder is disabled, but stops when all milestones are off", () => {
  const now = new Date(2026, 11, 4, 8, 0, 0);
  const [without0d, muted] = normalizeTasks([
    {
      id: "t-no-0d",
      title: "计网报告",
      dueDate: "2026-12-10",
      dueTime: "23:59",
      milestones: ["3d", "1d"],
    },
    {
      id: "t-muted",
      title: "静音待办",
      dueDate: "2026-12-10",
      dueTime: "23:59",
      milestones: [],
    },
  ]);

  const eventsWithout0d = buildTaskReminderEvents([without0d], now);
  assert.deepEqual(
    eventsWithout0d.map((e) => e.id),
    ["task-t-no-0d-3d", "task-t-no-0d-1d", "task-t-no-0d-2h"],
  );
  assert.equal(buildTaskReminderEvents([muted], now).length, 0);
});
