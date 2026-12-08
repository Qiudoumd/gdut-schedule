import { escapeHtml } from "./schedule.js";
import {
  formatGradeCredit,
  formatGradeGpa,
  gradesTowardGpa,
  summarizeGradeData,
} from "./grades.js";
import { elements, state, updateSyncButton } from "./app-core.js";

export function gradeCourseMarkup(grade) {
  const counted = gradesTowardGpa(grade);
  const metadata = [
    grade.creditText ? `${grade.creditText} 学分` : "",
    grade.hours ? `${grade.hours} 学时` : "",
    grade.studyMode,
    grade.courseCategory,
    grade.courseType,
  ].filter((value, index, values) => value && values.indexOf(value) === index);
  const notes = [
    grade.assessmentType,
    grade.gradeMethod,
    grade.scoreNote,
    grade.note,
  ].filter((value, index, values) => value && values.indexOf(value) === index);

  return `<article class="grade-course">
    <div class="grade-course-main">
      <h4>${escapeHtml(grade.course)}</h4>
      ${
        metadata.length
          ? `<div class="grade-course-meta">${metadata
              .map((value) => `<span>${escapeHtml(value)}</span>`)
              .join("")}</div>`
          : ""
      }
      ${
        notes.length
          ? `<p class="grade-course-note">${escapeHtml(notes.join(" · "))}</p>`
          : ""
      }
    </div>
    <div class="grade-course-result">
      <strong class="grade-score-value">${escapeHtml(grade.score || "—")}</strong>
      <span class="grade-gpa-value${counted ? "" : " excluded"}">
        ${counted ? `绩点 ${escapeHtml(grade.gpaText || formatGradeGpa(grade.gpa))}` : "未计入 GPA"}
      </span>
    </div>
  </article>`;
}

export function semesterMarkup(semester, index) {
  const gpaText = Number.isFinite(semester.gpa)
    ? formatGradeGpa(semester.gpa)
    : "未形成";
  const meta = [
    `${semester.courseCount} 门课程`,
    `${formatGradeCredit(semester.totalCredits)} 总学分`,
    `${semester.includedCount} 门计入 · ${formatGradeCredit(semester.credits)} 学分参与加权`,
    semester.excludedCount > 0 ? `${semester.excludedCount} 门未计入` : "",
  ].filter(Boolean);

  return `<details class="grade-semester" data-term-index="${index}">
    <summary class="grade-term-header">
      <div>
        <p>${escapeHtml(semester.label)}</p>
        <h3>${escapeHtml(semester.name)}</h3>
      </div>
      <div class="grade-term-summary-end">
        <div class="grade-term-gpa">
          <span>学期 GPA</span>
          <strong>${gpaText}</strong>
        </div>
        <span class="grade-term-toggle" aria-hidden="true">
          <svg viewBox="0 0 24 24">
            <path d="m7 10 5 5 5-5" />
          </svg>
        </span>
      </div>
    </summary>
    <div class="grade-term-body">
      <div class="grade-term-meta">
        ${meta.map((value) => `<span>${escapeHtml(value)}</span>`).join("")}
      </div>
      <div class="grade-course-list">
        ${semester.grades.map(gradeCourseMarkup).join("")}
      </div>
    </div>
  </details>`;
}

export function renderGrades() {
  if (state.view !== "grades") return;
  const summary = summarizeGradeData(state.grades);
  const connected =
    state.authenticated ||
    state.gradeAuthenticated ||
    state.officialExams.length > 0 ||
    state.schoolCourses.length > 0;
  const loginError = /登录|认证|会话/.test(state.gradeError);
  const hasGpa = Number.isFinite(summary.cumulative.gpa);

  elements.gradeCumulativeGpa.textContent = hasGpa
    ? formatGradeGpa(summary.cumulative.gpa)
    : "—";
  if (hasGpa) {
    elements.gradeCumulativeDetail.textContent =
      `${summary.cumulative.includedCount} 门课程 · ` +
      `${formatGradeCredit(summary.cumulative.credits)} 学分参与加权`;
  } else if (state.gradeHasSynced) {
    elements.gradeCumulativeDetail.textContent =
      state.grades.length > 0
        ? "已有成绩记录，但接口没有返回可计算的数值绩点"
        : "学校当前没有返回成绩记录";
  } else {
    elements.gradeCumulativeDetail.textContent =
      "同步后按学校返回的课程绩点与学分计算";
  }

  elements.gradeCount.textContent = state.gradeHasSynced
    ? `${summary.semesterCount} 个学期 · ${summary.courseCount} 门课程`
    : "尚未同步";
  elements.gradeLastSync.textContent = state.gradeFetchedAt
    ? `最近同步：${new Date(state.gradeFetchedAt).toLocaleString("zh-CN")}`
    : "还没有成绩数据";

  let statusText = "";
  if (state.gradeError) {
    statusText = state.gradeError;
  } else if (state.gradeSyncing) {
    statusText = state.gradeHasSynced ? "正在刷新全学期成绩…" : "正在读取全学期成绩…";
  } else if (!connected) {
    statusText = "连接学校教务后查看各学期课程成绩与平均绩点。";
  } else if (!state.gradeHasSynced) {
    statusText = "尚未同步成绩，正在等待学校数据。";
  } else if (!state.grades.length) {
    statusText = "学校没有返回任何成绩记录。";
  } else if (!hasGpa) {
    statusText = "成绩记录已同步，但暂无同时含数值绩点和学分的课程。";
  } else {
    statusText =
      `共 ${summary.semesterCount} 个学期、${summary.courseCount} 门课程；` +
      `累计绩点按 ${formatGradeCredit(summary.cumulative.credits)} 学分加权。`;
  }

  elements.gradeState.textContent = statusText;
  elements.gradeState.classList.toggle("is-error", Boolean(state.gradeError));
  elements.gradeLogin.classList.toggle("hidden", connected && !loginError);
  elements.gradeLogin.textContent = loginError ? "重新登录学校教务" : "连接学校教务";
  elements.gradeRefresh.disabled = state.gradeSyncing || !connected;
  elements.gradeSemesterList.innerHTML = summary.semesters
    .map(semesterMarkup)
    .join("");
  for (const item of elements.gradeSemesterList.querySelectorAll("[data-term-index]")) {
    item.style.setProperty("--term-index", item.dataset.termIndex);
  }
  updateSyncButton();
}

