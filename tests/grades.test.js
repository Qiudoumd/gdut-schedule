import test from "node:test";
import assert from "node:assert/strict";
import {
  buildSemesterGpaTrend,
  calculateFinalExamNeed,
  calculateTargetGpaNeed,
  calculateWeightedGpa,
  estimateGpaFromScore,
  estimateScoreFromSplits,
  filterGradesByNature,
  filterGradesByTrack,
  formatGradeGpa,
  gradeNature,
  gradeProgramTrack,
  groupGradesBySemester,
  hasMinorGrades,
  isHiddenGradeScore,
  normalizeGrades,
  parseGradeResponse,
  recoverGradeDetails,
  searchGrades,
  simulateGpaWithCourses,
  summarizeCreditsByCategory,
  summarizeGradeData,
} from "../app/src/grades.js";

const row = (overrides = {}) => ({
  kcmc: "数字图像处理",
  zcj: "92",
  cjjd: "4.2",
  xf: "3.0",
  zxs: "48",
  xnxqdm: "202601",
  xnxqmc: "2026-2027 学年 第一学期",
  xdfsmc: "必修",
  kcdlmc: "专业教育",
  kcflmc: "专业课",
  ksxzmc: "考试",
  cjfsmc: "百分制",
  ...overrides,
});

test("parses the confirmed GDUT grade fields without changing the raw score", () => {
  const result = parseGradeResponse(
    JSON.stringify({
      rows: [
        row({
          kcmc: "数字图像处理",
          zcj: "优秀",
          cjjd: "4.5",
          isactive: "1",
          bz: "课程备注",
        }),
      ],
      total: 1,
    }),
  );

  assert.equal(result.total, 1);
  assert.equal(result.grades.length, 1);
  assert.deepEqual(
    {
      course: result.grades[0].course,
      score: result.grades[0].score,
      gpa: result.grades[0].gpa,
      credit: result.grades[0].credit,
      termCode: result.grades[0].termCode,
      termName: result.grades[0].termName,
      note: result.grades[0].note,
    },
    {
      course: "数字图像处理",
      score: "优秀",
      gpa: 4.5,
      credit: 3,
      termCode: "202601",
      termName: "2026-2027 学年 第一学期",
      note: "课程备注",
    },
  );
});

test("groups every semester and orders newer terms first", () => {
  const semesters = groupGradesBySemester(
    normalizeGrades([
      row({ kcmc: "旧学期课程", xnxqdm: "202502", xnxqmc: "2025-2026 学年 第二学期" }),
      row({ kcmc: "新学期课程", xnxqdm: "202601", xnxqmc: "2026-2027 学年 第一学期" }),
      row({ kcmc: "旧学期另一门", xnxqdm: "202502", xnxqmc: "2025-2026 学年 第二学期" }),
    ]),
  );

  assert.deepEqual(
    semesters.map((semester) => semester.code),
    ["202601", "202502"],
  );
  assert.equal(semesters[0].courseCount, 1);
  assert.equal(semesters[1].courseCount, 2);
  assert.equal(semesters[1].label, "第二学期");
});

test("calculates semester and cumulative GPA with credit weighting", () => {
  const semesterGrades = normalizeGrades([
    row({ kcmc: "A", cjjd: "4.0", xf: "3" }),
    row({ kcmc: "B", cjjd: "3.0", xf: "2" }),
  ]);
  const semester = calculateWeightedGpa(semesterGrades);
  assert.equal(semester.gpa, 3.6);
  assert.equal(semester.credits, 5);
  assert.equal(semester.includedCount, 2);

  const summary = summarizeGradeData(
    normalizeGrades([
      ...semesterGrades,
      row({
        kcmc: "C",
        cjjd: "2.5",
        xf: "4",
        xnxqdm: "202602",
        xnxqmc: "2026-2027 学年 第二学期",
      }),
      row({
        kcmc: "D",
        cjjd: "0",
        xf: "1",
        xnxqdm: "202602",
        xnxqmc: "2026-2027 学年 第二学期",
      }),
    ]),
  );
  assert.equal(summary.semesterCount, 2);
  assert.equal(summary.semesters[0].gpa, 2);
  assert.equal(summary.cumulative.gpa, 2.8);
  assert.equal(summary.cumulative.credits, 10);
  assert.equal(summary.cumulative.includedCount, 4);
});

test("keeps scores that cannot be included in GPA and never invents a point scale", () => {
  const grades = normalizeGrades([
    row({ kcmc: "通过制课程", zcj: "通过", cjjd: "", xf: "1.0" }),
    row({ kcmc: "待录入绩点", zcj: "88", cjjd: "", xf: "2.0" }),
    row({ kcmc: "学分缺失", zcj: "90", cjjd: "4.0", xf: "" }),
  ]);
  const result = calculateWeightedGpa(grades);
  assert.equal(result.gpa, null);
  assert.equal(result.includedCount, 0);
  assert.equal(result.excludedCount, 3);
  assert.equal(grades[0].score, "通过");
  assert.equal(grades[0].gpa, null);
});

test("an empty rows array is a valid no-grades result", () => {
  const result = parseGradeResponse('{"rows":[],"total":0}');
  assert.equal(result.total, 0);
  assert.deepEqual(result.grades, []);
  assert.deepEqual(summarizeGradeData(result.grades).semesters, []);
});

test("accepts a data-wrapped response and derives a term name from the code", () => {
  const result = parseGradeResponse(
    JSON.stringify({
      data: {
        rows: [row({ kcmc: "操作系统", xnxqmc: "" })],
        total: 1,
      },
    }),
  );
  assert.equal(result.grades[0].termCode, "202601");
  assert.equal(result.grades[0].termName, "2026-2027 学年 第一学期");
  assert.equal(result.grades[0].termLabel, "第一学期");
});

test("cached normalized grades survive a reload with their GPA metadata", () => {
  const [first] = normalizeGrades([row()]);
  const [cached] = normalizeGrades([first]);
  assert.equal(cached.course, first.course);
  assert.equal(cached.credit, 3);
  assert.equal(cached.gpa, 4.2);
  assert.equal(cached.termCode, "202601");
  assert.equal(calculateWeightedGpa([cached]).gpa, 4.2);
});

test("formats GPA to three decimals and rejects malformed responses", () => {
  assert.equal(formatGradeGpa(3.6), "3.600");
  assert.equal(formatGradeGpa(null), "—");
  assert.throws(
    () => parseGradeResponse('{"success":false,"message":"登录已失效"}'),
    /登录已失效/,
  );
  assert.throws(() => parseGradeResponse("<html>login</html>"), /无法识别/);
});

test("parses leading-dot and fullwidth decimals without 10x inflation or stray text digits", () => {
  const grades = normalizeGrades([
    row({ kcmc: "实验课", cjjd: ".8", xf: ".5" }),
    row({ kcmc: "全角小数", cjjd: "３．５", xf: "１．５" }),
    row({ kcmc: "文字含数字", cjjd: "补考2次", xf: "2.0" }),
  ]);

  assert.equal(grades[0].gpa, 0.8);
  assert.equal(grades[0].credit, 0.5);
  assert.equal(grades[1].gpa, 3.5);
  assert.equal(grades[1].credit, 1.5);
  assert.equal(grades[2].gpa, null);

  const summary = calculateWeightedGpa(grades);
  assert.equal(summary.credits, 2);
  assert.equal(summary.includedCount, 2);
  assert.equal(Number(summary.gpa.toFixed(3)), 2.825);
});

test("excludes inactive or superseded grades (isactive=0) from GPA and credit totals", () => {
  const grades = normalizeGrades([
    row({ kcmc: "高等数学", cjjd: "1.0", xf: "4.0", isactive: "0" }),
    row({ kcmc: "高等数学", cjjd: "4.0", xf: "4.0", isactive: "1" }),
  ]);
  const summary = summarizeGradeData(grades);
  assert.equal(summary.cumulative.includedCount, 1);
  assert.equal(summary.cumulative.credits, 4);
  assert.equal(summary.cumulative.gpa, 4);
  assert.equal(summary.semesters[0].totalCredits, 4);
});

test("rejects incomplete grade pages before replacing cached grades", () => {
  for (const rows of [[], [row({ jhlxdm: "02" })]]) {
    assert.throws(() => parseGradeResponse(JSON.stringify({ rows, total: 20 })), /未读取完整/);
  }
});

test("same-name minor makeup and retake never replace a major grade", () => {
  const major = row({ jhlxdm: "01", kcbh: "M01", cjjd: "3", zcj: "80" });
  for (const attempt of [{ ksxzmc: "补考" }, { xdfsmc: "重修", xnxqdm: "202602" }]) {
    const minor = row({ jhlxdm: "02", kcbh: "M02", cjjd: "4", zcj: "90", ...attempt });
    const grades = normalizeGrades([major, minor]);
    const { cumulative } = summarizeGradeData(grades);
    assert.equal(cumulative.credits, 6);
    assert.equal(cumulative.gpa, 3.5);
  }
  assert.equal(normalizeGrades([major, { ...major, jhlxdm: "02" }]).length, 2);
});

test("deduplicates paginated grade rows and supersedes same-term makeup/retake duplicates", () => {
  const grades = normalizeGrades([
    row({ kcmc: "操作系统", cjdm: "C001", zcj: "88", cjjd: "3.8", xf: "3.0" }),
    row({ kcmc: "操作系统", cjdm: "C001", zcj: "88", cjjd: "3.8", xf: "3.0" }),
    row({ kcmc: "概率论", zcj: "52", cjjd: "0.0", xf: "3.0", ksxzmc: "正常考试" }),
    row({ kcmc: "概率论", zcj: "75", cjjd: "2.5", xf: "3.0", ksxzmc: "补考" }),
    row({ kcmc: "大学体育", xnxqdm: "202501", zcj: "90", cjjd: "4.0", xf: "1.0" }),
    row({ kcmc: "大学体育", xnxqdm: "202502", zcj: "85", cjjd: "3.5", xf: "1.0" }),
  ]);
  assert.equal(grades.length, 5);
  const summary = summarizeGradeData(grades);
  assert.equal(summary.cumulative.includedCount, 4);
  assert.equal(summary.cumulative.credits, 8);
  assert.equal(
    Number(summary.cumulative.gpa.toFixed(3)),
    Number(((3.8 * 3 + 2.5 * 3 + 4.0 * 1 + 3.5 * 1) / 8).toFixed(3)),
  );
});

test("cross-term retakes supersede failed earlier attempts without merging normal multi-term courses", () => {
  const grades = normalizeGrades([
    row({ kcmc: "高等数学", xnxqdm: "202501", zcj: "45", cjjd: "0.0", xf: "4.0", xdfsmc: "初修", ksxzmc: "正常考试" }),
    row({ kcmc: "高等数学", xnxqdm: "202502", zcj: "82", cjjd: "3.2", xf: "4.0", xdfsmc: "重修", ksxzmc: "重修" }),
    row({ kcmc: "大学体育", xnxqdm: "202501", zcj: "90", cjjd: "4.0", xf: "1.0", xdfsmc: "初修", ksxzmc: "正常考试" }),
    row({ kcmc: "大学体育", xnxqdm: "202502", zcj: "85", cjjd: "3.5", xf: "1.0", xdfsmc: "初修", ksxzmc: "正常考试" }),
  ]);
  const summary = summarizeGradeData(grades);
  assert.equal(summary.cumulative.includedCount, 3);
  assert.equal(summary.cumulative.credits, 6);
  assert.equal(
    Number(summary.cumulative.gpa.toFixed(3)),
    Number(((3.2 * 4 + 4.0 * 1 + 3.5 * 1) / 6).toFixed(3)),
  );
});

test("gradeDedupeKey does not drop distinct courses or terms that share cjdm", () => {
  const grades = normalizeGrades([
    row({ kcmc: "操作系统", xnxqdm: "202501", cjdm: "01", zcj: "90", cjjd: "4.0", xf: "3.0" }),
    row({ kcmc: "计算机网络", xnxqdm: "202501", cjdm: "01", zcj: "85", cjjd: "3.5", xf: "3.0" }),
    row({ kcmc: "操作系统", xnxqdm: "202501", cjdm: "01", zcj: "90", cjjd: "4.0", xf: "3.0" }),
  ]);
  assert.equal(grades.length, 2);
});

test("gradeDedupeKey preserves distinct course codes with identical name and score in the same term", () => {
  const grades = normalizeGrades([
    row({ kcmc: "专业实验", kcbh: "CS101", xnxqdm: "202501", zcj: "90", cjjd: "4.0", xf: "1.0" }),
    row({ kcmc: "专业实验", kcbh: "CS102", xnxqdm: "202501", zcj: "90", cjjd: "4.0", xf: "1.0" }),
    row({ kcmc: "专业实验", kcbh: "CS101", xnxqdm: "202501", zcj: "90", cjjd: "4.0", xf: "1.0" }),
  ]);
  assert.equal(grades.length, 2);
});

test("normalizes split-score breakdown fields (cj1-cj4 / bl1-bl4), survives cache reload, and counts detailCount", () => {
  const parsed = parseGradeResponse(
    JSON.stringify({
      rows: [
        row({
          kcmc: "现代通信网",
          kcbh: "TMP5943",
          zcj: "86",
          cjjd: "3.6",
          xf: "2.0",
          cj1: "96",
          bl1: "20",
          cj2: "95",
          bl2: "20",
          cj3: "",
          bl3: "",
          cj4: "80",
          bl4: "60",
          lcjteaxm: "赖峻",
          cjsj: "2026-12-05 08:44:46",
        }),
        row({
          kcmc: "工程实训",
          kcbh: "PRJ1008",
          zcj: "优秀",
          cjjd: "4.5",
          xf: "1.5",
        }),
      ],
      total: 2,
    }),
  );
  assert.equal(parsed.grades.length, 2);
  const comm = parsed.grades[0];
  assert.equal(comm.teacher, "赖峻");
  assert.equal(comm.publishedAt, "2026-12-05 08:44:46");
  assert.deepEqual(comm.splits, [
    { key: "usual", label: "平时", score: "96", ratio: 20 },
    { key: "lab", label: "实验", score: "95", ratio: 20 },
    { key: "final", label: "期末卷面", score: "80", ratio: 60 },
  ]);
  assert.deepEqual(parsed.grades[1].splits, []);

  // Survives cache reload via normalizeGrades
  const reloaded = normalizeGrades(JSON.parse(JSON.stringify(parsed.grades)));
  assert.deepEqual(reloaded[0].splits, comm.splits);
  assert.equal(reloaded[0].teacher, "赖峻");

  const summary = summarizeGradeData(reloaded);
  assert.equal(summary.detailCount, 1);
});

test("classifies required vs elective courses and calculates separate GPAs", () => {
  const parsed = parseGradeResponse(
    JSON.stringify({
      rows: [
        row({ cjdm: "R1", kcmc: "通信原理", xdfsmc: "必修", xf: "3.0", cjjd: "3.4", zcj: "84" }),
        row({ cjdm: "R2", kcmc: "数字信号处理", xdfsmc: "专业必修", xf: "3.0", cjjd: "4.0", zcj: "90" }),
        row({ cjdm: "E1", kcmc: "爱情心理学", xdfsmc: "选修", xf: "1.5", cjjd: "4.6", zcj: "96" }),
        row({ cjdm: "E2", kcmc: "现代艺术鉴赏", xdfsmc: "公选", xf: "1.5", cjjd: "4.2", zcj: "92" }),
      ],
      total: 4,
    }),
  );

  assert.equal(gradeNature(parsed.grades[0]), "required");
  assert.equal(gradeNature(parsed.grades[1]), "required");
  assert.equal(gradeNature(parsed.grades[2]), "elective");
  assert.equal(gradeNature(parsed.grades[3]), "elective");

  const requiredSummary = summarizeGradeData(filterGradesByNature(parsed.grades, "required"));
  const electiveSummary = summarizeGradeData(filterGradesByNature(parsed.grades, "elective"));
  assert.equal(requiredSummary.courseCount, 2);
  assert.equal(formatGradeGpa(requiredSummary.cumulative.gpa), "3.700");
  assert.equal(electiveSummary.courseCount, 2);
  assert.equal(formatGradeGpa(electiveSummary.cumulative.gpa), "4.400");
});

test("estimates score and GPA from split scores when main score is hidden or pending evaluation", () => {
  assert.equal(isHiddenGradeScore(""), true);
  assert.equal(isHiddenGradeScore("未评教"), true);
  assert.equal(isHiddenGradeScore("***"), true);
  assert.equal(isHiddenGradeScore("88"), false);

  const parsed = parseGradeResponse(
    JSON.stringify({
      rows: [
        // Case 1: Main score masked ("未评教") even with placeholder cjjd="0", detail splits complete (20% + 20% + 60% = 100%)
        // 96*0.2 + 95*0.2 + 80*0.6 = 19.2 + 19 + 48 = 86.2 -> 86 -> GPA 3.6
        row({
          cjdm: "U1",
          kcmc: "现代通信网",
          zcj: "未评教",
          cjjd: "0",
          xf: "2.0",
          cj1: "96",
          bl1: "20",
          cj2: "95",
          bl2: "20",
          cj4: "80",
          bl4: "60",
        }),
        // Case 2: Recovered from review-application endpoint (has zcj, no cjjd)
        row({
          cjdm: "U2",
          kcmc: "数字图像处理",
          zcj: "92",
          cjjd: "",
          xf: "3.0",
          _scoreSource: "apply",
          cj1: "95",
          bl1: "30",
          cj4: "91",
          bl4: "70",
        }),
        // Case 3: Partial splits only (30% usual score recorded, final missing) -> must NOT fabricate total score
        row({
          cjdm: "U3",
          kcmc: "编译原理",
          zcj: "",
          cjjd: "",
          xf: "3.0",
          cj1: "90",
          bl1: "30",
        }),
      ],
      total: 3,
    }),
  );

  const [estimatedCourse, applyCourse, partialCourse] = parsed.grades;
  assert.equal(estimatedCourse.score, "86");
  assert.equal(estimatedCourse.scoreSource, "estimated");
  assert.equal(estimatedCourse.gpa, 3.6);
  assert.equal(estimatedCourse.gpaEstimated, true);

  assert.equal(applyCourse.score, "92");
  assert.equal(applyCourse.scoreSource, "apply");
  assert.equal(applyCourse.gpa, 4.2);
  assert.equal(applyCourse.gpaEstimated, true);

  assert.equal(partialCourse.score, "");
  assert.equal(partialCourse.scoreSource, "");
  assert.equal(partialCourse.gpa, null);
  assert.equal(partialCourse.gpaEstimated, false);

  // Survives cache reload via normalizeGrades
  const reloaded = normalizeGrades(JSON.parse(JSON.stringify(parsed.grades)));
  assert.equal(reloaded[0].scoreSource, "estimated");
  assert.equal(reloaded[0].gpaEstimated, true);
  assert.equal(reloaded[1].scoreSource, "apply");
  assert.equal(reloaded[1].gpaEstimated, true);

  // Weighted GPA includes U1 (3.6 * 2) and U2 (4.2 * 3) = (7.2 + 12.6) / 5 = 3.96
  const summary = summarizeGradeData(reloaded);
  assert.equal(summary.cumulative.includedCount, 2);
  assert.equal(formatGradeGpa(summary.cumulative.gpa), "3.960");

  // Helper edge cases
  assert.equal(estimateScoreFromSplits([{ score: "90", ratio: 30 }]), null);
  assert.equal(estimateGpaFromScore("55"), 0);
  assert.equal(estimateGpaFromScore("优秀"), 4.5);
  assert.equal(estimateGpaFromScore("通过"), null);
});

test("Phase 2: searchGrades, credit categories, GPA trend, and calculators", () => {
  const grades = normalizeGrades([
    row({
      cjdm: "G1",
      kcmc: "现代天文学导论",
      xf: "1.5",
      zcj: "91",
      cjjd: "4.1",
      xnxqdm: "202401",
      xdfsmc: "选修",
      kcdlmc: "通识教育",
      kcflmc: "自然科学与工程技术",
    }),
    row({
      cjdm: "G2",
      kcmc: "中国传统文化概论",
      xf: "2.0",
      zcj: "93",
      cjjd: "4.3",
      xnxqdm: "202501",
      xdfsmc: "选修",
      kcdlmc: "通识教育",
      kcflmc: "人文社会科学",
    }),
    row({
      cjdm: "G3",
      kcmc: "信号与系统",
      xf: "4.0",
      zcj: "88",
      cjjd: "3.8",
      xnxqdm: "202501",
      xdfsmc: "必修",
      kcdlmc: "学科基础",
      kcflmc: "学科基础",
    }),
    row({
      cjdm: "G4",
      kcmc: "高等数学（挂科）",
      xf: "5.0",
      zcj: "45",
      cjjd: "0",
      xnxqdm: "202401",
      xdfsmc: "必修",
      kcdlmc: "学科基础",
      kcflmc: "公共基础",
    }),
  ]);

  // Cross-semester search & category filter
  assert.equal(searchGrades(grades, "天文").length, 1);
  assert.equal(
    searchGrades(grades, "", {
      categoryDimension: "courseType",
      categoryValue: "人文社会科学",
    }).length,
    1,
  );

  // Credits breakdown excludes failed (G4) and supports both dimensions
  const byType = summarizeCreditsByCategory(grades, "courseType");
  assert.equal(byType.totalCredits, 7.5);
  assert.deepEqual(
    byType.items.map((item) => item.label),
    ["学科基础", "人文社会科学", "自然科学与工程技术"],
  );
  const byCat = summarizeCreditsByCategory(grades, "courseCategory");
  assert.equal(byCat.totalCredits, 7.5);
  assert.equal(byCat.items[0].label, "学科基础");
  assert.equal(byCat.items[1].label, "通识教育");
  assert.equal(byCat.items[1].credits, 3.5);

  // Chronological GPA trend
  const trendAll = buildSemesterGpaTrend(grades, "all");
  assert.deepEqual(
    trendAll.map((item) => item.label),
    ["2024秋", "2025秋"],
  );
  const trendReq = buildSemesterGpaTrend(grades, "required");
  assert.equal(trendReq.length, 2);
  assert.equal(trendReq[0].gpa, 0);
  assert.equal(trendReq[1].gpa, 3.8);

  // Calculators
  const finalNeed = calculateFinalExamNeed({
    usualScore: 88,
    usualRatio: 40,
    targetScore: 85,
  });
  assert.equal(finalNeed.status, "reachable");
  assert.equal(finalNeed.neededScore, 83);
  assert.equal(
    calculateFinalExamNeed({ usualScore: 98, usualRatio: 90, targetScore: 60 }).status,
    "safe",
  );
  assert.equal(
    calculateFinalExamNeed({ usualScore: 40, usualRatio: 50, targetScore: 95 }).status,
    "impossible",
  );

  const gpaNeed = calculateTargetGpaNeed({
    currentCredits: 100,
    currentGpa: 3.8,
    nextCredits: 20,
    targetGpa: 3.9,
  });
  assert.equal(gpaNeed.status, "reachable");
  assert.equal(gpaNeed.requiredGpa, 4.4);

  const sim = simulateGpaWithCourses({
    currentCredits: 100,
    currentGpa: 3.8,
    courses: [
      { credits: 10, score: 92 }, // GPA 4.2
      { credits: 10, score: 88 }, // GPA 3.8
    ],
  });
  assert.equal(sim.addedCredits, 20);
  assert.equal(sim.newGpa, 3.833);
  assert.equal(sim.delta, 0.033);

  const simWithBlank = simulateGpaWithCourses({
    currentCredits: 100,
    currentGpa: 3.8,
    courses: [
      { credits: 3, score: "" },
      { credits: "", score: 90 },
      { credits: 10, score: 90 }, // GPA 4.0
    ],
  });
  assert.equal(simWithBlank.addedCredits, 10);
  assert.equal(simWithBlank.newGpa, 3.818);
});

test("separates major and minor grades by jhlxdm/jhlxmc/xdfsmc, survives cache reload, and computes track GPAs", () => {
  const grades = normalizeGrades([
    row({ cjdm: "M1", kcmc: "数字图像处理", jhlxdm: "01", jhlxmc: "主修", xf: "3.0", cjjd: "4.0", zcj: "90" }),
    row({ cjdm: "M2", kcmc: "信号与系统", xf: "3.0", cjjd: "3.0", zcj: "80" }),
    row({ cjdm: "N1", kcmc: "微观经济学", jhlxdm: "02", jhlxmc: "辅修专业", xf: "3.0", cjjd: "4.4", zcj: "94" }),
    row({ cjdm: "N2", kcmc: "金融市场学", xdfsmc: "辅修", xf: "2.0", cjjd: "3.9", zcj: "89" }),
  ]);

  assert.equal(hasMinorGrades(grades), true);
  assert.equal(gradeProgramTrack(grades[0]), "major");
  assert.equal(gradeProgramTrack(grades[1]), "major");
  assert.equal(gradeProgramTrack(grades[2]), "minor");
  assert.equal(gradeProgramTrack(grades[3]), "minor");

  // Reloading cached normalized objects preserves programTrack
  const reloaded = normalizeGrades(JSON.parse(JSON.stringify(grades)));
  assert.equal(hasMinorGrades(reloaded), true);
  assert.equal(filterGradesByTrack(reloaded, "major").length, 2);
  assert.equal(filterGradesByTrack(reloaded, "minor").length, 2);

  // Separate weighted GPAs
  const majorSummary = summarizeGradeData(filterGradesByTrack(reloaded, "major"));
  const minorSummary = summarizeGradeData(filterGradesByTrack(reloaded, "minor"));
  assert.equal(formatGradeGpa(majorSummary.cumulative.gpa), "3.500");
  assert.equal(formatGradeGpa(minorSummary.cumulative.gpa), "4.200");

  // Students without minor grades have hasMinorGrades === false
  assert.equal(hasMinorGrades(filterGradesByTrack(reloaded, "major")), false);
});

test("official scores override uncertain already-weighted splits, including on reload", () => {
  const parts = { cj1: "19", bl1: "20", cj2: "16", bl2: "20", cj4: "80", bl4: "60" };
  const [official, blocked] = normalizeGrades([
    row({ ...parts, cjdm: "a", zcj: "83", cjjd: "3.3", scoreSource: "estimated" }),
    row({ ...parts, cjdm: "b", zcj: "***", cjjd: "0" }),
  ]);
  assert.equal(official.score, "83");
  assert.equal(official.scoreSource, "");
  assert.equal(official.gpa, 3.3);
  assert.equal(blocked.gpa, null);
  assert.equal(blocked.score, "***");
  const [legacy] = normalizeGrades([{ ...blocked, score: "55", scoreSource: "estimated", gpa: 0, gpaEstimated: true }]);
  assert.equal(legacy.score, "");
  assert.equal(legacy.gpa, null);
  assert.equal(legacy.gpaEstimated, false);
});

test("ambiguous, missing and invalid weights cannot produce a reference score", () => {
  const calc = (a, b, x, y) => estimateScoreFromSplits([{ score: a, ratio: x }, { score: b, ratio: y }]);
  assert.equal(calc(30, 85, 0.3, 0.7), null);
  assert.equal(calc(91, 90, 30, 69), null);
  assert.equal(calc(101, 90, 30, 70), null);
  assert.equal(calc(85, 90, null, 100), null);
  assert.equal(calc(90, 80, 0.3, 0.7), "83");
});

test("only failed detail requests reuse matching history, never its total or GPA", () => {
  const base = row({ cjdm: "unique", kcbh: "course" });
  const old = normalizeGrades([{ ...base, cj4: "92", bl4: "100" }]);
  const failed = parseGradeResponse(JSON.stringify({ rows: [{ ...base, cjjd: "4.0" }], detailsAvailable: false }));
  assert.equal(failed.detailsAvailable, false);
  const [hit] = recoverGradeDetails(failed.grades, old);
  assert.deepEqual(hit.splits, old[0].splits);
  assert.equal(hit.gpa, 4);
  assert.equal(normalizeGrades([hit])[0].splitsFromCache, true);
  for (const change of [{ zcj: "89" }, { cjdm: "" }, { kcbh: "other" }, { xnxqdm: "202502" }, { jhlxdm: "02" }, { ksxzmc: "补考" }]) {
    const [miss] = recoverGradeDetails(normalizeGrades([{ ...base, ...change }]), old);
    assert.equal(miss.splits.length, 0);
  }
  assert.equal(recoverGradeDetails(failed.grades, [...old, ...old])[0].splits.length, 0);
  const fresh = parseGradeResponse(JSON.stringify({ rows: [{ ...base, cj4: "91", bl4: "100" }] }));
  assert.equal(fresh.detailsAvailable, true);
  assert.equal(recoverGradeDetails(fresh.grades, old)[0].splits[0].score, "91");
});

test("培养计划与课程性质独立，旧缓存与备注不会覆盖教务归属",()=>{
  const cases=[
    [{jhlxdm:"01",xdfsmc:"选修",bz:"辅修",programTrack:"minor"},"major","elective"],
    [{jhlxdm:"02",xdfsmc:"必修"},"minor","required"],
    [{jhlxmc:"主修",xdfsmc:"初修",kcflmc:"专业选修"},"major","elective"],
    [{jhlxmc:"辅修",xdfsmc:"重修",kcxzmc:"限选"},"minor","elective"],
    [{xdfsmc:"初修",kcdlmc:"辅修选修课",programTrack:"minor"},"major","elective"]
  ];
  for (const [data,track,nature] of cases){
    const [grade]=normalizeGrades(normalizeGrades([row(data)]));
    assert.equal(gradeProgramTrack(grade),track);
    assert.equal(gradeNature(grade),nature);
  }
});
