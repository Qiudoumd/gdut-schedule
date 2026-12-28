import {
  appActions,
  closeDialog,
  elements,
  openDialog,
  state,
  toast,
} from "./app-core.js";
import { setPickerInputValue } from "./picker.js";
import { examCountdown } from "./exams.js";
import { escapeHtml, localDateKey, parseDateKey } from "./schedule.js";
import { parseHomeworkNotice } from "./social-ddl.js";
import {
  TASKS_STORAGE_KEY,
  TASK_MILESTONES,
  buildPinnedTaskIslandPayload,
  milestoneSummaryLabel,
  normalizeMilestones,
  normalizeTasks,
  sortTasks,
  taskCountdown,
} from "./tasks.js";

export function loadTasksFromStorage() {
  try {
    const raw = localStorage.getItem(TASKS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return normalizeTasks(Array.isArray(parsed) ? parsed : []);
  } catch {
    return [];
  }
}

export function saveTasksToStorage(tasks) {
  try {
    const text=JSON.stringify(tasks||[]);
    try{appActions.beforeDataChange?.(TASKS_STORAGE_KEY,text)}catch{}
    localStorage.setItem(TASKS_STORAGE_KEY,text);
  } catch {
    // Ignore storage quota errors
  }
}

export function ensureTasksLoaded() {
  if (!state.tasksLoaded) {
    state.tasks = loadTasksFromStorage();
    state.tasksLoaded = true;
  }
}

export function syncNativeCompletedTasks() {
  const api = window.GDUTSchedule;
  if (!api?.consumeCompletedTaskIds) return false;
  ensureTasksLoaded();
  try {
    const raw = api.consumeCompletedTaskIds();
    if (!raw) return false;
    const ids = JSON.parse(raw);
    if (!Array.isArray(ids) || !ids.length) return false;
    const idSet = new Set(ids.map(String));
    let changed = false;
    const now = Date.now();
    const unpinnedIds = [];
    state.tasks = (state.tasks || []).map((task) => {
      if (!idSet.has(String(task.id)) || task.done) return task;
      changed = true;
      if (task.pinnedToIsland) unpinnedIds.push(String(task.id));
      return { ...task, done: true, doneAt: now, pinnedToIsland: false, updatedAt: now };
    });
    if (changed) {
      saveTasksToStorage(state.tasks);
      for (const taskId of unpinnedIds) {
        try {
          api.unpinTaskIsland?.(taskId);
        } catch {
          // Ignore
        }
      }
    }
    return changed;
  } catch {
    return false;
  }
}

export function switchScheduleSubTab(tab) {
  const next = tab === "tasks" ? "tasks" : "exams";
  state.scheduleSubTab = next;
  const isTasks = next === "tasks";
  if (elements.subtabExam) {
    elements.subtabExam.classList.toggle("active", !isTasks);
    elements.subtabExam.setAttribute("aria-selected", String(!isTasks));
  }
  if (elements.subtabTask) {
    elements.subtabTask.classList.toggle("active", isTasks);
    elements.subtabTask.setAttribute("aria-selected", String(isTasks));
  }
  elements.examPanelWrap?.classList.toggle("hidden", isTasks);
  elements.taskPanelWrap?.classList.toggle("hidden", !isTasks);
  elements.examAdd?.classList.toggle("hidden", isTasks);
  elements.examRefresh?.classList.toggle("hidden", isTasks);
  elements.taskAdd?.classList.toggle("hidden", !isTasks);
  elements.taskParseBtn?.classList.toggle("hidden", !isTasks);
  if (elements.scheduleHeroTitle) {
    elements.scheduleHeroTitle.textContent = isTasks ? "事项 DDL" : "考试安排";
  }
  updateScheduleSubTabBadges();
  if (isTasks) renderTasks();
  if (typeof window.startPageRise === "function" && state.view === "exams") {
    const targetWrap = isTasks ? elements.taskPanelWrap : elements.examPanelWrap;
    window.startPageRise(
      targetWrap || elements.examsView,
      isTasks ? "md-nav-forward" : "md-nav-backward",
    );
  }
}

export function updateScheduleSubTabBadges() {
  const pendingTasks = (state.tasks || []).filter((t) => !t.done).length;
  const now = new Date();
  const upcomingExams = (state.exams || []).filter(
    (exam) => !examCountdown(exam, now).ended,
  ).length;
  if (elements.examSubtabBadge) {
    elements.examSubtabBadge.textContent = String(upcomingExams);
  }
  if (elements.taskSubtabBadge) {
    elements.taskSubtabBadge.textContent = String(pendingTasks);
  }
}

function renderTaskCard(task, now) {
  const cd = taskCountdown(task, now);
  const metaParts = [
    `截止 ${escapeHtml(task.dueDate.slice(5))} ${escapeHtml(task.dueTime)}`,
    task.course ? escapeHtml(task.course) : "",
    !task.done ? `🔔 ${escapeHtml(milestoneSummaryLabel(task.milestones))}` : "",
  ].filter(Boolean);

  return `
    <article class="task-card ${task.done ? "is-done" : ""}" data-task-id="${escapeHtml(task.id)}">
      <button
        class="task-check ${task.done ? "is-checked" : ""}"
        type="button"
        data-task-action="toggle"
        aria-label="${task.done ? "标记为未完成" : "标记为已完成"}"
      >${task.done ? "✓" : ""}</button>
      <div class="task-card-body">
        <div class="task-card-head">
          <h3 class="task-card-title">${escapeHtml(task.title)}</h3>
          <span class="task-badge is-${cd.level}">${escapeHtml(cd.label)}</span>
        </div>
        <p class="task-card-meta">${metaParts.join(" · ")}</p>
        ${task.note ? `<p class="task-card-note">${escapeHtml(task.note)}</p>` : ""}
        <div class="task-card-actions">
          ${
            !task.done
              ? `<button
                  class="task-mini-btn ${task.pinnedToIsland ? "is-pinned" : ""}"
                  type="button"
                  data-task-action="pin"
                >${task.pinnedToIsland ? "🏝️ 已上岛盯办" : "🏝️ 上岛盯办"}</button>`
              : ""
          }
          <button class="task-mini-btn" type="button" data-task-action="edit">编辑</button>
          <button class="task-mini-btn is-danger" type="button" data-task-action="delete">删除</button>
        </div>
      </div>
    </article>
  `;
}

export function renderTasks() {
  if (state.view !== "exams" || !elements.taskList) return;
  const now = new Date();
  const sorted = sortTasks(state.tasks || [], now);
  const pending = sorted.filter((item) => !item.done);
  const done = sorted.filter((item) => item.done);

  updateScheduleSubTabBadges();
  if (elements.taskCount) {
    elements.taskCount.textContent = `${pending.length} 项待办`;
  }

  if (!sorted.length) {
    if (elements.taskState) {
      elements.taskState.innerHTML =
        `<div class="empty-state"><h3>还没有事项 DDL</h3><p>点击右上角「添加事项」，可设置作业截止时间并接入 7/3/1/当天 灵动岛提醒与桌面小组件。</p></div>`;
    }
    elements.taskList.innerHTML = "";
    return;
  }

  if (elements.taskState) {
    elements.taskState.innerHTML = "";
  }

  const sections = [];
  if (pending.length) {
    sections.push(
      `<section class="task-group">
        <div class="task-group-head"><h3>进行中</h3><span>${pending.length} 项</span></div>
        ${pending.map((task) => renderTaskCard(task, now)).join("")}
      </section>`,
    );
  }
  if (done.length) {
    sections.push(
      `<section class="task-group is-done-group">
        <div class="task-group-head"><h3>已完成</h3><span>${done.length} 项</span></div>
        ${done.map((task) => renderTaskCard(task, now)).join("")}
      </section>`,
    );
  }
  elements.taskList.innerHTML = sections.join("");
}

function setMilestoneChipSelection(milestones) {
  const activeSet = new Set(normalizeMilestones(milestones));
  elements.taskMilestoneChips?.querySelectorAll(".task-milestone-chip").forEach((btn) => {
    const key = btn.dataset.milestone;
    const active = activeSet.has(key);
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-pressed", String(active));
  });
}

function readMilestoneChipSelection() {
  const selected = [];
  elements.taskMilestoneChips?.querySelectorAll(".task-milestone-chip.active").forEach((btn) => {
    if (TASK_MILESTONES.includes(btn.dataset.milestone)) {
      selected.push(btn.dataset.milestone);
    }
  });
  return selected;
}

export function openTaskDialog(task = null) {
  state.editingTaskId = task?.id || null;
  elements.taskForm.reset();
  elements.taskFormError.textContent = "";
  elements.taskDialogTitle.textContent = state.editingTaskId ? "编辑事项 DDL" : "添加事项 DDL";
  elements.taskTitleInput.value = task?.title || "";
  setPickerInputValue(elements.taskCourseInput, task?.course || "", { dispatch: false });
  elements.taskNoteInput.value = task?.note || "";
  const defaultDate = localDateKey(new Date(Date.now() + 86_400_000));
  setPickerInputValue(elements.taskDateInput, task?.dueDate || defaultDate, { dispatch: false });
  setPickerInputValue(elements.taskTimeInput, task?.dueTime || "23:59", { dispatch: false });
  setMilestoneChipSelection(task ? task.milestones : TASK_MILESTONES);
  openDialog(elements.taskDialog);
  window.setTimeout(() => {
    if (!elements.taskDialog.classList.contains("hidden")) {
      elements.taskForm?.focus?.({ preventScroll: true });
    }
  }, 410);
}

export function handleTaskSubmit(event) {
  event.preventDefault();
  elements.taskFormError.textContent = "";
  const title = elements.taskTitleInput.value.trim();
  const dateObj = parseDateKey(elements.taskDateInput.value);
  const dueTime = elements.taskTimeInput.value || "23:59";
  if (!title || !dateObj) {
    elements.taskFormError.textContent = "请填写事项名称和截止日期。";
    return;
  }

  const existing = state.editingTaskId
    ? (state.tasks || []).find((t) => t.id === state.editingTaskId)
    : null;
  const record = {
    id:
      state.editingTaskId ||
      `task-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title,
    course: elements.taskCourseInput.value.trim(),
    dueDate: localDateKey(dateObj),
    dueTime,
    note: elements.taskNoteInput.value.trim(),
    milestones: readMilestoneChipSelection(),
    done: Boolean(existing?.done),
    doneAt: existing?.doneAt || null,
    pinnedToIsland: Boolean(existing?.pinnedToIsland) && !existing?.done,
    createdAt: existing?.createdAt || Date.now(),
    updatedAt: Date.now(),
  };

  const next = normalizeTasks([
    record,
    ...(state.tasks || []).filter((t) => t.id !== record.id),
  ]);
  state.tasks = next;
  saveTasksToStorage(state.tasks);
  if (record.pinnedToIsland) {
    const payload = buildPinnedTaskIslandPayload(
      state.tasks.find((t) => t.id === record.id),
    );
    if (payload) {
      try {
        window.GDUTSchedule?.pinTaskIsland?.(JSON.stringify(payload));
      } catch {
        // Ignore non-Android preview
      }
    }
  }
  const wasEditing = Boolean(state.editingTaskId);
  state.editingTaskId = null;
  appActions.syncFocusSchedule();
  appActions.syncWidgetSnapshot?.();
  appActions.render();
  renderTasks();
  closeDialog(elements.taskDialog);
  toast(wasEditing ? "事项已更新" : "事项已保存");
}

function toggleTaskDone(taskId) {
  const target = (state.tasks || []).find((t) => t.id === taskId);
  if (!target) return;
  const nextDone = !target.done;
  const now = Date.now();
  state.tasks = (state.tasks || []).map((t) =>
    t.id === taskId
      ? {
          ...t,
          done: nextDone,
          doneAt: nextDone ? now : null,
          pinnedToIsland: nextDone ? false : t.pinnedToIsland,
          updatedAt: now,
        }
      : t,
  );
  saveTasksToStorage(state.tasks);
  if (nextDone && target.pinnedToIsland) {
    try {
      window.GDUTSchedule?.unpinTaskIsland?.(String(taskId));
    } catch {
      // Ignore
    }
  }
  appActions.syncFocusSchedule();
  appActions.syncWidgetSnapshot?.();
  appActions.render();
  renderTasks();
  toast(nextDone ? "已标记完成" : "已恢复为待办");
}

function togglePinTaskIsland(taskId) {
  const target = (state.tasks || []).find((t) => t.id === taskId);
  if (!target || target.done) return;
  const willPin = !target.pinnedToIsland;
  const previousPinned = new Map(
    (state.tasks || []).map((t) => [t.id, Boolean(t.pinnedToIsland)]),
  );
  state.tasks = (state.tasks || []).map((t) => ({
    ...t,
    pinnedToIsland: t.id === taskId ? willPin : false,
  }));
  saveTasksToStorage(state.tasks);
  try {
    if (willPin) {
      const payload = buildPinnedTaskIslandPayload(
        state.tasks.find((t) => t.id === taskId),
      );
      if (payload && window.GDUTSchedule?.pinTaskIsland) {
        const ok = window.GDUTSchedule.pinTaskIsland(JSON.stringify(payload));
        if (ok === false) {
          state.tasks = (state.tasks || []).map((t) => ({
            ...t,
            pinnedToIsland: Boolean(previousPinned.get(t.id)),
          }));
          saveTasksToStorage(state.tasks);
          toast("无法挂上灵动岛，请检查系统通知权限");
          renderTasks();
          return;
        }
      }
      toast("已静默挂上灵动岛盯办");
    } else {
      window.GDUTSchedule?.unpinTaskIsland?.(String(taskId));
      toast("已取消灵动岛盯办");
    }
  } catch {
    toast(willPin ? "已标记盯办（手机端同步上岛）" : "已取消盯办");
  }
  renderTasks();
}

function deleteTask(taskId) {
  const target = (state.tasks || []).find((t) => t.id === taskId);
  if (!target) return;
  state.tasks = (state.tasks || []).filter((t) => t.id !== taskId);
  saveTasksToStorage(state.tasks);
  if (target.pinnedToIsland) {
    try {
      window.GDUTSchedule?.unpinTaskIsland?.(String(taskId));
    } catch {
      // Ignore
    }
  }
  appActions.syncFocusSchedule();
  appActions.syncWidgetSnapshot?.();
  appActions.render();
  renderTasks();
  toast("事项已删除");
}

export function handleTaskListClick(event) {
  const button = event.target.closest("[data-task-action]");
  if (!button) return;
  const card = button.closest("[data-task-id]");
  const taskId = card?.dataset.taskId;
  if (!taskId) return;
  const action = button.dataset.taskAction;
  if (action === "toggle") toggleTaskDone(taskId);
  else if (action === "pin") togglePinTaskIsland(taskId);
  else if (action === "edit") {
    const task = (state.tasks || []).find((t) => t.id === taskId);
    if (task) openTaskDialog(task);
  } else if (action === "delete") {
    deleteTask(taskId);
  }
}

let parseDialogBound = false;

function resetTaskParseDialog() {
  if (elements.taskParseInput) elements.taskParseInput.value = "";
  if (elements.parseDdlTitle) elements.parseDdlTitle.value = "";
  if (elements.parseDdlCourse) elements.parseDdlCourse.value = "";
  if (elements.parseDdlNote) elements.parseDdlNote.value = "";
  if (elements.taskParseError) elements.taskParseError.textContent = "";
  if (elements.taskParseHint) {
    elements.taskParseHint.textContent = "";
    elements.taskParseHint.classList.add("hidden");
  }
  const tomorrowKey = localDateKey(new Date(Date.now() + 86_400_000));
  if (elements.parseDdlDate) setPickerInputValue(elements.parseDdlDate, tomorrowKey, { dispatch: false });
  if (elements.parseDdlTime) setPickerInputValue(elements.parseDdlTime, "23:59", { dispatch: false });
}

function refreshParsedNoticePreview() {
  const raw = elements.taskParseInput?.value || "";
  if (!raw.trim()) {
    if (elements.parseDdlTitle) elements.parseDdlTitle.value = "";
    if (elements.parseDdlCourse) elements.parseDdlCourse.value = "";
    if (elements.parseDdlNote) elements.parseDdlNote.value = "";
    if (elements.taskParseHint) {
      elements.taskParseHint.textContent = "";
      elements.taskParseHint.classList.add("hidden");
    }
    const tomorrowKey = localDateKey(new Date(Date.now() + 86_400_000));
    if (elements.parseDdlDate) setPickerInputValue(elements.parseDdlDate, tomorrowKey, { dispatch: false });
    if (elements.parseDdlTime) setPickerInputValue(elements.parseDdlTime, "23:59", { dispatch: false });
    return;
  }
  const courseNames = [
    ...new Set((state.courses || []).map((c) => c?.name).filter(Boolean)),
  ];
  const parsed = parseHomeworkNotice(raw, courseNames, new Date());
  if (elements.parseDdlTitle) elements.parseDdlTitle.value = parsed.title;
  if (elements.parseDdlCourse) elements.parseDdlCourse.value = parsed.course;
  if (elements.parseDdlDate) setPickerInputValue(elements.parseDdlDate, parsed.dueDate, { dispatch: false });
  if (elements.parseDdlTime) setPickerInputValue(elements.parseDdlTime, parsed.dueTime, { dispatch: false });
  if (elements.taskParseHint) {
    elements.taskParseHint.textContent = parsed.dateHint || "";
    elements.taskParseHint.classList.toggle("hidden", !parsed.dateHint);
  }
}

export function initTaskParseFeatures() {
  if (parseDialogBound) return;
  parseDialogBound = true;
  appActions.resetTaskParseDialog = resetTaskParseDialog;

  elements.taskParseBtn?.addEventListener("click", () => {
    resetTaskParseDialog();
    openDialog(elements.taskParseDialog);
  });

  const closeParse = () => {
    closeDialog(elements.taskParseDialog);
    resetTaskParseDialog();
  };
  elements.closeTaskParse?.addEventListener("click", closeParse);
  elements.taskParseCancel?.addEventListener("click", closeParse);
  elements.taskParseDialog?.addEventListener("click", (event) => {
    if (event.target === elements.taskParseDialog) closeParse();
  });

  elements.taskParseInput?.addEventListener("input", refreshParsedNoticePreview);

  elements.taskParsePasteBtn?.addEventListener("click", async () => {
    let text = window.GDUTSchedule?.readClipboardText?.() || "";
    if (!text && navigator.clipboard?.readText) {
      try {
        text = await navigator.clipboard.readText();
      } catch {
        text = "";
      }
    }
    if (!text) {
      toast("剪贴板为空，请直接在下方输入或粘贴通知文本");
      return;
    }
    if (elements.taskParseInput) {
      elements.taskParseInput.value = text;
      refreshParsedNoticePreview();
    }
  });

  elements.taskParseConfirm?.addEventListener("click", () => {
    const title = elements.parseDdlTitle?.value.trim() || "";
    const dueDate = elements.parseDdlDate?.value || "";
    const dueTime = elements.parseDdlTime?.value || "23:59";
    if (!title || !parseDateKey(dueDate)) {
      if (elements.taskParseError) {
        elements.taskParseError.textContent = "请填写事项名称与有效截止日期。";
      }
      return;
    }
    ensureTasksLoaded();
    const record = {
      id: `task-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      title,
      course: elements.parseDdlCourse?.value.trim() || "",
      dueDate,
      dueTime,
      note: elements.parseDdlNote?.value.trim() || "",
      milestones: [...TASK_MILESTONES],
      done: false,
      doneAt: null,
      pinnedToIsland: false,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    state.tasks = normalizeTasks([record, ...(state.tasks || [])]);
    saveTasksToStorage(state.tasks);
    appActions.syncFocusSchedule();
    appActions.syncWidgetSnapshot?.();
    appActions.render();
    renderTasks();
    closeParse();
    toast("已识别并生成事项 DDL");
  });
}
