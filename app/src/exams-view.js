import { escapeHtml, localDateKey, parseDateKey } from "./schedule.js";
import {
  examCountdown,
  mergeExamLists,
  normalizeCustomExams,
  normalizeExamTime,
  parseExamDate,
  sortExams,
} from "./exams.js";
import {
  appActions,
  closeDialog,
  elements,
  openDialog,
  requestConfirmation,
  state,
  toast,
  updateSyncButton,
} from "./app-core.js";
import { setPickerInputValue, syncAllPickerTriggers } from "./picker.js";

let endedExamsExpanded = false;
let endedToggleBound = false;
let partnerExamControlsBound = false;

export function examDateMarkup(exam, countdownLabel = "") {
  const relHtml = countdownLabel
    ? `<span class="exam-relative">${escapeHtml(countdownLabel)}</span>`
    : "";
  if (!exam.date) {
    return `<time class="exam-date"><strong>待定</strong><span>日期未发布</span>${relHtml}</time>`;
  }
  const [year, month, day] = exam.date.split("-");
  let weekday = exam.weekday;
  if (!weekday) {
    const date = new Date(Number(year), Number(month) - 1, Number(day));
    weekday = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"][date.getDay()];
  }
  return `<time class="exam-date" datetime="${escapeHtml(exam.date)}"><strong>${Number(month)}/${Number(day)}</strong><span>${year}年 · ${escapeHtml(weekday)}</span>${relHtml}</time>`;
}

export function examCardMarkup(exam, index, expandedExamIds) {
  const countdown = examCountdown(exam, new Date());
  const expanded = expandedExamIds.has(exam.id);
  const place = [exam.campus, exam.location].filter(Boolean).join(" · ") || "地点待定";
  const custom = exam.source === "custom";
  const partner = exam.source === "partner";
  const partnerLabel = state.partnerSchedule?.label || "TA";
  const sharedDetails = appActions.partnerExamConflictText?.(exam);
  const detailsId = `exam-details-${index}`;
  const primaryExtras = [
    ["形式", exam.form],
    ["安排", exam.arrangementType],
    ["类别", exam.category],
  ].filter(([, value]) => value);
  const secondaryExtras = [
    ["考试周", exam.week],
    ["节次", exam.periods],
    ["试卷编号", exam.paperNo],
  ].filter(([, value]) => value);
  const extraTags = (items) =>
    items
      .map(
        ([label, value]) =>
          `<span>${escapeHtml(label)}：${escapeHtml(value)}</span>`,
      )
      .join("");

  return `<article class="exam-card${countdown.ended ? " ended is-ended" : " upcoming"}${custom ? " is-custom" : ""}${partner ? " is-partner" : ""}${expanded ? " is-expanded" : ""}" data-exam-id="${escapeHtml(exam.id)}">
    <div class="exam-card-summary">
      <div class="exam-card-heading">
        <div class="exam-card-statusline">
          <span class="exam-source-badge">${partner ? `${escapeHtml(partnerLabel)} 的考试` : custom ? "自行导入" : "教务同步"}</span>
        </div>
        <h3>${escapeHtml(exam.course)}</h3>
        <div class="exam-compact-facts">
          <span>${escapeHtml(exam.time || "时间待定")}</span>
          <span>${escapeHtml(place)}</span>
        </div>
      </div>
      ${examDateMarkup(exam, countdown.label)}
    </div>
    <button class="exam-expand-button" data-exam-action="toggle-details" data-exam-id="${escapeHtml(exam.id)}" type="button" aria-expanded="${expanded ? "true" : "false"}" aria-controls="${detailsId}">
      <span>${expanded ? "收起详情" : "查看详情"}</span>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5" /></svg>
    </button>
    <div id="${detailsId}" class="exam-expanded-detail" ${expanded ? "" : "hidden"}>
      <div class="exam-detail-list">
        ${sharedDetails ? `<div class="exam-detail-row">
          <span>${escapeHtml(partnerLabel)} 的安排</span>
          <strong>${escapeHtml(sharedDetails)}</strong>
        </div>` : ""}
        <div class="exam-detail-row">
          <span>考试时间</span>
          <strong>${escapeHtml(exam.time || "时间待定")}</strong>
        </div>
        <div class="exam-detail-row">
          <span>考试地点</span>
          <strong>${escapeHtml(place)}</strong>
        </div>
        <div class="exam-detail-row">
          <span>监考教师</span>
          <strong>${escapeHtml(exam.teachers || "暂未公布")}</strong>
        </div>
      </div>
      ${
        primaryExtras.length
          ? `<div class="exam-extra exam-extra-primary">${extraTags(primaryExtras)}</div>`
          : ""
      }
      ${
        secondaryExtras.length
          ? `<details class="exam-more">
              <summary>更多考试信息</summary>
              <div class="exam-extra">${extraTags(secondaryExtras)}</div>
            </details>`
          : ""
      }
      ${
        custom
          ? `<div class="exam-card-actions">
              <button class="quiet-button" data-exam-action="edit" data-exam-id="${escapeHtml(exam.id)}" type="button">编辑</button>
              <button class="danger-button" data-exam-action="delete" data-exam-id="${escapeHtml(exam.id)}" type="button">删除</button>
            </div>`
          : ""
      }
    </div>
  </article>`;
}

export function renderExams() {
  if (state.view !== "exams") return;
  if (!partnerExamControlsBound) {
    partnerExamControlsBound = true;
    elements.examPartnerImportBtn?.addEventListener("click", () => {
      appActions.openPartnerShareModal?.();
    });
    elements.examPartnerSeg?.addEventListener("click", (event) => {
      const btn = event.target.closest("[data-exam-partner]");
      if (!btn) return;
      state.examPartnerFilter = btn.dataset.examPartner || "all";
      renderExams();
    });
  }
  const ownExams = sortExams(state.exams, new Date());
  state.exams = ownExams;
  const partnerExams = Array.isArray(state.partnerSchedule?.exams)
    ? sortExams(state.partnerSchedule.exams, new Date())
    : [];
  const hasPartnerExams = partnerExams.length > 0;
  const partnerLabel = state.partnerSchedule?.label || "TA";
  if (elements.examsView) {
    elements.examsView.setAttribute("data-partner-color", state.partnerSchedule?.color || "rose");
  }
  if (elements.examPartnerImportBtn) {
    elements.examPartnerImportBtn.textContent = hasPartnerExams
      ? `管理 ${partnerLabel}`
      : "+ 导入好友考试";
  }
  if (!hasPartnerExams) {
    state.examPartnerFilter = "all";
    elements.examPartnerSeg?.classList.add("hidden");
  } else {
    elements.examPartnerSeg?.classList.remove("hidden");
    for (const btn of elements.examPartnerSeg?.querySelectorAll("[data-exam-partner]") || []) {
      const mode = btn.dataset.examPartner;
      const active = mode === state.examPartnerFilter;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", active ? "true" : "false");
      if (mode === "all") btn.textContent = `合并对比 (${ownExams.length + partnerExams.length})`;
      else if (mode === "me") btn.textContent = `我的考试 (${ownExams.length})`;
      else btn.textContent = `${partnerLabel} (${partnerExams.length})`;
    }
  }
  const exams = !hasPartnerExams || state.examPartnerFilter === "me"
    ? ownExams
    : state.examPartnerFilter === "partner"
      ? partnerExams
      : sortExams([...ownExams, ...partnerExams], new Date());
  const upcoming = exams.filter((exam) => !examCountdown(exam, new Date()).ended);
  const ended = exams.filter((exam) => examCountdown(exam, new Date()).ended);
  if (
    state.expandedExamIds.size &&
    [...state.expandedExamIds].some(
      (examId) => !exams.some((exam) => exam.id === examId),
    )
  ) {
    for (const examId of state.expandedExamIds) {
      if (!exams.some((exam) => exam.id === examId)) {
        state.expandedExamIds.delete(examId);
      }
    }
  }
  const connected =
    state.authenticated ||
    state.examAuthenticated ||
    state.schoolCourses.length > 0 ||
    state.officialExams.length > 0;
  const loginError = /登录|认证|会话/.test(state.examError);
  const customCount = exams.filter((exam) => exam.source === "custom").length;

  elements.examCount.textContent =
    state.examHasSynced || exams.length
      ? `${exams.length} 场考试 · ${upcoming.length} 场待参加${
          customCount ? ` · ${customCount} 场自行导入` : ""
        }`
      : "尚未同步";
  elements.examLastSync.textContent = state.examFetchedAt
    ? `最近同步：${new Date(state.examFetchedAt).toLocaleString("zh-CN")}`
    : "还没有考试数据";

  if (upcoming.length) {
    const nearest = upcoming[0];
    elements.examSummary.textContent = `下一场：${nearest.dateLabel} ${nearest.time || ""} · ${nearest.course}`;
  } else if (state.examHasSynced) {
    elements.examSummary.textContent =
      state.exams.length > 0 ? "当前学期考试均已结束" : "学校当前学期暂无考试";
  } else if (exams.length) {
    elements.examSummary.textContent =
      ownExams.length > 0 ? "当前只显示本机自行导入的考试" : "当前仅显示好友分享的考试";
  } else if (!connected) {
    elements.examSummary.textContent = "登录学校教务后同步考试列表";
  } else {
    elements.examSummary.textContent = "进入本页会自动同步考试安排";
  }

  let statusText = "";
  const viewingPartnerOnly = state.examPartnerFilter === "partner" && hasPartnerExams;
  if (viewingPartnerOnly) {
    statusText = `当前查看 ${partnerLabel} 分享的 ${partnerExams.length} 场考试（只读）。`;
  } else if (state.examError) {
    statusText = state.examError;
  } else if (state.examSyncing) {
    statusText = state.examHasSynced ? "正在刷新考试安排…" : "正在读取考试安排…";
  } else if (!connected) {
    statusText = exams.length
      ? ownExams.length > 0
        ? "当前显示本机自行导入的考试；连接学校教务后可同步官方考试。"
        : "当前显示好友分享的考试；连接学校教务后可同步你的官方考试。"
      : "连接学校教务后查看考试安排，也可以直接添加自定义考试。";
  } else if (!state.examHasSynced) {
    statusText = "尚未同步考试安排，正在等待学校数据。";
  } else if (!exams.length) {
    statusText = "暂无考试安排";
  } else {
    statusText = `共 ${exams.length} 场，${upcoming.length} 场待参加。`;
  }

  elements.examState.textContent = statusText;
  elements.examState.classList.toggle("is-error", !viewingPartnerOnly && Boolean(state.examError));
  elements.examLogin.classList.toggle("hidden", viewingPartnerOnly || (connected && !loginError));
  elements.examLogin.textContent = loginError ? "重新登录学校教务" : "连接学校教务";
  elements.examRefresh.disabled = state.examSyncing || !connected;
  const groupMarkup = (label, helper, groupExams, tone) =>
    groupExams.length
      ? `<section class="exam-group ${tone}" aria-label="${label}">
          <div class="exam-group-heading">
            <div><strong>${label}</strong><span>${helper}</span></div>
            <span>${groupExams.length}</span>
          </div>
          <div class="exam-group-list">${groupExams
            .map((exam) =>
              examCardMarkup(exam, exams.indexOf(exam), state.expandedExamIds),
            )
            .join("")}</div>
        </section>`
      : "";
  const endedMarkup = ended.length
    ? `<details class="exam-group is-ended exam-ended-details" data-count="${ended.length}"${endedExamsExpanded ? " open" : ""}>
        <summary class="exam-group-heading exam-ended-summary">
          <div><strong>已结束</strong><span>${endedExamsExpanded ? "点击收起历史记录" : `共 ${ended.length} 场 · 点击展开`}</span></div>
          <span class="exam-ended-toggle">
            <span class="exam-ended-count">${ended.length}</span>
            <span class="exam-ended-chevron" aria-hidden="true">▾</span>
          </span>
        </summary>
        <div class="exam-group-list">${ended
          .map((exam) =>
            examCardMarkup(exam, exams.indexOf(exam), state.expandedExamIds),
          )
          .join("")}</div>
      </details>`
    : "";
  if (!endedToggleBound && elements.examList) {
    endedToggleBound = true;
    elements.examList.addEventListener(
      "toggle",
      (event) => {
        const details = event.target;
        if (!details?.classList?.contains("exam-ended-details")) return;
        endedExamsExpanded = details.open;
        const hint = details.querySelector(".exam-ended-summary > div > span");
        if (hint) {
          hint.textContent = endedExamsExpanded
            ? "点击收起历史记录"
            : `共 ${details.dataset.count || ""} 场 · 点击展开`;
        }
      },
      true,
    );
  }
  elements.examList.innerHTML = [
    groupMarkup("待参加", "按考试时间先后排列", upcoming, "is-upcoming"),
    endedMarkup,
  ].join("");
  updateSyncButton();
  appActions.updateScheduleSubTabBadges?.();
}

export function openExamDialog(exam = null) {
  state.editingExamId = exam?.source === "custom" ? exam.id : null;
  elements.examForm.reset();
  elements.examFormError.textContent = "";
  elements.examDialogTitle.textContent = state.editingExamId
    ? "编辑自定义考试"
    : "添加考试";
  elements.examCourse.value = exam?.course || "";
  setPickerInputValue(elements.examDate, exam?.date || localDateKey(new Date()), {
    dispatch: false,
  });
  const [start = "", end = ""] = String(exam?.time || "").split("-");
  setPickerInputValue(elements.examStartTime, start || "09:00", {
    dispatch: false,
  });
  setPickerInputValue(elements.examEndTime, end || "", { dispatch: false });
  elements.examLocation.value = exam?.location || "";
  openDialog(elements.examDialog);
  window.setTimeout(() => {
    if (!elements.examDialog.classList.contains("hidden")) {
      elements.examForm.focus({ preventScroll: true });
    }
  }, 410);
}

export function handleExamSubmit(event) {
  event.preventDefault();
  elements.examFormError.textContent = "";
  const course = elements.examCourse.value.trim();
  const date = parseDateKey(elements.examDate.value);
  const start = elements.examStartTime.value;
  const end = elements.examEndTime.value;
  const location = elements.examLocation.value.trim();
  if (!course || !date || !start || !location) {
    elements.examFormError.textContent = "请完整填写考试科目、日期、开始时间和地点。";
    return;
  }
  if (end && end <= start) {
    elements.examFormError.textContent = "结束时间必须晚于开始时间。";
    return;
  }

  const id =
    state.editingExamId ||
    `custom-exam-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const record = {
    id,
    course,
    date: localDateKey(date),
    time: end ? `${start}-${end}` : start,
    location,
    source: "custom",
    createdAt:
      state.customExams.find((exam) => exam.id === id)?.createdAt || Date.now(),
  };
  const nextCustom = state.customExams.filter((exam) => exam.id !== id);
  nextCustom.push(record);
  state.customExams = normalizeCustomExams(nextCustom, new Date());
  state.exams = mergeExamLists(
    state.officialExams,
    state.customExams,
    new Date(),
  );
  appActions.saveExamState();
  appActions.syncFocusSchedule();
  appActions.renderAccount?.();
  appActions.render();
  renderExams();
  closeDialog(elements.examDialog);
  toast(state.editingExamId ? "自定义考试已更新" : "自定义考试已保存到本机");
  state.editingExamId = null;
}

export async function deleteCustomExam(examId) {
  const exam = state.customExams.find((item) => item.id === examId);
  if (!exam) return;
  const confirmed = await requestConfirmation({
    kicker: "自定义考试",
    title: "删除这场自定义考试？",
    message: "这只会删除本机保存的自定义考试，不影响学校教务数据。",
    detailTitle: exam.course,
    detailMeta: [exam.date, exam.time, exam.location].filter(Boolean).join(" · "),
    confirmLabel: "删除考试",
  });
  if (!confirmed) return;
  state.customExams = state.customExams.filter((item) => item.id !== examId);
  state.expandedExamIds.delete(examId);
  state.exams = mergeExamLists(
    state.officialExams,
    state.customExams,
    new Date(),
  );
  appActions.saveExamState();
  appActions.syncFocusSchedule();
  appActions.renderAccount?.();
  appActions.render();
  renderExams();
  toast("自定义考试已删除");
}

export function updateExamCardDetails(card, expanded) {
  if (!card) return;
  const button = card.querySelector(".exam-expand-button");
  const detail = card.querySelector(".exam-expanded-detail");
  card.classList.toggle("is-expanded", expanded);
  button?.setAttribute("aria-expanded", expanded ? "true" : "false");
  const label = button?.querySelector("span");
  if (label) label.textContent = expanded ? "收起详情" : "查看详情";
  if (detail) detail.hidden = !expanded;
}

export function handleExamListAction(event) {
  const button = event.target.closest("[data-exam-action]");
  if (!button) return;
  if (button.dataset.examAction === "toggle-details") {
    const pointerActivation = event.detail > 0;
    const examId = button.dataset.examId;
    const expanded = !state.expandedExamIds.has(examId);
    if (expanded) state.expandedExamIds.add(examId);
    else state.expandedExamIds.delete(examId);
    updateExamCardDetails(button.closest(".exam-card"), expanded);
    if (pointerActivation) button.blur();
    return;
  }
  const exam = state.customExams.find(
    (item) => item.id === button.dataset.examId,
  );
  if (!exam) return;
  if (button.dataset.examAction === "edit") openExamDialog(exam);
  if (button.dataset.examAction === "delete") deleteCustomExam(exam.id);
}

export function openExamDetailsFromSchedule(examId) {
  const target = state.exams.find((exam) => exam.id === examId);
  if (!target) return;
  if (examCountdown(target, new Date()).ended) {
    endedExamsExpanded = true;
  }
  if (state.examPartnerFilter === "partner") {
    state.examPartnerFilter = "all";
  }
  state.expandedExamIds.add(examId);
  appActions.switchScheduleSubTab?.("exams");
  appActions.setView("exams");
  window.requestAnimationFrame(() => {
    const card = [...elements.examList.querySelectorAll(".exam-card")].find(
      (item) => item.dataset.examId === examId,
    );
    if (!card) return;
    card.scrollIntoView({ block: "center", behavior: "smooth" });
    card.classList.add("is-highlighted");
    setTimeout(() => card.classList.remove("is-highlighted"), 900);
  });
}

