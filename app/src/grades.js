const GRADE_FIELDS = {
  course: ["kcmc", "course"],
  courseCode: ["kcbh", "kcdm", "courseCode"],
  score: ["zcj", "score"],
  gpa: ["cjjd", "gpaText", "gpa"],
  credit: ["xf", "creditText", "credit"],
  hours: ["zxs", "hours"],
  termCode: ["xnxqdm", "termCode"],
  termName: ["xnxqmc", "termName"],
  studyMode: ["xdfsmc", "studyMode"],
  planCode: ["jhlxdm", "planCode"],
  planName: ["jhlxmc", "planName"],
  courseCategory: ["kcdlmc", "courseCategory"],
  courseType: ["kcflmc", "courseType"],
  assessmentType: ["ksxzmc", "assessmentType"],
  gradeMethod: ["cjfsmc", "gradeMethod"],
  effective: ["isactive", "effective"],
  scoreCode: ["cjdm", "scoreCode"],
  scoreNote: ["cjbzmc", "scoreNote"],
  note: ["bz", "note"],
  teacher: ["lcjteaxm", "teacher"],
  publishedAt: ["cjsj", "publishedAt"],
};

const SPLIT_SPECS = [
  { key: "usual", label: "平时", scoreField: "cj1", ratioField: "bl1" },
  { key: "lab", label: "实验", scoreField: "cj2", ratioField: "bl2" },
  { key: "mid", label: "期中", scoreField: "cj3", ratioField: "bl3" },
  { key: "final", label: "期末卷面", scoreField: "cj4", ratioField: "bl4" },
];

function normalizeGradeSplits(record) {
  if (Array.isArray(record?.splits)) {
    const cleaned = [];
    for (const item of record.splits) {
      if (!item || typeof item !== "object") continue;
      const key = cleanGradeText(item.key);
      const label = cleanGradeText(item.label);
      const score = cleanGradeText(item.score);
      if (!key || !label || !score) continue;
      const ratioNum = gradeNumber(String(item.ratio??"").replace(/[%％]/g,""));
      cleaned.push({
        key,
        label,
        score,
        ...(item.percentUnit || /[%％]/.test(item.ratio) ? {percentUnit:true}:{}),
        ratio: Number.isFinite(ratioNum) && ratioNum > 0 ? ratioNum : null,
      });
    }
    if (cleaned.length) return cleaned;
  }

  const lowerCaseRecord = Object.fromEntries(
    Object.entries(record || {}).map(([key, value]) => [key.toLowerCase(), value]),
  );
  const splits = [];
  for (const spec of SPLIT_SPECS) {
    const rawScore = record?.[spec.scoreField] ?? lowerCaseRecord[spec.scoreField];
    const score = cleanGradeText(rawScore);
    if (isHiddenGradeScore(score)) continue;
    const rawRatio = record?.[spec.ratioField] ?? lowerCaseRecord[spec.ratioField];
    const ratioNum = gradeNumber(String(rawRatio ?? "").replace(/[%％]/g, ""));
    // The school sometimes pads unused components with an explicit 0/0.
    if (ratioNum===0 && gradeNumber(score)===0) continue;
    splits.push({
      key: spec.key,
      ...(/[%％]/.test(rawRatio) ? {percentUnit:true}:{}),
      label: spec.label,
      score,
      ratio: Number.isFinite(ratioNum) && ratioNum > 0 ? ratioNum : null,
    });
  }
  return splits;
}

export function isHiddenGradeScore(value) {
  const text = cleanGradeText(value);
  if (!text || /^(null|undefined)$/i.test(text)) return true;
  if (text === "-" || text === "--" || text === "—" || /^\*+$/.test(text)) {
    return true;
  }
  return /评教|评价|隐藏|待定|未录入|未出成绩|未公开|未公布|未发布|撤销|作废|待公布|待审核|未注册/.test(text);
}

export function estimateScoreFromSplits(splits) {
  if (!Array.isArray(splits) || !splits.length) return null;
  const weightedItems = splits.filter(
    (item) => Number.isFinite(item?.ratio) && item.ratio > 0,
  );
  if (weightedItems.length !== splits.length) return null;
  let ratioSum = 0;
  let weightedSum = 0;
  for (const item of weightedItems) {
    const num = gradeNumber(item.score);
    if (!Number.isFinite(num) || num < 0 || num > 100) return null;
    ratioSum += item.ratio;
    weightedSum += num * item.ratio;
  }
  const isPercentScale = Math.abs(ratioSum - 100) < 0.000001;
  const isDecimalScale = !weightedItems.some(item=>item.percentUnit) && Math.abs(ratioSum - 1) < 0.000001;
  if (!isPercentScale && !isDecimalScale) return null;
  // A score inside its points budget may already be weighted. The two
  // interpretations are indistinguishable without an official total.
  for (const item of weightedItems) {
    const score = gradeNumber(item.score);
    if (item.ratio < ratioSum && score > 0 && score <= 100 * item.ratio / ratioSum) return null;
  }
  const computed = Math.round(weightedSum / ratioSum);
  return String(computed);
}

export function estimateGpaFromScore(score) {
  if (isHiddenGradeScore(score)) return null;
  const text = cleanGradeText(score);
  const num = gradeNumber(text);
  if (Number.isFinite(num)) {
    if (num < 60) return 0;
    return Math.min(5, Math.round(((num - 50) / 10) * 100) / 100);
  }
  if (/^(?:优秀|优)$/.test(text)) return 4.5;
  if (/^(?:良好|良)$/.test(text)) return 3.5;
  if (/^(?:中等|中)$/.test(text)) return 2.5;
  if (/^(?:及格)$/.test(text)) return 1.5;
  if (/^(?:不及格|缺考|作弊)$/.test(text)) return 0;
  return null;
}

function cleanGradeText(value) {
  if (value == null) return "";
  if (Array.isArray(value)) {
    return value.map(cleanGradeText).filter(Boolean).join("、");
  }
  return String(value).replace(/\s+/g, " ").trim();
}

function gradeField(record, aliases) {
  const lowerCaseRecord = Object.fromEntries(
    Object.entries(record).map(([key, value]) => [key.toLowerCase(), value]),
  );
  for (const alias of aliases) {
    const value = record[alias] ?? lowerCaseRecord[alias.toLowerCase()];
    const text = cleanGradeText(value);
    if (text) return text;
  }
  return "";
}

function gradeNumber(value) {
  const text = cleanGradeText(value)
    .replace(/[０-９]/g, (digit) =>
      String.fromCharCode(digit.charCodeAt(0) - 0xfee0),
    )
    .replace(/．/g, ".")
    .replace(/－/g, "-")
    .replace(/[，,\s]/g, "");
  if (!text || text === "-" || text === "—") return null;
  if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(text)) return null;
  const number = Number(text);
  return Number.isFinite(number) ? number : null;
}

function normalizedTermCode(value) {
  const text = cleanGradeText(value);
  return /^\d{6}$/.test(text) ? text : "";
}

function termNameFromCode(code) {
  if (!/^\d{6}$/.test(code)) return "";
  const year = Number(code.slice(0, 4));
  const term = code.slice(4);
  const labels = { "01": "第一学期", "02": "第二学期", "03": "第三学期" };
  return `${year}-${year + 1} 学年 ${labels[term] || `第${term}学期`}`;
}

function termLabelFromCode(code, termName) {
  const name = cleanGradeText(termName);
  const named = name.match(/第[一二三四五六七八九十\d]+学期/);
  if (named) return named[0];
  if (code.endsWith("01")) return "第一学期";
  if (code.endsWith("02")) return "第二学期";
  if (code.endsWith("03")) return "第三学期";
  return "学期";
}

function termSortKey(code, termName) {
  if (/^\d{6}$/.test(code)) return Number(code);
  const text = cleanGradeText(termName);
  const years = text.match(/\d{4}/g) || [];
  const year = Number(years[0]) || 0;
  const term = /第三学期|第3学期/.test(text)
    ? "03"
    : /第二学期|第2学期/.test(text)
      ? "02"
      : /第一学期|第1学期/.test(text)
        ? "01"
        : "00";
  return Number(`${year}${term}`);
}

function normalizeGrade(record) {
  if (!record || typeof record !== "object" || Array.isArray(record)) return null;
  const course = gradeField(record, GRADE_FIELDS.course);
  if (!course) return null;

  const termCode = normalizedTermCode(gradeField(record, GRADE_FIELDS.termCode));
  const savedTermName = gradeField(record, GRADE_FIELDS.termName);
  const termName = savedTermName || termNameFromCode(termCode) || "学期未标注";
  const rawSplits = normalizeGradeSplits(record);
  const splits = rawSplits.filter(item=>!gradeOutOfRange(item.score));
  const missingComponent = SPLIT_SPECS.some(({scoreField,ratioField})=>
    gradeNumber(String(record[ratioField]??"").replace(/[%％]/g,""))>0 &&
    isHiddenGradeScore(record[scoreField]));
  const malformedSplit = splits.length !== rawSplits.length ||
    [record.bl1,record.bl2,record.bl3,record.bl4,...(Array.isArray(record.splits)?record.splits.map(x=>x?.ratio):[])]
      .some(value=>gradeOutOfRange(String(value??"").replace(/[%％]/g,""))) ||
    splits.some(item=>item.ratio>100) ||
    splits.reduce((sum,item)=>sum+(item.ratio||0),0)>100.000001;
  const invalidSplit = missingComponent || malformedSplit;
  if(invalidSplit) for(const item of splits)item.ratio=null;
  const official = cleanGradeText(record.zcj);
  const hasOfficial = !isHiddenGradeScore(official);
  const incomingSource = hasOfficial
    ? (record._scoreSource === "apply" ? "apply" : "")
    : cleanGradeText(record._scoreSource ?? record.scoreSource);
  // Revalidate estimates written by older versions when loading the cache.
  const rawScore = incomingSource === "estimated" ? "" : gradeField(record, GRADE_FIELDS.score);
  const rawScoreHidden = isHiddenGradeScore(rawScore);
  const badScore = gradeOutOfRange(rawScore);
  const blocked = gradeBlocked(record) || ["pending","revoked"].includes(record.gradeStatus);
  let score = badScore || blocked ? "" : rawScore;
  let scoreSource = incomingSource === "estimated" ? "" : incomingSource;
  if ((!record.gradeIssue || record.gradeIssue==="missing-detail") && !blocked && !invalidSplit && rawScoreHidden && !record.splitsFromCache && !record.restricted && !/未公布|待公布|待审核|作废|撤销/.test(rawScore)) {
    const estimatedScore = estimateScoreFromSplits(splits);
    if (estimatedScore != null) {
      score = estimatedScore;
      scoreSource = "estimated";
    }
  }

  let gpaText = rawScoreHidden ? "" : gradeField(record, GRADE_FIELDS.gpa);
  let gpa = gradeNumber(gpaText);
  const badGpa = gpaText && (gpa===null || gpa<0 || gpa>5);
  if (badScore || badGpa || blocked) { gpa=null; gpaText=""; }
  let gpaEstimated = !rawScoreHidden && !hasOfficial && Boolean(record.gpaEstimated);
  if (
    !badScore && !badGpa && !blocked && gpa == null &&
    (scoreSource === "apply" || scoreSource === "estimated") &&
    !isHiddenGradeScore(score)
  ) {
    const retake = /补考|重修/.test(["assessmentType","studyMode","scoreNote"].map(k=>gradeField(record,GRADE_FIELDS[k])).join(" "));
    const rawGpa = estimateGpaFromScore(score);
    const derivedGpa = retake && rawGpa > 0 ? 1 : rawGpa;
    if (Number.isFinite(derivedGpa)) {
      gpa = derivedGpa;
      gpaText = Number.isInteger(Math.round(derivedGpa * 100) / 10)
        ? derivedGpa.toFixed(1)
        : derivedGpa.toFixed(2);
      gpaEstimated = true;
    }
  }
  const creditText = gradeField(record, GRADE_FIELDS.credit);
  const planCode = gradeField(record, GRADE_FIELDS.planCode);
  const planName = gradeField(record, GRADE_FIELDS.planName);
  const studyMode = gradeField(record, GRADE_FIELDS.studyMode);
  const courseCategory = gradeField(record, GRADE_FIELDS.courseCategory);
  const courseType = gradeField(record, GRADE_FIELDS.courseType);
  const scoreNote = gradeField(record, GRADE_FIELDS.scoreNote);
  const note = gradeField(record, GRADE_FIELDS.note);
  const natureName = gradeField(record, ["kcxzmc","natureName"]);
  const programTrack = gradeProgramTrack({planCode,planName,studyMode});

  return {
    course,
    courseCode: gradeField(record, GRADE_FIELDS.courseCode),
    score,
    scoreSource,
    ...(record.restricted || blocked ? {restricted:true} : {}),
    ...(missingComponent && !malformedSplit && !badScore && !badGpa && !record.gradeIssue ? {incompleteParts:true} : {}),
    ...(badScore || badGpa || invalidSplit ? {gradeIssue:"invalid"} :
      record.gradeIssue ? {gradeIssue:record.gradeIssue} : {}),
    ...(record.unverifiedAttempt ? {unverifiedAttempt:true} : {}),
    ...(record.detailOnly ? {detailOnly:true} : {}),
    ...(record.matchedCachedScore && record.scoreFromCache ? {matchedCachedScore:true} : {}),
    ...(record.scoreFromCache ? {scoreFromCache:true} : {}),
    gradeStatus: record.gradeStatus==="revoked" || /撤销|取消成绩|作废/.test(scoreNote+note+rawScore+cleanGradeText(record.cjshztmc)) ? "revoked"
      : blocked || record.gradeStatus==="pending" ? "pending"
      : record.scoreFromCache ? "cached"
      : !isHiddenGradeScore(score) ? scoreSource === "estimated" ? "estimated" : "available"
      : record.gradeStatus==="evaluation" || /评教|教学评价/.test(rawScore+scoreNote) ? "evaluation"
      : /未公布|待公布|未发布|待审核/.test(rawScore+scoreNote) ? "pending"
      : rawScore && !/^[-—]+$/.test(rawScore) ? "restricted" : "missing",
    gpaText,
    gpa,
    gpaEstimated,
    creditText,
    credit: gradeNumber(creditText),
    hours: gradeField(record, GRADE_FIELDS.hours),
    termCode,
    termName,
    termLabel: termLabelFromCode(termCode, termName),
    termSortKey: termSortKey(termCode, termName),
    studyMode,
    natureName,
    planCode,
    planName,
    programTrack,
    courseCategory,
    courseType,
    assessmentType: gradeField(record, GRADE_FIELDS.assessmentType),
    gradeMethod: gradeField(record, GRADE_FIELDS.gradeMethod),
    effective: gradeField(record, GRADE_FIELDS.effective),
    scoreCode: gradeField(record, GRADE_FIELDS.scoreCode),
    scoreNote,
    note,
    teacher: gradeField(record, GRADE_FIELDS.teacher),
    publishedAt: gradeField(record, GRADE_FIELDS.publishedAt),
    splits,
    ...(record.splitsFromCache ? { splitsFromCache: true } : {}),
  };
}

function gradeDedupeKey(grade) {
  const track = gradeProgramTrack(grade);
  if (grade.scoreCode) {
    return [
      track,
      "code",
      grade.scoreCode,
      grade.termCode || grade.termName,
      grade.courseCode,
      grade.course,
      grade.assessmentType,
      grade.studyMode,
      grade.effective,
    ].join("|");
  }
  return [
    track,
    grade.termCode || grade.termName,
    grade.courseCode,
    grade.course,
    grade.score,
    grade.gpaText,
    grade.creditText,
    grade.assessmentType,
    grade.studyMode,
    grade.effective,
  ].join("|");
}

export function normalizeGrades(records) {
  const seen = new Set();
  const normalized = [];
  for (const record of records || []) {
    const grade = normalizeGrade(record);
    if (!grade) continue;
    const key = gradeDedupeKey(grade);
    if (seen.has(key)) continue;
    seen.add(key);
    normalized.push(grade);
  }
  return normalized;
}

export function recoverGradeDetails(current, previous) {
  const saved = new Map();
  for (const grade of previous) {
    if (!grade.scoreCode || !grade.termCode || !grade.splits?.length) continue;
    if (grade.scoreSource === "estimated" || isHiddenGradeScore(grade.score)) continue;
    const key = gradeDedupeKey(grade);
    saved.set(key, saved.has(key) ? null : grade);
  }
  return current.map(grade => {
    if ((grade.gradeIssue && grade.gradeIssue!=="missing-detail") || grade.restricted || (!grade.scoreFromCache && !isGradeEffective(grade)) || grade.splits.length || !grade.scoreCode || grade.scoreSource === "estimated") return grade;
    const old = saved.get(gradeDedupeKey(grade));
    if (!old || old.score !== grade.score) return grade;
    if (grade.publishedAt && old.publishedAt && grade.publishedAt !== old.publishedAt) return grade;
    return { ...grade, splits: old.splits.map(part => ({ ...part })), splitsFromCache: true };
  });
}

function isRetakeOrMakeup(grade) {
  const combined = `${grade?.assessmentType || ""} ${grade?.studyMode || ""} ${grade?.scoreNote || ""} ${grade?.note || ""}`;
  return /补考|重修|缓考/.test(combined);
}

function isRetake(grade) {
  const combined = `${grade?.assessmentType || ""} ${grade?.studyMode || ""} ${grade?.scoreNote || ""} ${grade?.note || ""}`;
  return /重修/.test(combined);
}

function pickPreferredGradeEntry(entries, preferPredicate) {
  let best = entries[0];
  for (const candidate of entries.slice(1)) {
    const bestGpa = Number.isFinite(best.grade.gpa) ? best.grade.gpa : -1;
    const candGpa = Number.isFinite(candidate.grade.gpa)
      ? candidate.grade.gpa
      : -1;
    if (candGpa > bestGpa) {
      best = candidate;
      continue;
    }
    if (candGpa === bestGpa) {
      const bestTerm = Number(best.grade.termSortKey) || 0;
      const candTerm = Number(candidate.grade.termSortKey) || 0;
      if (
        candTerm > bestTerm ||
        (candTerm === bestTerm &&
          preferPredicate(candidate.grade) &&
          !preferPredicate(best.grade))
      ) {
        best = candidate;
      }
    }
  }
  return best;
}

function selectActiveGradesForGpa(grades) {
  const list = grades || [];
  const supersededIndexes = new Set();
  const byTermCourse = new Map();
  list.forEach((grade, index) => {
    if (!isGradeEffective(grade)) return;
    const key = `${gradeProgramTrack(grade)}::${grade.termCode || grade.termName}::${grade.courseCode || grade.course}`;
    if (!byTermCourse.has(key)) byTermCourse.set(key, []);
    byTermCourse.get(key).push({ grade, index });
  });
  for (const entries of byTermCourse.values()) {
    if (entries.length < 2) continue;
    if (!entries.some((entry) => isRetakeOrMakeup(entry.grade))) continue;
    const best = pickPreferredGradeEntry(entries, isRetakeOrMakeup);
    for (const entry of entries) {
      if (entry.index !== best.index) supersededIndexes.add(entry.index);
    }
  }

  // Cross-term retakes ("重修") supersede earlier attempts of the same course & credit
  // without merging normal multi-term courses such as 大学体育.
  const byCourseCredit = new Map();
  list.forEach((grade, index) => {
    if (supersededIndexes.has(index) || !isGradeEffective(grade)) return;
    const creditKey = Number.isFinite(grade.credit) ? String(grade.credit) : "";
    const key = `${gradeProgramTrack(grade)}::${grade.courseCode || grade.course}::${creditKey}`;
    if (!byCourseCredit.has(key)) byCourseCredit.set(key, []);
    byCourseCredit.get(key).push({ grade, index });
  });
  for (const entries of byCourseCredit.values()) {
    if (entries.length < 2) continue;
    if (!entries.some((entry) => isRetake(entry.grade))) continue;
    const best = pickPreferredGradeEntry(entries, isRetake);
    for (const entry of entries) {
      if (entry.index !== best.index) supersededIndexes.add(entry.index);
    }
  }
  return { list, supersededIndexes };
}

export function isGradeEffective(grade) {
  const flag = cleanGradeText(grade?.effective).toLowerCase();
  return !grade?.restricted && !grade?.unverifiedAttempt && grade?.scoreSource !== "estimated" && !grade?.scoreFromCache && grade?.gradeStatus !== "revoked" && flag !== "0" && flag !== "false" && flag !== "否";
}

export function gradesTowardGpa(grade) {
  return (
    isGradeEffective(grade) &&
    Number.isFinite(grade?.gpa) &&
    Number.isFinite(grade?.credit) &&
    grade.credit > 0 &&
    grade.gpa >= 0 && grade.gpa <= 5
  );
}

export function calculateWeightedGpa(grades) {
  let weightedPoints = 0;
  let credits = 0;
  let includedCount = 0;
  const { list, supersededIndexes } = selectActiveGradesForGpa(grades);

  list.forEach((grade, index) => {
    if (supersededIndexes.has(index) || !gradesTowardGpa(grade)) return;
    weightedPoints += grade.gpa * grade.credit;
    credits += grade.credit;
    includedCount += 1;
  });

  return {
    gpa: credits > 0 ? weightedPoints / credits : null,
    credits,
    includedCount,
    excludedCount: list.length - includedCount,
  };
}

function positiveCreditTotal(grades) {
  const { list, supersededIndexes } = selectActiveGradesForGpa(grades);
  return list.reduce(
    (sum, grade, index) =>
      sum +
      (!supersededIndexes.has(index) &&
      isGradeEffective(grade) &&
      Number.isFinite(grade?.credit) &&
      grade.credit > 0
        ? grade.credit
        : 0),
    0,
  );
}

export function groupGradesBySemester(grades) {
  const groups = new Map();
  for (const grade of grades || []) {
    const key = grade.termCode || grade.termName || "未标注学期";
    if (!groups.has(key)) {
      groups.set(key, {
        key,
        code: grade.termCode || "",
        name: grade.termName || "学期未标注",
        label: grade.termLabel || "学期",
        sortKey: Number(grade.termSortKey) || 0,
        grades: [],
      });
    }
    groups.get(key).grades.push(grade);
  }

  return [...groups.values()]
    .sort((left, right) => {
      if (left.sortKey !== right.sortKey) return right.sortKey - left.sortKey;
      return right.name.localeCompare(left.name, "zh-CN");
    })
    .map((group) => ({
      ...group,
      ...calculateWeightedGpa(group.grades),
      courseCount: group.grades.length,
      totalCredits: positiveCreditTotal(group.grades),
    }));
}

export function gradeProgramTrack(grade) {
  // Never infer enrollment from course names, comments or cached derived flags.
  const plan = cleanGradeText(grade?.planName);
  if (/主修/.test(plan)) return "major";
  if (/辅修/.test(plan)) return "minor";
  const code = cleanGradeText(grade?.planCode);
  if (code === "01" || code === "1") return "major";
  if (code === "02" || code === "2") return "minor";
  return /^辅修(专业)?$/.test(cleanGradeText(grade?.studyMode)) ? "minor" : "major";
}

export function hasMinorGrades(grades) {
  return Array.isArray(grades) && grades.some((item) => gradeProgramTrack(item) === "minor");
}

export function filterGradesByTrack(grades, track = "all") {
  const list = Array.isArray(grades) ? grades : [];
  if (track !== "major" && track !== "minor") return list;
  return list.filter((item) => gradeProgramTrack(item) === track);
}

export function gradeNature(grade) {
  for (const field of [grade?.natureName, grade?.studyMode, grade?.courseType, grade?.courseCategory]) {
    const value = cleanGradeText(field);
    if (/必修/.test(value)) return "required";
    if (/选修|任选|限选|公选|专选/.test(value)) return "elective";
  }
  return "other";
}

export function filterGradesByNature(grades, mode = "all") {
  const list = Array.isArray(grades) ? grades : [];
  if (mode !== "required" && mode !== "elective") return list;
  return list.filter((item) => gradeNature(item) === mode);
}

export function summarizeGradeData(grades) {
  const semesters = groupGradesBySemester(grades);
  const list = grades || [];
  const detailCount = list.filter(
    (item) => Array.isArray(item?.splits) && item.splits.length > 0,
  ).length;
  return {
    semesters,
    semesterCount: semesters.length,
    courseCount: list.length,
    detailCount,
    cumulative: calculateWeightedGpa(grades),
  };
}

function gradeIdentityText(value) {
  return cleanGradeText(value).normalize("NFKC").replace(/\s+/g, "");
}

function indexAttempts(rows, keyOf) {
  const index = new Map();
  for (const row of rows) {
    const key = keyOf(row);
    if (key) index.set(key, index.has(key) ? null : row);
  }
  return index;
}

function gradeOutOfRange(value) {
  const n=gradeNumber(value);
  return n!==null && (n<0 || n>100);
}

function gradeBlocked(r) {
  return /待审核|审核中|未审核|审核不通过|撤销|作废|未公布|未公开|待公布/.test(
    [r.zcj,r.score,r.cjbzmc,r.scoreNote,r.cjshztmc,r.bz,r.note].map(cleanGradeText).join("|"));
}

function examNature(value) {
  const text=gradeIdentityText(value);
  return /^(正常考试|正常|正考|正常考核)$/.test(text)?"正常":text;
}

function gradeConflict(a,b) {
  const different=(x,y)=>Boolean(x && y && x!==y);
  return ["xnxqdm","kcbh","kcmc"].some(k=>different(gradeIdentityText(a[k]),gradeIdentityText(b[k]))) ||
    different(examNature(a.ksxzmc),examNature(b.ksxzmc)) ||
    different(gradeIdentityText(a.jhlxdm).replace(/^0/,""),gradeIdentityText(b.jhlxdm).replace(/^0/,"")) ||
    (a.xf!=null && b.xf!=null && cleanGradeText(a.xf) && cleanGradeText(b.xf) && gradeNumber(a.xf)!==gradeNumber(b.xf));
}

function combineGradeRows(main, details) {
  for (const r of main.concat(details)) {
    r.restricted = gradeBlocked(r) || /评教/.test(cleanGradeText(r.zcj)+cleanGradeText(r.cjbzmc));
  }
  // IDs can repeat across semesters. A missing term is safe only when unique.
  const terms = new Map();
  for (const r of main.concat(details)) {
    const code=cleanGradeText(r.cjdm),term=cleanGradeText(r.xnxqdm);
    if (!code || !term) continue;
    if (!terms.has(code)) terms.set(code,new Set());
    terms.get(code).add(term);
  }
  const id = r => {
    const code=cleanGradeText(r.cjdm), known=terms.get(code);
    if (!code || !known || known.size===1) return code;
    const term=cleanGradeText(r.xnxqdm);
    return term ? JSON.stringify([term,code]) : "";
  };
  const course = r => r.xnxqdm && r.kcbh && r.kcmc
    ? [r.xnxqdm, r.kcbh, r.kcmc].map(gradeIdentityText).join("|") : "";
  const byId = indexAttempts(main, id), byCourse = indexAttempts(main, course);
  const detailIds = indexAttempts(details, id), detailCourses = indexAttempts(details, course);
  const used = new Set(), extra = [];
  for (const d of details) {
    const key = id(d), code = course(d), same=byCourse.get(code);
    if (!key && cleanGradeText(d.cjdm) && !cleanGradeText(d.xnxqdm)) continue;
    let row=byId.get(key);
    if (key && (!detailIds.get(key) || (byId.has(key) && !row))) {
      if(row)row.gradeIssue="identity-conflict";
      continue;
    }
    // A changed ID must be unique in both sources. Never steal an exact match.
    if (!row && same && detailCourses.get(code)===d && !gradeConflict(same,d) &&
        (!id(same) || !detailIds.has(id(same))) &&
        !/补考|重修|缓考/.test([same.ksxzmc,d.ksxzmc,same.xdfsmc,d.xdfsmc].join("")) &&
        (!same.cjsj || !d.cjsj || same.cjsj===d.cjsj)) row=same;
    const unavailable=d.restricted || /^(0|false|否)$/i.test(cleanGradeText(d.isactive));
    if (!row) {
      if (!key && byCourse.has(code)) continue;
      extra.push({...d,detailOnly:true,_scoreSource:"apply",
        unverifiedAttempt:unavailable || Boolean(code && byCourse.has(code) &&
          !/补考|重修|缓考/.test(d.ksxzmc||"") &&
          !(same && d.jhlxdm && same.jhlxdm && d.jhlxdm!==same.jhlxdm))});
      continue;
    }
    if (used.has(row) || gradeConflict(row,d)) {
      row.gradeIssue="identity-conflict";
      continue;
    }
    used.add(row);
    if (row.restricted || unavailable) {
      // A displayed total is not inferred while the school explicitly withholds it.
      if(unavailable && !row.restricted)row.gradeIssue="identity-conflict";
      continue;
    }
    if (gradeOutOfRange(d.zcj)) {row.gradeIssue="invalid";continue;}
    if (!isHiddenGradeScore(row.zcj) && !isHiddenGradeScore(d.zcj)
        && cleanGradeText(row.zcj) !== cleanGradeText(d.zcj)
        && (gradeNumber(row.zcj) === null || gradeNumber(row.zcj) !== gradeNumber(d.zcj))) {
      row.gradeIssue="score-conflict";
      continue;
    }
    for (const k of ["cjdm","xf","zxs","ksxzmc","xnxqmc","cjbzmc","lcjteaxm","cjsj",
      "cj1","bl1","cj2","bl2","cj3","bl3","cj4","bl4"]) {
      if (!cleanGradeText(row[k]) && cleanGradeText(d[k])) row[k] = d[k];
    }
    if (isHiddenGradeScore(row.zcj) && !isHiddenGradeScore(d.zcj)) {
      row.zcj = d.zcj;
      row.cjjd = "";
      row._scoreSource = "apply";
    }
  }
  for(const row of main) {
    if(!used.has(row) && !row.gradeIssue && !row.restricted && isHiddenGradeScore(row.zcj))
      row.gradeIssue="missing-detail";
  }
  return main.concat(extra);
}

function gradeCacheId(g) {
  return g.scoreCode && g.termCode ? [g.termCode,g.scoreCode].join("|") : "";
}

export function reconcileGrades(result, previous = []) {
  if (!result.grades.length && previous.length) throw new Error("成绩未读取完整，请重试");
  const saved = indexAttempts(previous, gradeCacheId);
  const current = indexAttempts(result.grades, gradeCacheId);
  const sameAttempt = g => [g.termCode, g.courseCode, gradeIdentityText(g.course), examNature(g.assessmentType), gradeProgramTrack(g),g.credit].join("|");
  const oldByCourse=indexAttempts(previous,sameAttempt);
  const liveByCourse=indexAttempts(result.grades,sameAttempt);
  const rows = result.grades.map(g => {
    const key = gradeCacheId(g);
    let old = saved.get(key);
    const estimated=g.scoreSource==="estimated";
    const missing=estimated || g.gradeStatus==="missing";
    // Allow a changed record ID only for an unambiguous, otherwise identical attempt.
    if (!saved.has(key) && key && !g.detailOnly && missing &&
        g.termCode && g.courseCode && g.credit>0 &&
        liveByCourse.get(sameAttempt(g))===g && !isRetakeOrMakeup(g)) {
      const candidate=oldByCourse.get(sameAttempt(g));
      if (candidate && candidate.scoreCode && !candidate.unverifiedAttempt && !candidate.restricted &&
          !isRetakeOrMakeup(candidate) && !current.has(gradeCacheId(candidate)) &&
          saved.get(gradeCacheId(candidate))===candidate) old=candidate;
    }
    if (g.detailOnly && old && (old.gradeStatus==="revoked" || /^(0|false|否)$/i.test(old.effective) || old.unverifiedAttempt)) return {...g,effective:old.effective,unverifiedAttempt:true};
    if (g.detailOnly && !result.mainComplete) {
      if (!old || current.get(key)!==g || gradeIdentityText(old.course)!==gradeIdentityText(g.course))
        return {...g,unverifiedAttempt:true};
      if (old.scoreFromCache) return {...g,unverifiedAttempt:true};
    }
    if (!old || current.get(key) !== g ||
        !isGradeEffective(estimated?{...g,scoreSource:""}:g) ||
        !isGradeEffective(old.scoreFromCache?{...old,scoreFromCache:false}:old) ||
        (g.credit!=null && old.credit!=null && g.credit!==old.credit)
        || gradeIdentityText(old.course) !== gradeIdentityText(g.course)
        || (old.assessmentType && g.assessmentType && examNature(old.assessmentType)!==examNature(g.assessmentType))
        || ["courseCode","planCode","publishedAt"].some(k => old[k] && g[k] && old[k] !== g[k])
        || /撤销|作废|取消|缺考|作弊|评教|未公开|待审核/.test(g.scoreNote + g.note + g.score)) return g;
    const next = {...g};
    if (g.detailOnly) {
      for (const field of ["planCode","planName","studyMode","courseCategory","courseType","natureName",
        "gradeMethod","creditText","hours","effective"]) if (!next[field]) next[field] = old[field];
      next.programTrack = gradeProgramTrack(next);
      next.credit ??= old.credit;
    }
    if (g.gradeIssue && g.gradeIssue !== "missing-detail" &&
        !(g.gradeIssue==="invalid" && g.incompleteParts && missing)) return next;
    if (old.scoreSource === "estimated" || isHiddenGradeScore(old.score)) return next;
    if (missing && !g.scoreNote && !g.restricted) {
      Object.assign(next,{score:old.score,scoreSource:old.scoreSource,matchedCachedScore:true,scoreFromCache:true,gradeStatus:"cached",
        gpa:old.gpa,gpaText:old.gpaText,gpaEstimated:old.gpaEstimated});
    }
    if (next.score === old.score && (!Number.isFinite(g.gpa) || g.gpaEstimated) &&
        Number.isFinite(old.gpa) && !old.gpaEstimated) {
      Object.assign(next,{gpa:old.gpa,gpaText:old.gpaText,gpaEstimated:false});
    }
    return next;
  });
  const recovered = recoverGradeDetails(rows, previous);
  const active = new Set(rows.map(sameAttempt));
  for (const old of previous) {
    const key = gradeCacheId(old);
    if (key ? current.has(key) || saved.get(key) !== old : active.has(sameAttempt(old))) continue;
    if (!key && !old.termCode) continue;
    const live=liveByCourse.get(sameAttempt(old));
    if (live && oldByCourse.get(sameAttempt(old))===old && old.termCode && old.courseCode &&
        !isRetakeOrMakeup(old) && !isRetakeOrMakeup(live) &&
        (!old.publishedAt || !live.publishedAt || old.publishedAt===live.publishedAt)) continue;
    if (active.has(sameAttempt(old)) && rows.some(g => !g.scoreCode && sameAttempt(g) === sameAttempt(old))) continue;
    if (!result.mainComplete || (!result.minorComplete && gradeProgramTrack(old)==="minor")
        || (!(result.detailCoverage ?? result.detailsAvailable) && old.detailOnly))
      recovered.push({...old,matchedCachedScore:false,scoreFromCache:true,gradeStatus:"cached"});
  }
  return recovered;
}

export function parseGradeResponse(text) {
  let payload;
  try {
    payload = JSON.parse(String(text || "").replace(/^\uFEFF/, "").trim());
  } catch {
    throw new Error("成绩接口返回了无法识别的数据格式");
  }

  const rows = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.rows)
      ? payload.rows
      : Array.isArray(payload?.data?.rows)
        ? payload.data.rows
        : Array.isArray(payload?.data)
          ? payload.data
          : null;
  if (!rows) {
    const message = cleanGradeText(payload?.message || payload?.msg);
    throw new Error(message || "成绩接口返回了无法识别的数据格式");
  }

  const rawTotalField = payload?.total ?? payload?.data?.total;
  const rawTotal =
    rawTotalField === "" || rawTotalField === null || rawTotalField === undefined
      ? Number.NaN
      : Number(rawTotalField);
  const total =
    Number.isFinite(rawTotal) && rawTotal >= 0 ? rawTotal : rows.length;
  if (total > rows.length) throw new Error("成绩未读取完整，请重试");
  const detailRows = payload?.detailRows;
  if (rows.some(r => !r || typeof r !== "object") ||
      (Array.isArray(detailRows) && detailRows.some(r => !r || typeof r !== "object")))
    throw new Error("成绩数据格式异常");
  const grades = normalizeGrades(Array.isArray(detailRows) ? combineGradeRows(rows, detailRows) : rows);
  if (!grades.length && (rows.length || detailRows?.length)) throw new Error("成绩数据格式异常");
  const detailCoverage = payload?.detailsAvailable !== false &&
    !(rows.length && Array.isArray(detailRows) && !detailRows.length);
  return {
    grades,
    detailCoverage,
    mainComplete: payload?.mainComplete !== false,
    minorComplete: payload?.minorComplete !== false,
    detailsAvailable: detailCoverage &&
      !grades.some(g=>g.gradeIssue),
    total,
  };
}

export function formatGradeGpa(value) {
  return Number.isFinite(value) ? Number(value).toFixed(3) : "—";
}

export function formatGradeCredit(value) {
  if (!Number.isFinite(value)) return "—";
  const rounded = Math.round(Number(value) * 100) / 100;
  return String(rounded);
}

export function isPassedCreditGrade(grade) {
  if (!isGradeEffective(grade)) return false;
  if (!Number.isFinite(grade?.credit) || grade.credit <= 0) return false;
  if (grade.gpa === 0) return false;
  const rawScore = cleanGradeText(grade?.score);
  if (isHiddenGradeScore(rawScore) || grade.scoreSource === "estimated") return false;
  if (/^(?:待定|未修|在修|未出成绩|未录入|暂缺|未通过)$/.test(rawScore)) return false;
  const numeric = gradeNumber(rawScore);
  if (numeric !== null && (numeric < 60 || numeric > 100)) return false;
  if (/不及格|不合格|未通过|缺考|作弊|缓考|作废|取消资格/.test(rawScore + (grade.scoreNote || ""))) return false;
  return true;
}

function compactTermLabel(semester) {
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

export function searchGrades(
  grades,
  query = "",
  { categoryDimension = "", categoryValue = "" } = {},
) {
  const list = Array.isArray(grades) ? grades : [];
  const q = cleanGradeText(query).toLowerCase();
  const catVal = cleanGradeText(categoryValue);
  return list.filter((grade) => {
    if (catVal) {
      const resolved =
        categoryDimension === "courseCategory"
          ? grade?.courseCategory || grade?.courseType || "未分类"
          : grade?.courseType || grade?.courseCategory || "未分类";
      if (cleanGradeText(resolved) !== catVal) return false;
    }
    if (!q) return true;
    const haystack = [
      grade?.course,
      grade?.courseCategory,
      grade?.courseType,
      grade?.teacher,
      grade?.termName,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return haystack.includes(q);
  });
}

export function summarizeCreditsByCategory(grades, dimension = "courseType") {
  const { list, supersededIndexes } = selectActiveGradesForGpa(grades);
  const groups = new Map();
  let totalCredits = 0;

  list.forEach((grade, index) => {
    if (supersededIndexes.has(index) || !isPassedCreditGrade(grade)) return;
    const rawLabel =
      dimension === "courseCategory"
        ? grade.courseCategory || grade.courseType || "未分类"
        : grade.courseType || grade.courseCategory || "未分类";
    const label = cleanGradeText(rawLabel) || "未分类";
    const entry = groups.get(label) || { label, credits: 0, count: 0 };
    entry.credits = Math.round((entry.credits + grade.credit) * 100) / 100;
    entry.count += 1;
    totalCredits = Math.round((totalCredits + grade.credit) * 100) / 100;
    groups.set(label, entry);
  });

  const items = [...groups.values()]
    .sort((left, right) => {
      if (right.credits !== left.credits) return right.credits - left.credits;
      return left.label.localeCompare(right.label, "zh-CN");
    })
    .map((item) => ({
      ...item,
      share:
        totalCredits > 0
          ? Math.max(1, Math.round((item.credits / totalCredits) * 100))
          : 0,
    }));

  return { totalCredits, items };
}

export function buildSemesterGpaTrend(grades, mode = "all") {
  const filtered = filterGradesByNature(grades, mode);
  const semesters = groupGradesBySemester(filtered)
    .filter((semester) => Number.isFinite(semester.gpa))
    .sort((left, right) => {
      if (left.sortKey !== right.sortKey) return left.sortKey - right.sortKey;
      return left.name.localeCompare(right.name, "zh-CN");
    });

  return semesters.map((semester) => ({
    key: semester.key,
    code: semester.code,
    label: compactTermLabel(semester),
    gpa: Number(semester.gpa),
    credits: Number(semester.credits) || 0,
    courseCount: Number(semester.includedCount) || 0,
  }));
}

export function calculateFinalExamNeed({
  usualScore = 0,
  usualRatio = 40,
  targetScore = 60,
} = {}) {
  const usual = Math.min(100, Math.max(0, Number(usualScore) || 0));
  const ratio = Math.min(95, Math.max(5, Number(usualRatio) || 40));
  const target = Math.min(100, Math.max(0, Number(targetScore) || 0));
  const finalWeight = (100 - ratio) / 100;
  const neededScore = (target - usual * (ratio / 100)) / finalWeight;
  const maxPossible = usual * (ratio / 100) + 100 * finalWeight;
  const targetGpa =
    target >= 60 ? Math.min(5, Math.round(((target - 50) / 10) * 100) / 100) : 0;
  const status =
    neededScore <= 0 ? "safe" : neededScore > 100 ? "impossible" : "reachable";

  return {
    usual,
    ratio,
    finalRatio: 100 - ratio,
    target,
    targetGpa,
    neededScore: Math.round(neededScore * 10) / 10,
    maxPossible: Math.round(maxPossible * 10) / 10,
    status,
  };
}

export function calculateTargetGpaNeed({
  currentCredits = 0,
  currentGpa = 0,
  nextCredits = 1,
  targetGpa = 0,
} = {}) {
  const cOld = Math.max(0, Number(currentCredits) || 0);
  const gOld = Math.min(5, Math.max(0, Number(currentGpa) || 0));
  const cNew = Math.max(0.5, Number(nextCredits) || 0.5);
  const gTarget = Math.min(5, Math.max(0, Number(targetGpa) || 0));
  const requiredGpa = (gTarget * (cOld + cNew) - gOld * cOld) / cNew;
  const maxPossibleGpa = (gOld * cOld + 5 * cNew) / (cOld + cNew);
  const approxScore = Math.min(
    100,
    Math.max(0, Math.round((requiredGpa * 10 + 50) * 10) / 10),
  );
  const status =
    requiredGpa <= 0 ? "safe" : requiredGpa > 5 ? "impossible" : "reachable";

  return {
    currentCredits: cOld,
    currentGpa: gOld,
    nextCredits: cNew,
    targetGpa: gTarget,
    requiredGpa: Math.round(requiredGpa * 1000) / 1000,
    maxPossibleGpa: Math.round(maxPossibleGpa * 1000) / 1000,
    approxScore,
    status,
  };
}

export function simulateGpaWithCourses({
  currentCredits = 0,
  currentGpa = 0,
  courses = [],
} = {}) {
  const cOld = Math.max(0, Number(currentCredits) || 0);
  const gOld = Math.min(5, Math.max(0, Number(currentGpa) || 0));
  let addedCredits = 0;
  let addedWeighted = 0;

  for (const item of courses || []) {
    if (item?.credits === "" || item?.credits == null || item?.score === "" || item?.score == null) {
      continue;
    }
    const credit = Number(item.credits);
    const score = Number(item.score);
    if (!Number.isFinite(credit) || credit <= 0 || !Number.isFinite(score)) {
      continue;
    }
    const clampedScore = Math.min(100, Math.max(0, score));
    const gpa = clampedScore >= 60 ? Math.min(5, (clampedScore - 50) / 10) : 0;
    addedCredits += credit;
    addedWeighted += credit * gpa;
  }

  const totalCredits = cOld + addedCredits;
  const newGpa =
    totalCredits > 0 ? (gOld * cOld + addedWeighted) / totalCredits : gOld;
  return {
    addedCredits: Math.round(addedCredits * 100) / 100,
    newGpa: Math.round(newGpa * 1000) / 1000,
    delta: Math.round((newGpa - gOld) * 1000) / 1000,
  };
}
