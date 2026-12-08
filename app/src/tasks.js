import { localDateKey, parseDateKey } from "./schedule.js";

function taskCleanText(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function taskDateParts(raw) {
  const match = String(raw || "").trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  return {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
  };
}

export const TASKS_STORAGE_KEY = "gdut_schedule_tasks_v1";
export const TASK_MILESTONES = ["7d", "3d", "1d", "0d"];

const MILESTONE_DAYS = {
  "7d": 7,
  "3d": 3,
  "1d": 1,
  "0d": 0,
};

const MILESTONE_LABELS = {
  "7d": "7天前",
  "3d": "3天前",
  "1d": "1天前",
  "0d": "当天",
};

const NODE_DISPLAY_MS = 30 * 60 * 1000;
const SPRINT_LEAD_MS = 2 * 60 * 60 * 1000;
const SPRINT_AFTER_MS = 5 * 60 * 1000;

function taskParseClock(raw) {
  const match = String(raw || "").trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return {
    hour,
    minute,
    label: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`,
  };
}

export function normalizeMilestones(list) {
  if (!Array.isArray(list)) return [...TASK_MILESTONES];
  const valid = TASK_MILESTONES.filter((key) => list.includes(key));
  return valid;
}

export function normalizeTaskRecord(record) {
  const title = taskCleanText(record?.title);
  const dateObj = parseDateKey(record?.dueDate);
  const clock = taskParseClock(record?.dueTime || "23:59") || {
    hour: 23,
    minute: 59,
    label: "23:59",
  };
  if (!title || !dateObj) return null;

  const dueDate = localDateKey(dateObj);
  const dueAt = new Date(
    dateObj.getFullYear(),
    dateObj.getMonth(),
    dateObj.getDate(),
    clock.hour,
    clock.minute,
    0,
    0,
  ).getTime();

  return {
    id:
      taskCleanText(record?.id) ||
      `task-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title,
    course: taskCleanText(record?.course),
    dueDate,
    dueTime: clock.label,
    dueAt,
    note: taskCleanText(record?.note),
    milestones: normalizeMilestones(record?.milestones),
    done: Boolean(record?.done),
    doneAt: record?.done && Number.isFinite(Number(record?.doneAt)) ? Number(record.doneAt) : null,
    pinnedToIsland: Boolean(record?.pinnedToIsland) && !record?.done,
    createdAt: Number.isFinite(Number(record?.createdAt))
      ? Number(record.createdAt)
      : Date.now(),
    updatedAt: Number.isFinite(Number(record?.updatedAt))
      ? Number(record.updatedAt)
      : Date.now(),
  };
}

export function normalizeTasks(records) {
  const seen = new Set();
  const tasks = [];
  for (const raw of Array.isArray(records) ? records : []) {
    const task = normalizeTaskRecord(raw);
    if (!task || seen.has(task.id)) continue;
    seen.add(task.id);
    tasks.push(task);
  }
  return tasks;
}

export function taskCountdown(task, now = new Date()) {
  if (task?.done) {
    return { done: true, overdue: false, days: null, label: "已完成", level: "done" };
  }
  const nowDate = new Date(now);
  const nowMs = nowDate.getTime();
  const todayParts = taskDateParts(localDateKey(nowDate));
  const dueParts = taskDateParts(task?.dueDate);
  if (!todayParts || !dueParts || !Number.isFinite(task?.dueAt)) {
    return { done: false, overdue: false, days: null, label: "待定", level: "normal" };
  }

  const todayUtc = Date.UTC(todayParts.year, todayParts.month - 1, todayParts.day);
  const dueUtc = Date.UTC(dueParts.year, dueParts.month - 1, dueParts.day);
  const days = Math.round((dueUtc - todayUtc) / 86_400_000);
  const diffMs = Number(task.dueAt) - nowMs;

  if (diffMs <= 0) {
    return { done: false, overdue: true, days, label: "已逾期", level: "urgent" };
  }
  if (days === 0) {
    const hours = Math.max(1, Math.ceil(diffMs / 3_600_000));
    return {
      done: false,
      overdue: false,
      days: 0,
      label: diffMs <= SPRINT_LEAD_MS ? `剩${hours}时` : "今天",
      level: "urgent",
    };
  }
  if (days === 1) {
    return { done: false, overdue: false, days: 1, label: "明天", level: "soon" };
  }
  return {
    done: false,
    overdue: false,
    days,
    label: `剩${days}天`,
    level: days <= 3 ? "soon" : "normal",
  };
}

export function sortTasks(tasks, now = new Date()) {
  return [...(tasks || [])].sort((left, right) => {
    if (Boolean(left.done) !== Boolean(right.done)) {
      return left.done ? 1 : -1;
    }
    if (left.done) {
      return (right.doneAt || right.updatedAt || 0) - (left.doneAt || left.updatedAt || 0);
    }
    return (left.dueAt || 0) - (right.dueAt || 0);
  });
}

export function milestoneSummaryLabel(milestones) {
  const list = normalizeMilestones(milestones);
  if (!list.length) return "仅手动上岛";
  return list.map((key) => MILESTONE_LABELS[key] || key).join(" · ");
}

function conciseChipTitle(title, prefix = "DDL·", maxChars = 7) {
  const clean = taskCleanText(title).replace(/\s+/g, "");
  const available = Math.max(2, maxChars - [...prefix].length);
  return `${prefix}${[...clean].slice(0, available).join("")}`;
}

function taskDetailText(task, extraLine = "") {
  const lines = [
    `截止  ${task.dueDate.slice(5)} ${task.dueTime}`,
    task.course ? `课程  ${task.course}` : "",
    task.note ? `备注  ${task.note}` : "",
    extraLine,
  ].filter(Boolean);
  return lines.join("\n");
}

/**
 * Build silent 09:00 milestone reminders (7d / 3d / 1d / same-day) plus a
 * single-alert 2-hour sprint reminder before the deadline.
 */
export function buildTaskReminderEvents(tasks, now = new Date(), options = {}) {
  const nowMs = new Date(now).getTime();
  const anchorClock = taskParseClock(options?.nodeTime || "09:00") || {
    hour: 9,
    minute: 0,
    label: "09:00",
  };
  const nodeDurationMs =
    Math.max(5, Math.min(120, Number(options?.nodeMinutes) || 30)) * 60 * 1000;
  const events = [];

  for (const task of tasks || []) {
    if (task?.done || !Number.isFinite(task?.dueAt)) continue;
    const dueDate = parseDateKey(task.dueDate);
    if (!dueDate) continue;
    const milestones = normalizeMilestones(task.milestones);
    const sprintAt = task.dueAt - SPRINT_LEAD_MS;
    const sprintExpireAt = task.dueAt + SPRINT_AFTER_MS;

    for (const key of milestones) {
      const offsetDays = MILESTONE_DAYS[key];
      if (!Number.isFinite(offsetDays)) continue;

      if (key !== "0d") {
        const trigger = new Date(
          dueDate.getFullYear(),
          dueDate.getMonth(),
          dueDate.getDate() - offsetDays,
          anchorClock.hour,
          anchorClock.minute,
          0,
          0,
        );
        const notifyAt = trigger.getTime();
        const expireAt = Math.min(notifyAt + nodeDurationMs, sprintAt);
        if (notifyAt < sprintAt && expireAt > nowMs) {
          events.push({
            id: `task-${task.id}-${key}`,
            taskId: task.id,
            kind: "task-milestone",
            silent: true,
            title: `${task.title} · 还有 ${offsetDays} 天`,
            startAt: task.dueAt,
            endAt: task.dueAt,
            notifyAt,
            expireAt,
            chipLeft: conciseChipTitle(task.title, "DDL·"),
            chipRight: `剩${offsetDays}天`,
            chipBadge: task.dueTime,
            content: taskDetailText(task, `提醒  距离截止还有 ${offsetDays} 天（静默上岛）`),
          });
        }
        continue;
      }

      // Same-day morning 09:00 silent heads-up (skip if deadline is before 11:00)
      const morningTrigger = new Date(
        dueDate.getFullYear(),
        dueDate.getMonth(),
        dueDate.getDate(),
        anchorClock.hour,
        anchorClock.minute,
        0,
        0,
      );
      const morningAt = morningTrigger.getTime();
      const morningExpireAt = Math.min(morningAt + nodeDurationMs, sprintAt);
      if (morningAt < sprintAt && morningExpireAt > nowMs) {
        events.push({
          id: `task-${task.id}-0d-am`,
          taskId: task.id,
          kind: "task-day",
          silent: true,
          title: `${task.title} · 今日截止`,
          startAt: task.dueAt,
          endAt: task.dueAt,
          notifyAt: morningAt,
          expireAt: morningExpireAt,
          chipLeft: conciseChipTitle(task.title, "DDL·"),
          chipRight: "今日截止",
          chipBadge: task.dueTime,
          content: taskDetailText(task, "提醒  今天截止（静默早间提示）"),
        });
      }
    }

    // Final 2-hour sprint (fires whenever the task keeps at least one milestone enabled,
    // independent of whether the 09:00 same-day "0d" heads-up is toggled on)
    if (milestones.length > 0 && sprintExpireAt > nowMs) {
      events.push({
        id: `task-${task.id}-2h`,
        taskId: task.id,
        kind: "task-sprint",
        silent: false,
        title: `${task.title} · 即将截止`,
        startAt: task.dueAt,
        endAt: task.dueAt,
        notifyAt: sprintAt,
        expireAt: sprintExpireAt,
        chipLeft: conciseChipTitle(task.title, "剩2时·"),
        chipRight: "最后2小时",
        chipBadge: task.dueTime,
        content: taskDetailText(task, "状态  距离截止不到 2 小时，完成后可点击标记"),
      });
    }
  }

  return events.sort((left, right) => left.notifyAt - right.notifyAt);
}

export function buildPinnedTaskIslandPayload(task) {
  if (!task || task.done) return null;
  const cd = taskCountdown(task);
  return {
    id: `task-pin-${task.id}`,
    taskId: task.id,
    kind: "task-pin",
    silent: true,
    title: `${task.title} · 盯办中`,
    startAt: task.dueAt,
    endAt: task.dueAt,
    notifyAt: Date.now(),
    expireAt: Math.max(Date.now() + 12 * 3600 * 1000, task.dueAt + SPRINT_AFTER_MS),
    chipLeft: conciseChipTitle(task.title, "DDL·"),
    chipRight: cd.label,
    chipBadge: task.dueTime,
    content: taskDetailText(task, "状态  手动上岛盯办中，完成后可点击标记"),
  };
}

/**
 * Summarize upcoming exams and incomplete tasks within [fromDate, fromDate + days]
 * so daily course island reminders can append nearby schedules.
 */
export function buildUpcomingScheduleSummary(exams, tasks, fromDate, days = 7) {
  const start = new Date(
    fromDate.getFullYear(),
    fromDate.getMonth(),
    fromDate.getDate(),
    0,
    0,
    0,
    0,
  );
  const startMs = Math.max(start.getTime(), fromDate.getTime());
  const endMs = start.getTime() + Math.max(1, days) * 86_400_000 - 1;
  const items = [];

  for (const task of tasks || []) {
    if (task?.done || !Number.isFinite(task?.dueAt)) continue;
    if (task.dueAt < startMs || task.dueAt > endMs) continue;
    const diffDays = Math.max(
      0,
      Math.round(
        (Date.UTC(
          Number(task.dueDate.slice(0, 4)),
          Number(task.dueDate.slice(5, 7)) - 1,
          Number(task.dueDate.slice(8, 10)),
        ) -
          Date.UTC(start.getFullYear(), start.getMonth(), start.getDate())) /
          86_400_000,
      ),
    );
    const when = diffDays === 0 ? `今天${task.dueTime}` : diffDays === 1 ? "明天" : `${diffDays}天后`;
    items.push({ at: task.dueAt, label: `${task.title}(${when})` });
  }

  for (const exam of exams || []) {
    const startAt = Number(exam?.startAt);
    if (!Number.isFinite(startAt) || startAt < startMs || startAt > endMs) continue;
    const d = new Date(startAt);
    const diffDays = Math.max(
      0,
      Math.round(
        (Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) -
          Date.UTC(start.getFullYear(), start.getMonth(), start.getDate())) /
          86_400_000,
      ),
    );
    const when = diffDays === 0 ? "今天" : diffDays === 1 ? "明天" : `${diffDays}天后`;
    items.push({ at: startAt, label: `考·${exam.course}(${when})` });
  }

  items.sort((a, b) => a.at - b.at);
  if (!items.length) return "";
  const preview = items
    .slice(0, 2)
    .map((item) => item.label)
    .join("、");
  const extra = items.length > 2 ? ` 等${items.length}项` : "";
  return `7天内日程(${items.length})：${preview}${extra}`;
}
