import {
  PERIOD_TIMES,
  describeCourseConflict,
  escapeHtml,
  expandCustomCourseRule,
  findCustomCourseConflicts,
  localDateKey,
  materializeSchoolCourses,
  parseDateKey,
} from "./schedule.js";
import {
  appActions,
  closeDialog,
  elements,
  mondayForDate,
  mondayForWeek,
  openDialog,
  requestConfirmation,
  state,
  toast,
} from "./app-core.js";
import {
  setPickerInputValue,
  setSegmentedValue,
  syncAllPickerTriggers,
  syncPickerTrigger,
} from "./picker.js";

export function populatePeriodSelects() {
  if (!elements.customCourseStartPeriod.value) {
    elements.customCourseStartPeriod.value = "1";
  }
  if (!elements.customCourseEndPeriod.value) {
    elements.customCourseEndPeriod.value = "2";
  }
  syncAllPickerTriggers();
}

let periodSelectsReady = false;

export function ensurePeriodSelects() {
  if (periodSelectsReady) return;
  populatePeriodSelects();
  periodSelectsReady = true;
}

export function coursePeriodLabel(course) {
  const start = PERIOD_TIMES.find(
    (item) => item.period === Number(course.startPeriod),
  );
  const end = PERIOD_TIMES.find(
    (item) => item.period === Number(course.endPeriod),
  );
  const periods =
    Number(course.startPeriod) === Number(course.endPeriod)
      ? `第${course.startPeriod}节`
      : `第${course.startPeriod}-${course.endPeriod}节`;
  return start && end
    ? `${periods} · ${start.start}-${end.end}`
    : periods;
}

export function updateCustomCoursePeriodHint() {
  const start = Number(elements.customCourseStartPeriod.value);
  const end = Number(elements.customCourseEndPeriod.value);
  if (end < start) {
    setPickerInputValue(elements.customCourseEndPeriod, String(start), {
      dispatch: false,
    });
  }
  const effectiveEnd = Math.max(
    start,
    Number(elements.customCourseEndPeriod.value),
  );
  elements.customCourseTimeHint.textContent = coursePeriodLabel({
    startPeriod: start,
    endPeriod: effectiveEnd,
  });
}

export function defaultCustomCourseEndDate() {
  appActions.ensureCourseAnchor();
  const maxWeek = Math.max(
    18,
    ...state.schoolCourses.map((course) => Number(course.week) || 0),
  );
  const monday = mondayForWeek(maxWeek) || mondayForDate(new Date());
  return localDateKey(
    new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6),
  );
}

export function resetCustomCourseForm() {
  ensurePeriodSelects();
  state.editingCustomRuleId = null;
  elements.customCourseForm.reset();
  elements.customCourseTitle.textContent = "添加自定义课程";
  setPickerInputValue(
    elements.customCourseDate,
    localDateKey(new Date()),
    { dispatch: false },
  );
  setSegmentedValue(elements.customCourseRepeat, "once");
  setPickerInputValue(
    elements.customCourseEndDate,
    defaultCustomCourseEndDate(),
    { dispatch: false },
  );
  elements.customCourseEndRow.classList.add("hidden");
  elements.customCourseEndDate.required = false;
  setPickerInputValue(elements.customCourseStartPeriod, "1", {
    dispatch: false,
  });
  setPickerInputValue(elements.customCourseEndPeriod, "2", {
    dispatch: false,
  });
  elements.customCourseError.textContent = "";
  updateCustomCoursePeriodHint();
}

export function openCustomCourseDialog() {
  resetCustomCourseForm();
  openDialog(elements.customCourseDialog);
  // Defer focus until after the sheet slide settles to avoid frame-1 layout hitches
  // and keep the soft keyboard closed when opening nested picker sheets.
  window.setTimeout(() => {
    if (!elements.customCourseDialog.classList.contains("hidden")) {
      elements.customCourseForm.focus({ preventScroll: true });
    }
  }, 410);
}

export function customRuleFutureOccurrences(rule) {
  appActions.ensureCourseAnchor();
  const todayKey = localDateKey(new Date());
  return expandCustomCourseRule(rule, state.anchor).filter(
    (occurrence) => occurrence.dateKey >= todayKey,
  );
}

export function customRuleMarkup(rule) {
  const occurrences = customRuleFutureOccurrences(rule);
  const dates = occurrences.map((occurrence) => occurrence.dateKey);
  const preview = dates.slice(0, 4).join("、");
  const more = dates.length > 4 ? ` 等 ${dates.length} 次` : "";
  const repeatLabel = rule.repeat ? "每周重复" : "单次";
  return `<article class="custom-course-card" data-rule-id="${escapeHtml(rule.id)}">
    <div class="custom-course-card-top">
      <div>
        <h3>${escapeHtml(rule.name)}</h3>
        <div class="custom-course-facts">
          <span>${repeatLabel}</span>
          <span>${escapeHtml(coursePeriodLabel(rule))}</span>
          <span>${escapeHtml(rule.room || "地点待定")}</span>
          <span>${escapeHtml(
            rule.repeat
              ? `${rule.startDate} 至 ${rule.endDate}`
              : rule.startDate,
          )}</span>
        </div>
      </div>
      <span class="custom-course-kind">${occurrences.length} 次待上</span>
    </div>
    <p class="field-hint">${
      preview
        ? `未来安排：${escapeHtml(preview + more)}`
        : "暂时没有未来安排，可删除此规则。"
    }</p>
    <div class="custom-course-actions">
      ${
        rule.repeat && dates.length
          ? `<button class="quiet-button" data-rule-action="delete-weeks" data-rule-id="${escapeHtml(rule.id)}" type="button">选择周次删除</button>`
          : ""
      }
      <button class="danger-button" data-rule-action="delete-all" data-rule-id="${escapeHtml(rule.id)}" type="button">删除全部</button>
    </div>
  </article>`;
}

export function hiddenSchoolMarkup(entry) {
  return `<div class="hidden-school-item">
    <div>
      <strong>${escapeHtml(entry.name)}</strong>
      <span>${escapeHtml(
        [entry.dateKey, entry.timeLabel, entry.room].filter(Boolean).join(" · "),
      )}</span>
    </div>
    <button class="quiet-button" data-restore-hidden="${escapeHtml(entry.key)}" type="button">恢复</button>
  </div>`;
}

export function renderCustomSchedule() {
  const rules = [...state.customCourseRules].sort(
    (left, right) =>
      left.startDate.localeCompare(right.startDate) ||
      left.name.localeCompare(right.name, "zh-CN"),
  );
  elements.customCourseCount.textContent = `${rules.length} 条自定义规则`;
  elements.customHiddenCount.textContent = `${state.hiddenSchoolCourses.length} 条学校课程已隐藏`;
  elements.customCourseList.innerHTML = rules.length
    ? rules.map(customRuleMarkup).join("")
    : `<div class="empty-local-state">还没有自定义课程。点击“添加课程”可安排单次调课，或设置每周固定重复。</div>`;
  elements.hiddenSchoolList.innerHTML = state.hiddenSchoolCourses.length
    ? state.hiddenSchoolCourses.map(hiddenSchoolMarkup).join("")
    : `<div class="empty-local-state">没有被隐藏的学校课程。</div>`;
  elements.restoreAllSchool.disabled = state.hiddenSchoolCourses.length === 0;
}

export function handleCustomCourseSubmit(event) {
  event.preventDefault();
  elements.customCourseError.textContent = "";
  const todayKey = localDateKey(new Date());
  const name = elements.customCourseName.value.trim();
  const room = elements.customCourseRoom.value.trim();
  const startPeriod = Number(elements.customCourseStartPeriod.value);
  const endPeriod = Number(elements.customCourseEndPeriod.value);
  const startDate = parseDateKey(elements.customCourseDate.value);
  const repeat = elements.customCourseRepeat.value === "weekly";
  const endDate = repeat
    ? parseDateKey(elements.customCourseEndDate.value)
    : startDate;
  if (!name || !room || !startPeriod || !endPeriod) {
    elements.customCourseError.textContent =
      "请完整填写课程名称、节次和课室。";
    return;
  }
  if (!startDate || localDateKey(startDate) < todayKey) {
    elements.customCourseError.textContent = "上课日期必须是今天或之后的日期。";
    return;
  }
  if (repeat && (!endDate || endDate < startDate)) {
    elements.customCourseError.textContent =
      "每周重复必须填写不早于起始日期的结束日期。";
    return;
  }

  const rule = appActions.normalizeCustomRule({
    id:
      state.editingCustomRuleId ||
      `custom-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name,
    room,
    startDate: localDateKey(startDate),
    endDate: localDateKey(endDate),
    repeat,
    startPeriod,
    endPeriod,
    excludedDates: [],
  });
  if (!rule) {
    elements.customCourseError.textContent = "请完整填写课程名称、日期、节次和课室。";
    return;
  }

  const anchor = state.anchor || appActions.fallbackCourseAnchor?.() || null;
  const expanded = expandCustomCourseRule(rule, anchor);
  if (!expanded.length) {
    elements.customCourseError.textContent =
      "上课日期早于当前学期第 1 周，无法归入本学期课表。";
    return;
  }

  const conflicts = findCustomCourseConflicts(
    rule,
    state.schoolCourses,
    state.customCourseRules,
    anchor,
    state.hiddenSchoolCourses,
  );
  if (conflicts.length) {
    const details = conflicts
      .slice(0, 3)
      .map(describeCourseConflict)
      .join("；");
    elements.customCourseError.textContent = `导入失败：${details}${
      conflicts.length > 3 ? `；另有 ${conflicts.length - 3} 处冲突` : ""
    }。`;
    return;
  }

  const existingIndex = state.customCourseRules.findIndex(
    (item) => item.id === rule.id,
  );
  if (existingIndex >= 0) {
    state.customCourseRules.splice(existingIndex, 1, rule);
  } else {
    state.customCourseRules.push(rule);
  }
  appActions.saveState();
  appActions.render();
  renderCustomSchedule();
  closeDialog(elements.customCourseDialog);
  toast(repeat ? "每周课程已保存到本机" : "单次课程已保存到本机");
}

export function openDeleteWeeksDialog(ruleId) {
  const rule = state.customCourseRules.find((item) => item.id === ruleId);
  if (!rule) return;
  const occurrences = customRuleFutureOccurrences(rule);
  if (!occurrences.length) {
    toast("这条规则没有可删除的未来周次");
    return;
  }
  state.deleteWeeksRuleId = ruleId;
  elements.deleteWeeksTitle.textContent = `删除“${rule.name}”的指定周次`;
  elements.deleteWeeksError.textContent = "";
  elements.deleteWeeksList.innerHTML = occurrences
    .map(
      (occurrence) =>
        `<label class="week-option">
          <input type="checkbox" value="${occurrence.dateKey}" />
          <span>${occurrence.dateKey} · ${escapeHtml(
            coursePeriodLabel(occurrence),
          )} · ${escapeHtml(occurrence.room || "地点待定")}</span>
        </label>`,
    )
    .join("");
  openDialog(elements.deleteWeeksDialog);
}

export function confirmDeleteCustomWeeks() {
  const rule = state.customCourseRules.find(
    (item) => item.id === state.deleteWeeksRuleId,
  );
  if (!rule) {
    closeDialog(elements.deleteWeeksDialog);
    return;
  }
  const selected = [
    ...elements.deleteWeeksList.querySelectorAll(
      'input[type="checkbox"]:checked',
    ),
  ].map((input) => input.value);
  if (!selected.length) {
    elements.deleteWeeksError.textContent = "请至少选择一个周次。";
    return;
  }
  rule.excludedDates = [
    ...new Set([...(rule.excludedDates || []), ...selected]),
  ].sort();
  appActions.saveState();
  appActions.render();
  renderCustomSchedule();
  closeDialog(elements.deleteWeeksDialog);
  toast(`已删除 ${selected.length} 个周次`);
}

export async function deleteCustomRule(ruleId) {
  const rule = state.customCourseRules.find((item) => item.id === ruleId);
  if (!rule) return;
  const confirmed = await requestConfirmation({
    kicker: "自定义课程",
    title: "删除整条自定义课程？",
    message: "这条规则生成的全部单次和重复安排都会从本机删除。",
    detailTitle: rule.name,
    detailMeta: "其他课程与学校课表不受影响",
    confirmLabel: "删除全部安排",
  });
  if (!confirmed) return;
  state.customCourseRules = state.customCourseRules.filter(
    (item) => item.id !== ruleId,
  );
  appActions.saveState();
  appActions.render();
  renderCustomSchedule();
  toast("自定义课程已删除");
}

function findRestoreHiddenConflicts(keysToRestore) {
  const remainingHidden = state.hiddenSchoolCourses.filter(
    (entry) => !keysToRestore.has(entry.key),
  );
  const conflicts = [];
  for (const rule of state.customCourseRules || []) {
    const found = findCustomCourseConflicts(
      rule,
      state.schoolCourses,
      [],
      state.anchor,
      remainingHidden,
    );
    for (const conflict of found) {
      if (conflict.source === "school") {
        conflicts.push({
          ...conflict,
          customName: rule.name,
        });
      }
    }
  }
  return conflicts;
}

export function restoreHiddenCourse(key) {
  const conflicts = findRestoreHiddenConflicts(new Set([key]));
  if (conflicts.length) {
    const first = conflicts[0];
    toast(
      `无法恢复：${first.dateKey} 与自定义课程《${first.customName}》时间冲突`,
    );
    return;
  }
  state.hiddenSchoolCourses = state.hiddenSchoolCourses.filter(
    (entry) => entry.key !== key,
  );
  appActions.saveState();
  appActions.render();
  renderCustomSchedule();
  toast("学校课程已恢复");
}

export async function restoreAllHiddenCourses() {
  if (!state.hiddenSchoolCourses.length) return;
  const allKeys = new Set(state.hiddenSchoolCourses.map((entry) => entry.key));
  const conflicts = findRestoreHiddenConflicts(allKeys);
  if (conflicts.length) {
    const first = conflicts[0];
    toast(
      `有 ${conflicts.length} 处与自定义课程冲突（如 ${first.dateKey}《${first.customName}》），请先处理冲突或单条恢复`,
    );
    return;
  }
  const confirmed = await requestConfirmation({
    kicker: "学校课程",
    title: "恢复全部隐藏课程？",
    message: "这些课程会重新出现在课表中，并继续参与课程冲突检查。",
    detailTitle: `${state.hiddenSchoolCourses.length} 条学校课程`,
    detailMeta: "隐藏记录将从这台设备移除",
    confirmLabel: "恢复全部",
  });
  if (!confirmed) return;
  state.hiddenSchoolCourses = [];
  appActions.saveState();
  appActions.render();
  renderCustomSchedule();
  toast("已恢复全部学校课程");
}

export async function deleteActiveCourseOccurrence() {
  const course = state.activeCourseOccurrence;
  if (!course) return;
  const dateKey = course.dateKey;
  if (!dateKey) return;
  const custom = course.source === "custom";
  const confirmed = await requestConfirmation({
    kicker: custom ? "自定义课程" : "本地隐藏",
    title: custom ? "删除这次自定义课程？" : "隐藏这次学校课程？",
    message: custom
      ? "只会取消这一次安排，其他日期和其他自定义课程不受影响。"
      : "只会从这台设备隐藏这一次课程，不会修改教务系统，其他周次不受影响。",
    detailTitle: course.name,
    detailMeta: [dateKey, coursePeriodLabel(course), course.room]
      .filter(Boolean)
      .join(" · "),
    confirmLabel: custom ? "删除本次课程" : "隐藏本次课程",
  });
  if (!confirmed) return;
  if (custom) {
    const rule = state.customCourseRules.find(
      (item) => item.id === course.customRuleId,
    );
    if (!rule) {
      toast("找不到对应的自定义课程规则");
      return;
    }
    if (!rule.repeat) {
      state.customCourseRules = state.customCourseRules.filter(
        (item) => item.id !== rule.id,
      );
    } else {
      rule.excludedDates = [
        ...new Set([...(rule.excludedDates || []), dateKey]),
      ].sort();
    }
  } else {
    const key =
      course.schoolOccurrenceKey ||
      materializeSchoolCourses([course], state.anchor)[0]?.schoolOccurrenceKey;
    if (!key) {
      toast("无法生成这条学校课程的隐藏标识");
      return;
    }
    state.hiddenSchoolCourses = [
      ...state.hiddenSchoolCourses.filter((entry) => entry.key !== key),
      {
        key,
        name: course.name,
        dateKey,
        timeLabel: coursePeriodLabel(course),
        room: course.room || "",
        hiddenAt: Date.now(),
      },
    ];
  }
  appActions.saveState();
  closeDialog(elements.courseDialog);
  appActions.render();
  renderCustomSchedule();
  toast(custom ? "本次自定义课程已删除" : "本次学校课程已隐藏");
}

export function reconcileHiddenSchoolCourses() {
  appActions.ensureCourseAnchor();
  const current = new Map(
    materializeSchoolCourses(state.schoolCourses, state.anchor).map((course) => [
      course.schoolOccurrenceKey,
      course,
    ]),
  );
  const present = [];
  const next = [];
  let removed = 0;
  for (const entry of state.hiddenSchoolCourses) {
    const course = current.get(entry.key);
    if (!course) {
      removed += 1;
      continue;
    }
    const updated = {
      ...entry,
      name: course.name,
      dateKey: course.dateKey,
      timeLabel: coursePeriodLabel(course),
      room: course.room || "",
    };
    next.push(updated);
    present.push(updated);
  }
  state.hiddenSchoolCourses = next;
  appActions.refreshCourseOccurrences?.();
  return { present, removed };
}

export function openRestoreSchoolDialog(entries) {
  state.pendingRestoreHidden = entries;
  elements.restoreSchoolList.innerHTML = entries
    .map(
      (entry) =>
        `<div class="hidden-school-item">
          <div>
            <strong>${escapeHtml(entry.name)}</strong>
            <span>${escapeHtml(
              [entry.dateKey, entry.timeLabel, entry.room]
                .filter(Boolean)
                .join(" · "),
            )}</span>
          </div>
        </div>`,
    )
    .join("");
  openDialog(elements.restoreSchoolDialog);
}

export function confirmRestorePendingSchoolCourses() {
  const restorableKeys = new Set();
  let skippedConflicts = 0;
  for (const entry of state.pendingRestoreHidden || []) {
    const singleKey = new Set([entry.key]);
    if (findRestoreHiddenConflicts(singleKey).length) {
      skippedConflicts += 1;
      continue;
    }
    restorableKeys.add(entry.key);
  }
  state.hiddenSchoolCourses = state.hiddenSchoolCourses.filter(
    (entry) => !restorableKeys.has(entry.key),
  );
  state.pendingRestoreHidden = [];
  appActions.saveState();
  appActions.render();
  renderCustomSchedule();
  closeDialog(elements.restoreSchoolDialog);
  if (skippedConflicts > 0 && restorableKeys.size > 0) {
    toast(`已恢复 ${restorableKeys.size} 条，跳过 ${skippedConflicts} 条冲突课程`);
  } else if (skippedConflicts > 0) {
    toast(`未恢复：${skippedConflicts} 条课程与现有自定义课程冲突`);
  } else {
    toast("已恢复学校课程");
  }
}

