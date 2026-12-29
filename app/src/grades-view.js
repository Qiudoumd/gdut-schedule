import { escapeHtml } from "./schedule.js";
import {
  buildSemesterGpaTrend,
  calculateFinalExamNeed,
  calculateTargetGpaNeed,
  filterGradesByNature,
  filterGradesByTrack,
  formatGradeCredit,
  formatGradeGpa,
  gradeProgramTrack,
  gradesTowardGpa,
  hasMinorGrades,
  searchGrades,
  simulateGpaWithCourses,
  summarizeCreditsByCategory,
  summarizeGradeData,
} from "./grades.js";
import { appActions, closeDialog, elements, openDialog, state, toast, updateSyncButton } from "./app-core.js";

let selectedTermKey = "";
let selectedChipIndex = 0;
let pendingSlideDirection = 0;
let selectedSortMode = "default";
let selectedTrackFilter = "all";
let selectedNatureFilter = "all";
let searchQuery = "";
let scoresOpen = true;
let analyticsOpen = false;
let trendMode = "all";
let catDimension = "courseType";
let selectedCategoryFilter = "";
let auditOnlyIncomplete = true;
let activeCalcTab = "final";
let simCourses = [
  { name: "待出分课程 1", credits: 3, score: 90 },
  { name: "待出分课程 2", credits: 2, score: 88 },
];
let latestSemesters = [];
let latestTrendPoints = [];
let listenersBound = false;

function natureFilterLabel(mode = selectedNatureFilter) {
  if (mode === "required") return "必修";
  if (mode === "elective") return "选修";
  return "";
}

function trackFilterLabel(mode = selectedTrackFilter) {
  if (mode === "major") return "主修";
  if (mode === "minor") return "辅修";
  return "";
}

function activeTrackGrades() {
  return filterGradesByTrack(state.grades, selectedTrackFilter);
}

function shortTermChipLabel(semester) {
  const code = String(semester?.code || "");
  if (/^\d{6}$/.test(code)) {
    const year = Number(code.slice(0, 4));
    const term = code.slice(4);
    if (term === "01") return `${year}秋`;
    if (term === "02") return `${year + 1}春`;
    if (term === "03") return `${year + 1}夏`;
  }
  return semester?.label || semester?.name || "学期";
}

function isHighScore(grade) {
  const raw = String(grade?.score || "").trim();
  if (/优秀|优|A\+?/i.test(raw)) return true;
  const num = Number(raw);
  return Number.isFinite(num) && num >= 90;
}

function sortableScoreValue(grade) {
  const raw = String(grade?.score || "").trim();
  const num = Number(raw);
  if (raw && Number.isFinite(num)) return num;
  if (Number.isFinite(grade?.gpa)) {
    return grade.gpa * 10 + 50;
  }
  if (/优秀|优/.test(raw)) return 95;
  if (/良好|良/.test(raw)) return 85;
  if (/中等|中/.test(raw)) return 75;
  if (/及格|合格|通过/.test(raw)) return 65;
  if (/不及格|不合格|未通过|缺考/.test(raw)) return 0;
  return -1;
}

function sortSemesterGrades(grades, mode) {
  const list = Array.isArray(grades) ? [...grades] : [];
  if (mode !== "desc" && mode !== "asc") return list;
  const dir = mode === "desc" ? -1 : 1;
  return list.sort((left, right) => {
    const scoreDiff = sortableScoreValue(left) - sortableScoreValue(right);
    if (scoreDiff !== 0) return scoreDiff * dir;
    const leftGpa = Number.isFinite(left?.gpa) ? left.gpa : -1;
    const rightGpa = Number.isFinite(right?.gpa) ? right.gpa : -1;
    if (leftGpa !== rightGpa) return (leftGpa - rightGpa) * dir;
    return String(left?.course || "").localeCompare(String(right?.course || ""), "zh-CN");
  });
}

function formatPublishDate(raw) {
  const text = String(raw || "").trim();
  if (!text) return "";
  const match = text.match(/^\d{4}-\d{2}-\d{2}/);
  return match ? match[0] : text;
}

function computeSplitBarPercents(splits) {
  if (!splits.every(item => Number.isFinite(item.ratio) && item.ratio > 0)) return [];
  const total = splits.reduce((sum,item)=>sum+item.ratio,0);
  if (total<=1.000001 && splits.some(item=>item.percentUnit)) return [];
  const factor = Math.abs(total - 1) < 0.00001 ? 100 : 1;
  return Math.abs(total * factor - 100) < 0.01 ? splits.map(item=>item.ratio * factor) : [];
}

export function gradeCourseMarkup(grade, { highlightQuery = "", showTermBadge = false } = {}) {
  const counted = gradesTowardGpa(grade);
  const metadata = [
    grade.creditText ? `${grade.creditText} 学分` : "",
    grade.hours ? `${grade.hours} 学时` : "",
    grade.studyMode,
    grade.courseCategory,
    grade.courseType,
  ].filter((value, index, values) => value && values.indexOf(value) === index);
  const sourceNote =
    grade.scoreSource === "estimated"
      ? "总评按分项占比推算"
      : grade.scoreSource === "apply"
        ? "来自查卷明细"
        : "";
  const statusNote = grade.scoreSource==="estimated" ? "估算 · 不计 GPA"
    : grade.scoreFromCache ? "历史 · 不计 GPA"
    : grade.gradeStatus==="evaluation" ? "评教限制"
    : grade.gradeStatus==="revoked" ? "成绩已撤销"
    : grade.gradeStatus==="pending" ? "成绩暂未公布"
    : !grade.score && grade.splits?.length && !grade.gradeIssue ? "总评暂缺"
    : "";
  const notes = [
    statusNote==="总评暂缺" ? "教务未返回总评，分项或占比不足以可靠估算" : "",
    ({"identity-conflict":"课程信息不一致","score-conflict":"两处总成绩不一致","invalid":"成绩数据异常","missing-detail":"缺少查卷记录"})[grade.gradeIssue] || "",
    grade.scoreFromCache ? "历史成绩" : grade.unverifiedAttempt ? "修读记录未确认" : "",
    grade.splitsFromCache ? "历史分项" : "",
    sourceNote,
    grade.assessmentType,
    grade.gradeMethod,
    grade.scoreNote,
    grade.note,
  ].filter((value, index, values) => value && values.indexOf(value) === index);

  const splits = Array.isArray(grade.splits) ? grade.splits : [];
  const hasSplits = splits.length > 0;
  const barPercents = hasSplits ? computeSplitBarPercents(splits) : [];
  const publishedDate = formatPublishDate(grade.publishedAt);
  const highClass = isHighScore(grade) ? " is-high" : "";
  const termTag = showTermBadge ? shortTermChipLabel({ code: grade.termCode, label: grade.termLabel, name: grade.termName }) : "";

  return `<article class="grade-course${hasSplits ? " has-splits" : ""}"${hasSplits ? ' data-grade-toggle="1"' : ""}>
    <div class="grade-course-top">
      <div class="grade-course-main">
        <h4>${highlightCourseTitle(grade.course, highlightQuery)}${gradeProgramTrack(grade) === "minor" ? `<span class="grade-minor-badge">辅修</span>` : ""}</h4>
        ${
          metadata.length || termTag
            ? `<div class="grade-course-meta">${termTag ? `<span class="grade-term-inline-badge">${escapeHtml(termTag)}</span>` : ""}${metadata
                .map((value) => `<span>${escapeHtml(value)}</span>`)
                .join("")}</div>`
            : ""
        }
        ${
          !hasSplits && notes.length
            ? `<p class="grade-course-note">${escapeHtml(notes.join(" · "))}</p>`
            : ""
        }
      </div>
      <div class="grade-course-result">
        <strong class="grade-score-value${highClass}">${escapeHtml(grade.score || "—")}</strong>
        <span class="grade-gpa-value${counted ? "" : " excluded"}">
          ${
            counted
              ? `${grade.gpaEstimated ? "参考绩点" : "绩点"} ${escapeHtml(grade.gpaText || formatGradeGpa(grade.gpa))}`
              : statusNote || "未计入 GPA"
          }
        </span>
      </div>
    </div>
    ${
      hasSplits
        ? `<div class="grade-split-preview">
            ${splits
              .map(
                (item) =>
                  `<span class="grade-split-chip${item.key === "final" ? " is-final" : ""}">${escapeHtml(item.label)} ${escapeHtml(item.score)}</span>`,
              )
              .join("")}
            <span class="grade-expand-hint">占比 <span class="grade-expand-chevron" aria-hidden="true">▾</span></span>
          </div>
          <div class="grade-split-drawer">
            <div class="grade-split-drawer-inner">
              <div class="grade-split-detail">
                <div class="grade-ratio-bar" ${barPercents.length ? "" : "hidden"} aria-hidden="true">
                  ${splits
                    .map(
                      (item, idx) =>
                        `<div class="grade-ratio-seg seg-${escapeHtml(item.key)}" data-ratio="${barPercents[idx]}"></div>`,
                    )
                    .join("")}
                </div>
                <div class="grade-split-grid">
                  ${splits
                    .map(
                      (item, idx) => `<div class="grade-split-tile">
                        <div class="grade-split-tile-label">
                          <span class="grade-split-dot dot-${escapeHtml(item.key)}"></span>
                          <span>${escapeHtml(item.label)}</span>
                        </div>
                        <div class="grade-split-tile-val">
                          <span>${escapeHtml(item.score)}</span>
                          ${item.ratio != null ? `<small class="grade-split-tile-pct">${escapeHtml(String(barPercents.length ? Number(barPercents[idx].toFixed(3)) : item.ratio))}%</small>` : ""}
                        </div>
                      </div>`,
                    )
                    .join("")}
                </div>
                <div class="grade-split-foot">
                  ${grade.teacher ? `<span>录入教师：${escapeHtml(grade.teacher)}</span>` : ""}
                  ${publishedDate ? `<span>出分：${escapeHtml(publishedDate)}</span>` : ""}
                  ${notes.length ? `<span>${escapeHtml(notes.join(" · "))}</span>` : ""}
                </div>
              </div>
            </div>
          </div>`
        : ""
    }
  </article>`;
}

export function semesterMarkup(semester, index) {
  const gpaText = Number.isFinite(semester.gpa)
    ? formatGradeGpa(semester.gpa)
    : semester.courseCount === 0
      ? "—"
      : "未形成";
  const filterTag = natureFilterLabel();
  const gpaTitle = filterTag ? `学期${filterTag} GPA` : "学期 GPA";
  const meta =
    semester.courseCount > 0
      ? [
          `${semester.courseCount} 门${filterTag}课程`,
          `${formatGradeCredit(semester.totalCredits)} 总学分`,
          `${semester.includedCount} 门计入 · ${formatGradeCredit(semester.credits)} 学分参与加权`,
          semester.excludedCount > 0 ? `${semester.excludedCount} 门未计入` : "",
        ].filter(Boolean)
      : [`本学期暂无${filterTag}课程`];
  const orderedGrades = sortSemesterGrades(semester.grades, selectedSortMode);

  return `<section class="grade-semester grade-semester-direct" data-term-index="${index}">
    <div class="grade-term-header grade-term-header-direct">
      <div>
        <p>${escapeHtml(semester.label)}</p>
        <h3>${escapeHtml(semester.name)}</h3>
      </div>
      <div class="grade-term-gpa-pill">
        <span>${escapeHtml(gpaTitle)}</span>
        <strong>${gpaText}</strong>
      </div>
    </div>
    <div class="grade-term-toolbar">
      <div class="grade-term-meta">
        ${meta.map((value) => `<span>${escapeHtml(value)}</span>`).join("")}
      </div>
      <div class="grade-sort-bar">
        <span class="grade-sort-label">排序</span>
        <div class="grade-sort-seg" role="group" aria-label="学期内课程排序">
          <button class="grade-sort-btn${selectedSortMode === "default" ? " is-active" : ""}" type="button" data-grade-sort="default">默认</button>
          <button class="grade-sort-btn${selectedSortMode === "desc" ? " is-active" : ""}" type="button" data-grade-sort="desc">高→低</button>
          <button class="grade-sort-btn${selectedSortMode === "asc" ? " is-active" : ""}" type="button" data-grade-sort="asc">低→高</button>
        </div>
      </div>
    </div>
    <div class="grade-course-list">
      ${
        orderedGrades.length
          ? orderedGrades.map((grade) => gradeCourseMarkup(grade)).join("")
          : `<p class="grade-filter-empty">本学期没有${escapeHtml(filterTag)}课程成绩记录</p>`
      }
    </div>
  </section>`;
}

function highlightCourseTitle(title, query) {
  const text = String(title || "");
  const q = String(query || "").trim();
  if (!q) return escapeHtml(text);
  const idx = text.toLowerCase().indexOf(q.toLowerCase());
  if (idx === -1) return escapeHtml(text);
  return `${escapeHtml(text.slice(0, idx))}<mark>${escapeHtml(text.slice(idx, idx + q.length))}</mark>${escapeHtml(text.slice(idx + q.length))}`;
}

function applyRatioBarWidths(root) {
  if (!root) return;
  for (const seg of root.querySelectorAll(".grade-ratio-seg[data-ratio]")) {
    const pct = Number(seg.dataset.ratio);
    if (Number.isFinite(pct) && pct > 0) {
      seg.style.width = `${pct}%`;
    }
  }
  for (const fill of root.querySelectorAll(".grade-cat-fill[data-share], .grade-audit-fill[data-share]")) {
    const share = Number(fill.dataset.share);
    if (Number.isFinite(share) && share >= 0) {
      fill.style.width = `${Math.min(100, Math.max(0, share))}%`;
    }
  }
}

function renderGradeTrendChart() {
  const svg = elements.gradeTrendSvg;
  if (!svg) return;
  const points = buildSemesterGpaTrend(activeTrackGrades(), trendMode);
  latestTrendPoints = points;

  for (const tab of elements.gradeTrendTabs?.querySelectorAll("[data-grade-trend]") || []) {
    const active = tab.dataset.gradeTrend === trendMode;
    tab.classList.toggle("is-active", active);
    tab.setAttribute("aria-selected", active ? "true" : "false");
  }

  if (!points.length) {
    svg.innerHTML = `<text x="160" y="60" text-anchor="middle" font-size="12" fill="currentColor">暂无可绘制走势的数值绩点</text>`;
    if (elements.gradeTrendValue) elements.gradeTrendValue.textContent = "—";
    return;
  }

  const gpas = points.map((p) => p.gpa);
  const minG = Math.max(0, Math.min(...gpas) - 0.18);
  const maxG = Math.min(5, Math.max(...gpas) + 0.14);
  const w = 320;
  const h = 92;
  const padX = points.length === 1 ? 160 : 24;
  const padY = 14;
  const coords = points.map((p, index) => {
    const x =
      points.length === 1
        ? 160
        : padX + (index * (w - padX * 2)) / Math.max(1, points.length - 1);
    const y =
      padY + ((maxG - p.gpa) / Math.max(0.1, maxG - minG)) * (h - padY * 2);
    return { ...p, x, y };
  });

  const linePath = coords
    .map((p, idx) => `${idx === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
    .join(" ");
  const areaPath =
    coords.length > 1
      ? `${linePath} L${coords[coords.length - 1].x.toFixed(1)},${h} L${coords[0].x.toFixed(1)},${h} Z`
      : "";

  svg.innerHTML = `
    <defs>
      <linearGradient id="gradeTrendGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="currentColor" stop-opacity="0.24" />
        <stop offset="100%" stop-color="currentColor" stop-opacity="0.02" />
      </linearGradient>
    </defs>
    ${areaPath ? `<path d="${areaPath}" fill="url(#gradeTrendGrad)" />` : ""}
    ${coords.length > 1 ? `<path d="${linePath}" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />` : ""}
    ${coords
      .map(
        (p, idx) => `
      <g class="grade-trend-pt" data-trend-idx="${idx}">
        <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${idx === coords.length - 1 ? 5 : 4}" class="grade-trend-dot" />
        <text x="${p.x.toFixed(1)}" y="${(p.y - 9).toFixed(1)}" text-anchor="middle" class="grade-trend-num">${p.gpa.toFixed(2)}</text>
        <text x="${p.x.toFixed(1)}" y="110" text-anchor="middle" class="grade-trend-lbl">${escapeHtml(p.label)}</text>
      </g>`,
      )
      .join("")}
  `;

  const last = coords[coords.length - 1];
  if (elements.gradeTrendValue) {
    elements.gradeTrendValue.textContent = `${last.label} · ${last.gpa.toFixed(3)}（${formatGradeCredit(last.credits)}学分）`;
  }
}

function renderCreditCategories() {
  const listEl = elements.gradeCatList;
  if (!listEl) return;

  for (const tab of elements.gradeCatDimTabs?.querySelectorAll("[data-grade-cat-dim]") || []) {
    const active = tab.dataset.gradeCatDim === catDimension;
    tab.classList.toggle("is-active", active);
    tab.setAttribute("aria-selected", active ? "true" : "false");
  }

  const summary = summarizeCreditsByCategory(activeTrackGrades(), catDimension);
  if (elements.gradeCatNote) {
    elements.gradeCatNote.textContent = summary.items.length
      ? `已修通过共 ${formatGradeCredit(summary.totalCredits)} 学分 · 点击分类可筛选对应课程`
      : "暂无已修学分分类数据";
  }

  if (!summary.items.length) {
    listEl.innerHTML = "";
    return;
  }

  listEl.innerHTML = summary.items
    .map((item) => {
      const selected = selectedCategoryFilter === item.label;
      return `<button class="grade-cat-item${selected ? " is-selected" : ""}" type="button" data-cat-value="${escapeHtml(item.label)}">
        <div class="grade-cat-row">
          <span>${escapeHtml(item.label)} · ${item.count}门</span>
          <strong>${formatGradeCredit(item.credits)} 学分（${item.share}%）</strong>
        </div>
        <div class="grade-cat-track"><div class="grade-cat-fill" data-share="${item.share}"></div></div>
      </button>`;
    })
    .join("");
  applyRatioBarWidths(listEl);
}

export function renderCreditAudit() {
  const heroEl = elements.gradeAuditHero;
  const listEl = elements.gradeAuditList;
  if (!heroEl || !listEl) return;

  if (elements.gradeAuditFilterBtn) {
    elements.gradeAuditFilterBtn.classList.toggle("is-active", auditOnlyIncomplete);
    elements.gradeAuditFilterBtn.setAttribute("aria-pressed", auditOnlyIncomplete ? "true" : "false");
    elements.gradeAuditFilterBtn.textContent = auditOnlyIncomplete ? "只看未达标" : "查看全部项";
  }

  const audit = state.creditAudit;
  if (!audit) {
    heroEl.classList.add("hidden");
    heroEl.innerHTML = "";
    listEl.innerHTML = `<p class="grade-cat-note">点击「同步培养方案」读取教务官方毕业学分进度（无需评教即可查看）。</p>`;
    return;
  }

  if (audit.totalEarned != null && audit.totalReq != null) {
    heroEl.classList.remove("hidden");
    const failedText = audit.failedCount ? ` · 不及格 ${escapeHtml(audit.failedCount)} 门` : "";
    heroEl.innerHTML = `
      <div class="grade-audit-hero-top">
        <strong>${formatGradeCredit(audit.totalEarned)} / ${formatGradeCredit(audit.totalReq)} 学分</strong>
        <span>${audit.totalRemaining > 0 ? `还差 ${formatGradeCredit(audit.totalRemaining)} 学分` : "总学分已达标"}${failedText}</span>
      </div>
      <div class="grade-cat-track"><div class="grade-audit-fill is-accent" data-share="${audit.totalPct}"></div></div>
    `;
    applyRatioBarWidths(heroEl);
  } else {
    heroEl.classList.add("hidden");
  }

  const items = (audit.items || []).filter((item) => !auditOnlyIncomplete || !item.done);
  if (!items.length) {
    listEl.innerHTML = `<p class="grade-cat-note">${auditOnlyIncomplete ? "全部培养方案学分项均已达标 ✓" : "暂无培养方案细分项"}</p>`;
    return;
  }

  listEl.innerHTML = items
    .map(
      (item) => `<div class="grade-audit-row">
        <div class="grade-audit-row-head">
          <strong>${escapeHtml(item.name)}</strong>
          <span class="grade-audit-pill ${item.done ? "is-ok" : "is-need"}">${item.done ? "✓ 已达标" : `还差 ${formatGradeCredit(item.remaining)} ${escapeHtml(item.unit)}`}</span>
        </div>
        <div class="grade-audit-row-sub">
          <span>已获 ${formatGradeCredit(item.have)} ${escapeHtml(item.unit)}</span>
          <span>要求 ≥ ${formatGradeCredit(item.req)} ${escapeHtml(item.unit)}</span>
        </div>
        <div class="grade-cat-track"><div class="grade-audit-fill ${item.done ? "is-done" : "is-warn"}" data-share="${item.pct}"></div></div>
      </div>`,
    )
    .join("");
  applyRatioBarWidths(listEl);
}

function updateFinalCalcUi() {
  if (!elements.calcFinalResult) return;
  const res = calculateFinalExamNeed({
    usualScore: elements.calcUsualScore?.value,
    usualRatio: elements.calcUsualRatio?.value,
    targetScore: elements.calcTargetScore?.value,
  });
  elements.calcFinalResult.className = `grade-calc-result${
    res.status === "safe"
      ? " is-ok"
      : res.status === "impossible"
        ? " is-danger"
        : res.neededScore >= 85
          ? " is-warn"
          : ""
  }`;
  if (res.status === "safe") {
    elements.calcFinalResult.innerHTML = `<small>目标总评 ${res.target} 分（对应绩点 ${res.targetGpa.toFixed(2)}）</small><strong>0 分即可稳过</strong><span>当前平时分已覆盖目标，期末按正常作答即可稳拿 ${res.target}+。</span>`;
  } else if (res.status === "impossible") {
    elements.calcFinalResult.innerHTML = `<small>目标总评 ${res.target} 分</small><strong>需 ${res.neededScore.toFixed(1)} 分（超满分）</strong><span>即使期末卷面考 100 分，总评最高也只有 ${res.maxPossible.toFixed(1)} 分，建议适当调低目标。</span>`;
  } else {
    elements.calcFinalResult.innerHTML = `<small>目标总评 ${res.target} 分（对应绩点 ${res.targetGpa.toFixed(2)}）</small><strong>期末至少考 ${res.neededScore.toFixed(1)} 分</strong><span>按平时 ${res.usual} × ${res.ratio}% + 期末 × ${res.finalRatio}% 计算，卷面不低于 ${Math.ceil(res.neededScore)} 分即达标。</span>`;
  }
}

function updateGpaAndSimCalcUi() {
  const cOld = Math.max(0, Number(elements.calcCurCredits?.value) || 0);
  const gOld = Math.min(5, Math.max(0, Number(elements.calcCurGpa?.value) || 0));
  if (elements.calcBaseSummary) {
    elements.calcBaseSummary.textContent = `已修 ${formatGradeCredit(cOld)} 学分 · ${gOld.toFixed(3)}`;
  }

  if (elements.calcGpaResult) {
    const res = calculateTargetGpaNeed({
      currentCredits: cOld,
      currentGpa: gOld,
      nextCredits: elements.calcNextCredits?.value,
      targetGpa: elements.calcTargetGpa?.value,
    });
    elements.calcGpaResult.className = `grade-calc-result${
      res.status === "safe"
        ? " is-ok"
        : res.status === "impossible"
          ? " is-danger"
          : res.requiredGpa >= 4.2
            ? " is-warn"
            : ""
    }`;
    if (res.status === "safe") {
      elements.calcGpaResult.innerHTML = `<small>目标累计 GPA ${res.targetGpa.toFixed(2)}</small><strong>本学期均绩 ≥ 0 即可</strong><span>你当前的累计 GPA 已达到或高于目标值。</span>`;
    } else if (res.status === "impossible") {
      elements.calcGpaResult.innerHTML = `<small>目标累计 GPA ${res.targetGpa.toFixed(2)}</small><strong>本学期需 ${res.requiredGpa.toFixed(3)}（超 5.0 上限）</strong><span>即使本学期全科满绩 5.0，累计 GPA 最高只能升到 ${res.maxPossibleGpa.toFixed(3)}。</span>`;
    } else {
      elements.calcGpaResult.innerHTML = `<small>目标累计 GPA ${res.targetGpa.toFixed(2)}</small><strong>本学期均绩需 ${res.requiredGpa.toFixed(3)}</strong><span>折合本学期各科加权平均分约 ${res.approxScore} 分（广工 5.0 绩点制）。</span>`;
    }
  }

  const sim = simulateGpaWithCourses({
    currentCredits: cOld,
    currentGpa: gOld,
    courses: simCourses,
  });
  if (elements.calcSimBefore) elements.calcSimBefore.textContent = `${gOld.toFixed(3)} →`;
  if (elements.calcSimAfter) elements.calcSimAfter.textContent = sim.newGpa.toFixed(3);
  if (elements.calcSimDelta) {
    elements.calcSimDelta.textContent = `${sim.delta >= 0 ? "+" : ""}${sim.delta.toFixed(3)}`;
    elements.calcSimDelta.classList.toggle("is-down", sim.delta < 0);
  }
  if (elements.calcSimNote) {
    elements.calcSimNote.textContent =
      sim.addedCredits > 0
        ? `已按「${formatGradeCredit(cOld)} 学分 (${gOld.toFixed(3)}) + 本次试算 ${formatGradeCredit(sim.addedCredits)} 学分」加权汇总`
        : "添加待出分课程后即可实时模拟新总绩点";
  }
}

function renderSimRows() {
  if (!elements.calcSimRows) return;
  elements.calcSimRows.innerHTML = simCourses
    .map(
      (item, idx) => `<div class="grade-sim-row">
        <input data-sim-idx="${idx}" data-sim-key="name" value="${escapeHtml(item.name)}" placeholder="课程名" aria-label="试算课程名称" />
        <input data-sim-idx="${idx}" data-sim-key="credits" type="number" step="0.5" min="0.5" value="${escapeHtml(String(item.credits))}" placeholder="学分" aria-label="试算学分" />
        <input data-sim-idx="${idx}" data-sim-key="score" type="number" min="0" max="100" value="${escapeHtml(String(item.score))}" placeholder="预估分" aria-label="试算预估分" />
        <button class="grade-sim-del" data-sim-del="${idx}" type="button" aria-label="删除此行">×</button>
      </div>`,
    )
    .join("");
}

function switchCalcTab(tab) {
  activeCalcTab = tab;
  for (const btn of elements.gradeCalcTabs?.querySelectorAll("[data-calc-tab]") || []) {
    const active = btn.dataset.calcTab === tab;
    btn.classList.toggle("is-active", active);
    btn.setAttribute("aria-selected", active ? "true" : "false");
  }
  elements.gradeCalcPanelFinal?.classList.toggle("hidden", tab !== "final");
  elements.gradeCalcPanelGpa?.classList.toggle("hidden", tab !== "gpa");
  elements.gradeCalcPanelSim?.classList.toggle("hidden", tab !== "sim");
}

function resetFinalAndGpaCalc() {
  if (elements.calcUsualScore) elements.calcUsualScore.value = "88";
  if (elements.calcUsualRatio) elements.calcUsualRatio.value = "40";
  if (elements.calcTargetScore) elements.calcTargetScore.value = "85";
  if (elements.calcNextCredits) elements.calcNextCredits.value = "20";
  for (const c of elements.calcRatioPresets?.querySelectorAll(".grade-preset-chip") || []) {
    c.classList.toggle("is-active", c.dataset.ratio === "40");
  }
  for (const c of elements.calcTargetPresets?.querySelectorAll(".grade-preset-chip") || []) {
    c.classList.toggle("is-active", c.dataset.target === "85");
  }
  for (const c of elements.calcGpaPresets?.querySelectorAll(".grade-preset-chip") || []) {
    c.classList.remove("is-active");
  }
  elements.calcBaseEditGrid?.classList.add("hidden");
  if (elements.calcBaseEditBtn) elements.calcBaseEditBtn.textContent = "修改";
  const summary = summarizeGradeData(activeTrackGrades());
  const hasReal = Number.isFinite(summary.cumulative?.gpa) && summary.cumulative.credits > 0;
  if (elements.calcCurCredits) {
    elements.calcCurCredits.value = hasReal ? String(summary.cumulative.credits) : "20";
  }
  if (elements.calcCurGpa) {
    elements.calcCurGpa.value = hasReal ? summary.cumulative.gpa.toFixed(3) : "3.500";
  }
  if (elements.calcTargetGpa) {
    elements.calcTargetGpa.value = hasReal ? Math.min(5, summary.cumulative.gpa + 0.05).toFixed(2) : "3.90";
  }
  updateFinalCalcUi();
  updateGpaAndSimCalcUi();
}

function resetAllGradeCalc() {
  simCourses = [
    { name: "待出分课程 1", credits: 3, score: 90 },
    { name: "待出分课程 2", credits: 2, score: 88 },
  ];
  resetFinalAndGpaCalc();
  renderSimRows();
  updateGpaAndSimCalcUi();
  toast("已重置全部测算项");
}

function openGradeCalcModal() {
  if (!elements.gradeCalcDialog) return;
  const summary = summarizeGradeData(activeTrackGrades());
  const hasReal = Number.isFinite(summary.cumulative?.gpa) && summary.cumulative.credits > 0;
  if (elements.calcCurCredits) {
    elements.calcCurCredits.value = hasReal ? String(summary.cumulative.credits) : "20";
  }
  if (elements.calcCurGpa) {
    elements.calcCurGpa.value = hasReal ? summary.cumulative.gpa.toFixed(3) : "3.500";
  }
  if (elements.calcTargetGpa && hasReal) {
    elements.calcTargetGpa.value = Math.min(5, summary.cumulative.gpa + 0.05).toFixed(2);
  }
  updateFinalCalcUi();
  renderSimRows();
  updateGpaAndSimCalcUi();
  switchCalcTab(activeCalcTab);
  openDialog(elements.gradeCalcDialog);
}

function updateActiveCourseListInPlace() {
  const semester =
    latestSemesters.find((item) => item.key === selectedTermKey) ||
    latestSemesters[0] ||
    null;
  const listEl = elements.gradeSemesterList?.querySelector(".grade-course-list");
  if (!semester || !listEl) {
    renderGrades();
    return;
  }
  const orderedGrades = sortSemesterGrades(semester.grades, selectedSortMode);
  const filterTag = natureFilterLabel();
  listEl.innerHTML = orderedGrades.length
    ? orderedGrades.map((grade) => gradeCourseMarkup(grade)).join("")
    : `<p class="grade-filter-empty">本学期没有${escapeHtml(filterTag)}课程成绩记录</p>`;
  applyRatioBarWidths(listEl);
  for (const btn of elements.gradeSemesterList.querySelectorAll("[data-grade-sort]")) {
    btn.classList.toggle("is-active", btn.dataset.gradeSort === selectedSortMode);
  }
}

function stepSemesterBy(delta) {
  if (!latestSemesters.length) return;
  const currentIdx = Math.max(
    0,
    latestSemesters.findIndex((item) => item.key === selectedTermKey),
  );
  const nextIdx = currentIdx + delta;
  if (nextIdx < 0 || nextIdx >= latestSemesters.length) return;
  selectedTermKey = latestSemesters[nextIdx].key;
  selectedChipIndex = nextIdx;
  pendingSlideDirection = delta > 0 ? 1 : -1;
  renderGrades();
}

function syncGradeToolPanels() {
  const hasGrades = state.grades.length > 0;
  const showScores = hasGrades && scoresOpen;
  const showAnalytics = hasGrades && analyticsOpen;
  elements.gradeScoresToggle?.classList.toggle("is-open", showScores);
  elements.gradeScoresToggle?.setAttribute("aria-expanded", showScores ? "true" : "false");
  elements.gradeScoresPanel?.classList.toggle("hidden", !showScores);

  elements.gradeAnalyticsToggle?.classList.toggle("is-open", showAnalytics);
  elements.gradeAnalyticsToggle?.setAttribute("aria-expanded", showAnalytics ? "true" : "false");
  elements.gradeAnalyticsCard?.classList.toggle("hidden", !showAnalytics);

  elements.gradeIdleHint?.classList.toggle("hidden", !hasGrades || showScores || showAnalytics);
}

function bindGradeViewListeners() {
  if (listenersBound) return;
  listenersBound = true;
  appActions.resetGradeCalcOnClose = resetFinalAndGpaCalc;
  appActions.renderCreditAudit = renderCreditAudit;

  elements.gradeSearchInput?.addEventListener("input", () => {
    searchQuery = elements.gradeSearchInput.value || "";
    elements.gradeSearchClear?.classList.toggle("hidden", !searchQuery);
    renderGrades();
  });

  elements.gradeSearchClear?.addEventListener("click", () => {
    if (elements.gradeSearchInput) elements.gradeSearchInput.value = "";
    searchQuery = "";
    elements.gradeSearchClear?.classList.add("hidden");
    renderGrades();
  });

  elements.gradeScoresToggle?.addEventListener("click", () => {
    scoresOpen = !scoresOpen;
    if (scoresOpen) analyticsOpen = false;
    syncGradeToolPanels();
    if (scoresOpen) {
      renderGrades();
    }
  });

  elements.gradeAnalyticsToggle?.addEventListener("click", () => {
    analyticsOpen = !analyticsOpen;
    if (analyticsOpen) scoresOpen = false;
    syncGradeToolPanels();
    if (analyticsOpen) {
      renderGradeTrendChart();
      renderCreditCategories();
      renderCreditAudit();
    }
  });

  elements.gradeAuditFilterBtn?.addEventListener("click", () => {
    auditOnlyIncomplete = !auditOnlyIncomplete;
    renderCreditAudit();
  });

  elements.gradeAuditSyncBtn?.addEventListener("click", () => {
    appActions.syncCreditAudit?.();
  });

  elements.gradeTrendTabs?.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-grade-trend]");
    if (!btn) return;
    trendMode = btn.dataset.gradeTrend === "required" ? "required" : "all";
    renderGradeTrendChart();
  });

  elements.gradeTrendSvg?.addEventListener("click", (event) => {
    const pt = event.target.closest("[data-trend-idx]");
    if (!pt) return;
    const item = latestTrendPoints[Number(pt.dataset.trendIdx)];
    if (!item || !elements.gradeTrendValue) return;
    elements.gradeTrendValue.textContent = `${item.label} · ${item.gpa.toFixed(3)}（${formatGradeCredit(item.credits)}学分 / ${item.courseCount}门）`;
  });

  elements.gradeCatDimTabs?.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-grade-cat-dim]");
    if (!btn) return;
    catDimension = btn.dataset.gradeCatDim === "courseCategory" ? "courseCategory" : "courseType";
    selectedCategoryFilter = "";
    renderCreditCategories();
    renderGrades();
  });

  elements.gradeCatList?.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-cat-value]");
    if (!btn) return;
    const val = btn.dataset.catValue || "";
    selectedCategoryFilter = selectedCategoryFilter === val ? "" : val;
    if (selectedCategoryFilter) {
      scoresOpen = true;
      analyticsOpen = false;
    }
    renderCreditCategories();
    renderGrades();
  });

  elements.gradeFilterBanner?.addEventListener("click", (event) => {
    if (event.target.closest("#grade-clear-cat-btn")) {
      selectedCategoryFilter = "";
      renderCreditCategories();
      renderGrades();
    }
  });

  const closeGradeCalcModal = () => {
    closeDialog(elements.gradeCalcDialog);
    resetFinalAndGpaCalc();
  };
  elements.gradeCalcOpen?.addEventListener("click", openGradeCalcModal);
  elements.gradeCalcReset?.addEventListener("click", resetAllGradeCalc);
  elements.closeGradeCalc?.addEventListener("click", closeGradeCalcModal);
  elements.gradeCalcDialog?.addEventListener("click", (event) => {
    if (event.target === elements.gradeCalcDialog) closeGradeCalcModal();
  });
  elements.gradeCalcTabs?.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-calc-tab]");
    if (btn) switchCalcTab(btn.dataset.calcTab || "final");
  });
  [elements.calcUsualScore, elements.calcUsualRatio, elements.calcTargetScore].forEach((inp) =>
    inp?.addEventListener("input", updateFinalCalcUi),
  );
  elements.calcRatioPresets?.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-ratio]");
    if (!btn || !elements.calcUsualRatio) return;
    for (const c of elements.calcRatioPresets.querySelectorAll(".grade-preset-chip")) {
      c.classList.toggle("is-active", c === btn);
    }
    elements.calcUsualRatio.value = btn.dataset.ratio || "40";
    updateFinalCalcUi();
  });
  elements.calcTargetPresets?.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-target]");
    if (!btn || !elements.calcTargetScore) return;
    for (const c of elements.calcTargetPresets.querySelectorAll(".grade-preset-chip")) {
      c.classList.toggle("is-active", c === btn);
    }
    elements.calcTargetScore.value = btn.dataset.target || "85";
    updateFinalCalcUi();
  });
  elements.calcBaseEditBtn?.addEventListener("click", () => {
    const open = elements.calcBaseEditGrid?.classList.toggle("hidden") === false;
    if (elements.calcBaseEditBtn) {
      elements.calcBaseEditBtn.textContent = open ? "收起" : "修改";
    }
  });
  [elements.calcCurCredits, elements.calcCurGpa, elements.calcNextCredits, elements.calcTargetGpa].forEach((inp) =>
    inp?.addEventListener("input", updateGpaAndSimCalcUi),
  );
  elements.calcGpaPresets?.addEventListener("click", (event) => {
    const btn = event.target.closest(".grade-preset-chip");
    if (!btn || !elements.calcTargetGpa) return;
    for (const c of elements.calcGpaPresets.querySelectorAll(".grade-preset-chip")) {
      c.classList.toggle("is-active", c === btn);
    }
    const cur = Number(elements.calcCurGpa?.value) || 0;
    const nextTarget = btn.dataset.gdelta
      ? Math.min(5, cur + Number(btn.dataset.gdelta))
      : Number(btn.dataset.gabs || 3.9);
    elements.calcTargetGpa.value = nextTarget.toFixed(2);
    updateGpaAndSimCalcUi();
  });
  elements.calcSimRows?.addEventListener("input", (event) => {
    const inp = event.target.closest("[data-sim-idx]");
    if (!inp) return;
    const idx = Number(inp.dataset.simIdx);
    const key = inp.dataset.simKey;
    if (!simCourses[idx] || !key) return;
    simCourses[idx][key] =
      key === "name" ? inp.value : inp.value.trim() === "" ? "" : Number(inp.value);
    updateGpaAndSimCalcUi();
  });
  elements.calcSimRows?.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-sim-del]");
    if (!btn) return;
    simCourses.splice(Number(btn.dataset.simDel), 1);
    renderSimRows();
    updateGpaAndSimCalcUi();
  });
  elements.calcSimAddBtn?.addEventListener("click", () => {
    simCourses.push({ name: `待出分课程 ${simCourses.length + 1}`, credits: 2, score: 88 });
    renderSimRows();
    updateGpaAndSimCalcUi();
  });

  const { gradeTools, gradeMore, gradeMenu, gradeReset } = elements;
  function closeGradeMenu() {
    gradeMenu.hidden = true;
    gradeMore.setAttribute("aria-expanded", "false");
    for (const row of gradeMenu.querySelectorAll("details")) row.open = false;
  }
  gradeMore.addEventListener("click", () => {
    if (!gradeMenu.hidden) return closeGradeMenu();
    gradeMenu.hidden = false;
    gradeMore.setAttribute("aria-expanded", "true");
  });
  gradeReset.addEventListener("click", () => {
    selectedTrackFilter = selectedNatureFilter = "all";
    renderGrades();
    closeGradeMenu();
    gradeMore.focus({ preventScroll: true });
  });
  document.addEventListener("pointerdown", (event) => {
    if (!gradeMenu.hidden && !gradeTools.contains(event.target)) closeGradeMenu();
  }, true);
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || gradeMenu.hidden) return;
    event.stopImmediatePropagation();
    closeGradeMenu();
    gradeMore.focus({ preventScroll: true });
  }, true);
  gradeMenu.addEventListener("click", (event) => {
    const row = event.target.closest("details");
    if (!row) return;
    for (const other of gradeMenu.querySelectorAll("details")) {
      if (other !== row) other.open = false;
    }
    if (event.target.closest("button") && !event.target.closest("#grade-track-filter,#grade-nature-filter")) {
      row.open = false;
      row.querySelector("summary").focus({ preventScroll: true });
    }
  });

  elements.gradeTrackFilter?.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-grade-track]");
    if (!btn) return;
    const nextTrack = btn.dataset.gradeTrack || "all";
    if (nextTrack === selectedTrackFilter) return;
    selectedTrackFilter = nextTrack;
    renderGrades();
  });

  elements.gradeNatureFilter?.addEventListener("click", (event) => {
    const btn = event.target.closest("[data-grade-nature]");
    if (!btn) return;
    const nextNature = btn.dataset.gradeNature || "all";
    if (nextNature === selectedNatureFilter) return;
    selectedNatureFilter = nextNature;
    renderGrades();
  });

  elements.gradeTermChips?.addEventListener("click", (event) => {
    const chip = event.target.closest("[data-term-key]");
    if (!chip) return;
    const nextKey = chip.dataset.termKey || "";
    const chips = Array.from(elements.gradeTermChips.querySelectorAll("[data-term-key]"));
    const nextIndex = chips.indexOf(chip);
    if (!nextKey || nextKey === selectedTermKey) return;
    const direction = nextIndex > selectedChipIndex ? 1 : -1;
    selectedTermKey = nextKey;
    selectedChipIndex = Math.max(0, nextIndex);
    pendingSlideDirection = direction;
    renderGrades();
  });

  elements.gradeSemesterList?.addEventListener("click", (event) => {
    const sortBtn = event.target.closest("[data-grade-sort]");
    if (sortBtn) {
      const nextSort = sortBtn.dataset.gradeSort || "default";
      if (nextSort !== selectedSortMode) {
        selectedSortMode = nextSort;
        updateActiveCourseListInPlace();
      }
      return;
    }
    const card = event.target.closest('[data-grade-toggle="1"]');
    if (!card) return;
    card.classList.toggle("is-open");
  });

  const viewport = elements.gradeSemesterViewport || elements.gradeSemesterList;
  if (viewport) {
    let touchStartX = 0;
    let touchStartY = 0;
    let touchStartAt = 0;
    let touchTracking = false;

    viewport.addEventListener(
      "touchstart",
      (event) => {
        if (event.touches.length !== 1) {
          touchTracking = false;
          return;
        }
        if (event.target.closest("button")) {
          touchTracking = false;
          return;
        }
        const touch = event.touches[0];
        touchStartX = touch.clientX;
        touchStartY = touch.clientY;
        touchStartAt = Date.now();
        touchTracking = true;
      },
      { passive: true },
    );

    viewport.addEventListener(
      "touchcancel",
      () => {
        touchTracking = false;
      },
      { passive: true },
    );

    viewport.addEventListener(
      "touchend",
      (event) => {
        if (!touchTracking || !event.changedTouches.length) return;
        touchTracking = false;
        const touch = event.changedTouches[0];
        const dx = touch.clientX - touchStartX;
        const dy = touch.clientY - touchStartY;
        const elapsed = Date.now() - touchStartAt;
        if (elapsed > 900) return;
        if (searchQuery.trim() || selectedCategoryFilter) return;
        if (Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy) * 1.3) {
          stepSemesterBy(dx < 0 ? 1 : -1);
        }
      },
      { passive: true },
    );
  }
}

function renderSemesterChips(semesters, { scrollActive = false } = {}) {
  if (!elements.gradeTermChips) return;
  if (!semesters.length) {
    elements.gradeTermNavCard?.classList.add("hidden");
    elements.gradeTermChips.classList.add("hidden");
    elements.gradeTermChips.innerHTML = "";
    selectedTermKey = "";
    selectedChipIndex = 0;
    return;
  }

  const validKeys = new Set(semesters.map((s) => s.key));
  if (!selectedTermKey || !validKeys.has(selectedTermKey)) {
    selectedTermKey = semesters[0].key;
    selectedChipIndex = 0;
  }

  const chips = semesters.map((semester) => ({
    key: semester.key,
    label: shortTermChipLabel(semester),
  }));
  selectedChipIndex = Math.max(
    0,
    chips.findIndex((item) => item.key === selectedTermKey),
  );

  elements.gradeTermNavCard?.classList.remove("hidden");
  elements.gradeTermChips.classList.remove("hidden");
  elements.gradeTermChips.innerHTML = chips
    .map(
      (item) =>
        `<button class="grade-term-chip${item.key === selectedTermKey ? " is-active" : ""}" type="button" role="tab" aria-selected="${item.key === selectedTermKey ? "true" : "false"}" data-term-key="${escapeHtml(item.key)}">${escapeHtml(item.label)}</button>`,
    )
    .join("");
  if (scrollActive) {
    const activeChip = elements.gradeTermChips.querySelector(".grade-term-chip.is-active");
    if (activeChip && typeof activeChip.scrollIntoView === "function") {
      activeChip.scrollIntoView({ behavior: "smooth", inline: "nearest", block: "nearest" });
    }
  }
}

export function renderGrades() {
  if (state.view !== "grades") return;
  const slideDirection = pendingSlideDirection;
  pendingSlideDirection = 0;
  bindGradeViewListeners();

  const hasMinor = hasMinorGrades(state.grades);
  if (!hasMinor && selectedTrackFilter !== "all") {
    selectedTrackFilter = "all";
  }
  const trackScopedGrades = filterGradesByTrack(state.grades, selectedTrackFilter);
  const allSummary = summarizeGradeData(trackScopedGrades);
  const filteredGrades = filterGradesByNature(trackScopedGrades, selectedNatureFilter);
  const summary = summarizeGradeData(filteredGrades);
  const trackTag = trackFilterLabel();
  const natureTag = natureFilterLabel();
  const filterTag = [trackTag, natureTag].filter(Boolean).join(" · ");
  const connected =
    state.authenticated ||
    state.gradeAuthenticated ||
    state.officialExams.length > 0 ||
    state.schoolCourses.length > 0;
  const loginError = /登录|认证|会话/.test(state.gradeError);
  const hasGpa = Number.isFinite(summary.cumulative.gpa);

  if (elements.gradeHeroKicker) {
    const baseTitle = trackTag ? `${trackTag}加权平均绩点` : "累计加权平均绩点";
    elements.gradeHeroKicker.textContent = natureTag
      ? `${baseTitle}（${natureTag}）`
      : `${baseTitle}（GPA）`;
  }
  elements.gradeTools.hidden = false;
  elements.gradeMore.classList.toggle("filtered", Boolean(filterTag));
  elements.gradeMore.setAttribute("aria-label", filterTag ? "学业菜单，当前" + filterTag : "学业菜单");
  elements.gradeReset.hidden = !filterTag;
  if (elements.gradeTrackFilter) {
    const row = elements.gradeTrackFilter.closest("details");
    row.hidden = !hasMinor;
    row.querySelector("span").textContent = trackTag || "全部";
    if (hasMinor) {
      const majorCount = state.grades.filter((item) => gradeProgramTrack(item) === "major").length;
      const minorCount = state.grades.length - majorCount;
      for (const btn of elements.gradeTrackFilter.querySelectorAll("[data-grade-track]")) {
        const key = btn.dataset.gradeTrack;
        const active = key === selectedTrackFilter;
        btn.setAttribute("aria-pressed", active ? "true" : "false");
        if (key === "all") btn.textContent = `全部 (${state.grades.length})`;
        else if (key === "major") btn.textContent = `主修 (${majorCount})`;
        else if (key === "minor") btn.textContent = `辅修 (${minorCount})`;
      }
    }
  }
  if (elements.gradeNatureFilter) {
    elements.gradeNatureFilter.closest("details").querySelector("span").textContent = natureTag || "全部";
    for (const btn of elements.gradeNatureFilter.querySelectorAll("[data-grade-nature]")) {
      const active = btn.dataset.gradeNature === selectedNatureFilter;
      btn.setAttribute("aria-pressed", active ? "true" : "false");
    }
  }

  elements.gradeCumulativeGpa.textContent = hasGpa
    ? formatGradeGpa(summary.cumulative.gpa)
    : "—";
  if (elements.gradeStatCredits) {
    elements.gradeStatCredits.textContent = hasGpa
      ? formatGradeCredit(summary.cumulative.credits)
      : "—";
  }
  if (elements.gradeStatCourses) {
    elements.gradeStatCourses.textContent = `${summary.courseCount} 门`;
  }
  if (elements.gradeStatDetails) {
    elements.gradeStatDetails.textContent = `${summary.detailCount} 门`;
  }

  if (hasGpa) {
    elements.gradeCumulativeDetail.textContent =
      `${summary.cumulative.includedCount} 门${filterTag}课程 · ` +
      `${formatGradeCredit(summary.cumulative.credits)} 学分参与加权`;
  } else if (state.gradeHasSynced) {
    elements.gradeCumulativeDetail.textContent =
      state.grades.length > 0
        ? filterTag && !filteredGrades.length
          ? `当前成绩单中没有${filterTag}课程记录`
          : "已有成绩记录，但接口没有返回可计算的数值绩点"
        : "学校当前没有返回成绩记录";
  } else {
    elements.gradeCumulativeDetail.textContent =
      "同步后按学校返回的课程绩点与学分计算";
  }

  elements.gradeCount.textContent = state.gradeHasSynced
    ? `${allSummary.semesterCount} 个学期 · ${summary.courseCount} 门${filterTag}课程`
    : "尚未同步";
  elements.gradeLastSync.textContent = state.gradeFetchedAt
    ? (state.gradePartial ? "部分同步 · " : "") + `最近同步：${new Date(state.gradeFetchedAt).toLocaleString("zh-CN")}`
    : "还没有成绩数据";

  let statusText = "";
  if (state.gradeError) {
    statusText = state.gradeError;
  } else if (state.gradeSyncing) {
    statusText = state.gradeHasSynced ? "正在刷新全学期成绩…" : "正在读取全学期成绩…";
  } else if (!connected) {
    statusText = "连接学校教务后查看各学期课程成绩、平时/卷面分与平均绩点。";
  } else if (!state.gradeHasSynced) {
    statusText = "尚未同步成绩，正在等待学校数据。";
  } else if (!state.grades.length) {
    statusText = "学校没有返回任何成绩记录。";
  } else if (!hasGpa && !filterTag) {
    statusText = "成绩记录已同步，但暂无同时含数值绩点和学分的课程。";
  }

  elements.gradeState.textContent = statusText;
  elements.gradeState.classList.toggle("hidden", !statusText);
  elements.gradeState.classList.toggle("is-error", Boolean(state.gradeError));
  elements.gradeLogin.classList.toggle("hidden", connected && !loginError);
  elements.gradeLogin.textContent = loginError ? "重新登录学校教务" : "连接学校教务";
  elements.gradeRefresh.disabled = state.gradeSyncing || !connected;

  const filteredByKey = new Map(summary.semesters.map((item) => [item.key, item]));
  const mergedSemesters = allSummary.semesters.map((base) => {
    const matched = filteredByKey.get(base.key);
    if (matched) return matched;
    return {
      ...base,
      grades: [],
      courseCount: 0,
      totalCredits: 0,
      includedCount: 0,
      excludedCount: 0,
      credits: 0,
      gpa: null,
    };
  });

  latestSemesters = mergedSemesters;
  const trimmedQuery = searchQuery.trim();
  const isCrossTermFilter = Boolean(trimmedQuery || selectedCategoryFilter);

  if (elements.gradeToolsBar) {
    elements.gradeToolsBar.classList.toggle("hidden", !state.grades.length);
  }
  syncGradeToolPanels();
  if (analyticsOpen && state.grades.length) {
    renderGradeTrendChart();
    renderCreditCategories();
    renderCreditAudit();
  }

  if (isCrossTermFilter && state.grades.length) {
    elements.gradeTermNavCard?.classList.add("hidden");
    const matched = sortSemesterGrades(
      searchGrades(filteredGrades, trimmedQuery, {
        categoryDimension: catDimension,
        categoryValue: selectedCategoryFilter,
      }),
      selectedSortMode,
    );
    if (elements.gradeFilterBanner) {
      elements.gradeFilterBanner.classList.remove("hidden");
      elements.gradeFilterBanner.innerHTML = selectedCategoryFilter
        ? `<button id="grade-clear-cat-btn" class="grade-active-cat-pill" type="button">已按分类筛选：${escapeHtml(selectedCategoryFilter)}（${filterTag ? `${escapeHtml(filterTag)} ` : ""}${matched.length}门） ×</button>`
        : `<span>跨 ${allSummary.semesterCount} 个学期找到 ${matched.length} 门匹配「${escapeHtml(trimmedQuery)}」的课程</span>`;
    }
    elements.gradeSemesterList.classList.remove("slide-from-right", "slide-from-left");
    elements.gradeSemesterList.innerHTML = `<section class="grade-semester grade-semester-direct">
      <div class="grade-course-list">
        ${
          matched.length
            ? matched
                .map((item) =>
                  gradeCourseMarkup(item, {
                    highlightQuery: trimmedQuery,
                    showTermBadge: true,
                  }),
                )
                .join("")
            : `<p class="grade-filter-empty">没有找到符合条件的课程</p>`
        }
      </div>
    </section>`;
    applyRatioBarWidths(elements.gradeSemesterList);
    updateSyncButton();
    return;
  }

  elements.gradeFilterBanner?.classList.add("hidden");
  renderSemesterChips(mergedSemesters, { scrollActive: slideDirection !== 0 });

  const activeSemester =
    mergedSemesters.find((semester) => semester.key === selectedTermKey) ||
    mergedSemesters[0] ||
    null;

  elements.gradeSemesterList.classList.remove("slide-from-right", "slide-from-left");
  if (slideDirection !== 0) {
    void elements.gradeSemesterList.offsetWidth;
    elements.gradeSemesterList.classList.add(
      slideDirection > 0 ? "slide-from-right" : "slide-from-left",
    );
  }

  elements.gradeSemesterList.innerHTML = activeSemester
    ? semesterMarkup(activeSemester, 0)
    : "";

  for (const item of elements.gradeSemesterList.querySelectorAll("[data-term-index]")) {
    item.style.setProperty("--term-index", item.dataset.termIndex);
  }
  applyRatioBarWidths(elements.gradeSemesterList);
  updateSyncButton();
}
