import { sharedSegments, normalizeCourses, serializeCourses } from "../app/src/schedule.js";
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  PARTNER_COLORS,
  decodeTimetableShareCode,
  encodeTimetableShareCode,
  parseHomeworkNotice,
} from "../app/src/social-ddl.js";

test("parseHomeworkNotice extracts course match, relative/explicit dates, and times", () => {
  const now = new Date(2026, 11, 16, 10, 0, 0, 0); // 2026-12-16 Wednesday
  const courses = ["数字图像处理", "现代通信网", "机器学习导论"];

  const friday = parseHomeworkNotice(
    "各位同学，数字图像处理实验二报告请于本周五晚上23:59前提交至学习通。",
    courses,
    now,
  );
  assert.equal(friday.course, "数字图像处理");
  assert.equal(friday.dueDate, "2026-12-18");
  assert.equal(friday.dueTime, "23:59");
  assert.match(friday.title, /数字图像处理/);

  const nextTue = parseHomeworkNotice(
    "现代通信网第4次书面作业，下周二下午2点半前课代表收齐。",
    courses,
    now,
  );
  assert.equal(nextTue.course, "现代通信网");
  assert.equal(nextTue.dueDate, "2026-12-22");
  assert.equal(nextTue.dueTime, "14:30");

  const explicit = parseHomeworkNotice(
    "提醒：12月25日 20:00 截止提交机器学习导论论文综述",
    courses,
    now,
  );
  assert.equal(explicit.course, "机器学习导论");
  assert.equal(explicit.dueDate, "2026-12-25");
  assert.equal(explicit.dueTime, "20:00");

  const wechatNotice = parseHomeworkNotice(
    "@所有人 各位同学，请大家本周自行登录智慧树，观看学习课程第十四和十五章内容[握手]",
    courses,
    now,
  );
  assert.equal(wechatNotice.dueDate, "2026-12-20");
  assert.equal(wechatNotice.dueTime, "23:59");
  assert.match(wechatNotice.title, /智慧树/);
  assert.match(wechatNotice.title, /第十四和十五章/);
  assert.doesNotMatch(wechatNotice.title, /@所有人|\[握手\]/);
  assert.doesNotMatch(wechatNotice.note, /@所有人|\[握手\]/);

  // Regression: "下周五" vs "本周五", chapter/period numbers not misparsed as dates, "晚上12点" -> 23:59
  const nextFri = parseHomeworkNotice("下周五之前提交实验报告", courses, now);
  assert.equal(nextFri.dueDate, "2026-12-25");
  const thisFri = parseHomeworkNotice("本周五之前提交实验报告", courses, now);
  assert.equal(thisFri.dueDate, "2026-12-18");
  const chapterNums = parseHomeworkNotice("请完成3.2节习题，1-2节前交", courses, now);
  assert.equal(chapterNums.dueDate, "2026-12-17"); // defaults to tomorrow instead of Mar 2 or Jan 2
  const midnight = parseHomeworkNotice("周五晚上12点前提交", courses, now);
  assert.equal(midnight.dueDate, "2026-12-18");
  assert.equal(midnight.dueTime, "23:59");
});

test("encodeTimetableShareCode & decodeTimetableShareCode support G3 compact cipher, scopes, and privacy", () => {
  const sample = [
    { week: 15, weekday: 1, startPeriod: 1, endPeriod: 2, name: "数字图像处理", room: "教2-527" },
    { week: 15, weekday: 3, startPeriod: 6, endPeriod: 7, name: "形势与政策", room: "3号大教室" },
  ];
  const sampleExams = [
    { date: "2026-12-25", time: "14:40-16:15", course: "数字图像处理", location: "教2-527" },
  ];

  assert.equal(PARTNER_COLORS.length, 6);

  const privCode = encodeTimetableShareCode(sample, {
    semester: "202601",
    privacy: true,
    exams: sampleExams,
    includeCourses: true,
    includeExams: true,
  });
  assert.match(privCode, /^G3-/);
  const privDecoded = decodeTimetableShareCode(`给你分享我的课表：${privCode} 记得导入`);
  assert.equal(privDecoded.version, 3);
  assert.equal(privDecoded.privacy, true);
  assert.equal(privDecoded.courses.length, 2);
  assert.equal(privDecoded.courses[0].name, "TA 有课");
  assert.equal(privDecoded.courses[0].room, "");
  assert.equal(privDecoded.exams.length, 1);
  assert.equal(privDecoded.exams[0].course, "TA 考试");
  assert.equal(privDecoded.exams[0].location, "已隐藏地点");

  const fullCode = encodeTimetableShareCode(sample, {
    semester: "202601",
    privacy: false,
    exams: sampleExams,
    includeCourses: true,
    includeExams: true,
  });
  const fullDecoded = decodeTimetableShareCode(fullCode);
  assert.equal(fullDecoded.privacy, false);
  assert.equal(fullDecoded.courses[0].name, "数字图像处理");
  assert.equal(fullDecoded.courses[0].room, "教2-527");
  assert.equal(fullDecoded.exams[0].course, "数字图像处理");
  assert.equal(fullDecoded.exams[0].location, "教2-527");

  const examsOnlyCode = encodeTimetableShareCode(sample, {
    semester: "202601",
    privacy: false,
    exams: sampleExams,
    includeCourses: false,
    includeExams: true,
  });
  const examsOnlyDecoded = decodeTimetableShareCode(examsOnlyCode);
  assert.equal(examsOnlyDecoded.courses.length, 0);
  assert.equal(examsOnlyDecoded.exams.length, 1);

  // Tamper check on G3-
  const tampered = fullCode.slice(0, -2) + (fullCode.endsWith("AA") ? "BB" : "AA");
  assert.throws(() => decodeTimetableShareCode(tampered), /校验|解析/);

  // 7-day TTL expiration check
  const fixedNow = new Date(2026, 11, 16, 12, 0, 0).getTime();
  const ttlCode = encodeTimetableShareCode(sample, {
    semester: "202601",
    privacy: true,
    nowMs: fixedNow,
  });
  const day7Decoded = decodeTimetableShareCode(ttlCode, { nowMs: fixedNow + 7 * 86_400_000 });
  assert.equal(day7Decoded.remainingDays, 0);
  assert.equal(day7Decoded.expireAt, "2026-12-23");
  assert.throws(
    () => decodeTimetableShareCode(ttlCode, { nowMs: fixedNow + 8 * 86_400_000 }),
    /有效期|过期/,
  );

  // Compactness check: 8 courses x 16 weeks = 128 occurrences should pack into < 420 chars
  const denseCourses = [];
  for (let w = 1; w <= 16; w += 1) {
    for (let c = 0; c < 8; c += 1) {
      denseCourses.push({
        week: w,
        weekday: (c % 5) + 1,
        startPeriod: (c % 4) * 2 + 1,
        endPeriod: (c % 4) * 2 + 2,
        name: `专业核心课${c + 1}`,
        room: `教2-${301 + c}`,
      });
    }
  }
  const densePrivCode = encodeTimetableShareCode(denseCourses, { semester: "202601", privacy: true });
  assert.ok(densePrivCode.length <= 80, `Expected ultra-compact privacy key <= 80 chars, got ${densePrivCode.length}`);
  assert.equal(decodeTimetableShareCode(densePrivCode).courses.length, 128);

  const denseCode = encodeTimetableShareCode(denseCourses, { semester: "202601", privacy: false });
  assert.ok(denseCode.length < 320, `Expected compact full key < 320 chars, got ${denseCode.length}`);
  assert.equal(decodeTimetableShareCode(denseCode).courses.length, 128);

  assert.throws(() => decodeTimetableShareCode("invalid"), /密钥/);
});

test("bundled WebView script includes social-ddl.js functions", async () => {
  const bundleJs = await readFile(
    new URL("../native-android/assets/public/src/bundle.js", import.meta.url),
    "utf8",
  );
  assert.match(bundleJs, /function parseHomeworkNotice\(/);
  assert.match(bundleJs, /function encodeTimetableShareCode\(/);
  assert.match(bundleJs, /function decodeTimetableShareCode\(/);
  assert.doesNotMatch(bundleJs, /function computeMutualFreeBlocks\(/);
});

test("partnerBlockMarkup supports stack cycling, dismissTopDialog resets forms, and openPartnerShareModal loads exams", async () => {
  const appJs = await readFile(new URL("../app/src/app.js", import.meta.url), "utf8");
  const partnerMarkupFn = appJs.match(/function partnerBlockMarkup\([\s\S]*?\n\}/)?.[0] || "";
  const dismissFn = appJs.match(/function dismissTopDialog\(\)[\s\S]*?\n\}/)?.[0] || "";
  const openShareFn = appJs.match(/function openPartnerShareModal\(\)[\s\S]*?\n\}/)?.[0] || "";
  assert.match(partnerMarkupFn, /stackCardMeta\(/);
  assert.match(dismissFn, /resetTaskParseDialog/);
  assert.match(dismissFn, /resetGradeCalcOnClose/);
  assert.match(openShareFn, /loadExamState\(\)/);
});

test("shared segments preserve partial periods, long tails and adjoining boundaries", () => {
  const long = { startPeriod: 1, endPeriod: 4 };
  const short = { startPeriod: 2, endPeriod: 2, startTime: "09:20", endTime: "09:42" };
  const tail = { startPeriod: 2, endPeriod: 2, startTime: "09:42", endTime: "10:05" };
  const segments = sharedSegments([long, short, tail]);
  assert.deepEqual(segments.map(s => s.group), [[long], [long, short], [long, tail], [long]]);
  assert.equal(segments[1].end, 1 + 22 / 45);
  assert.equal(segments.at(-1).end, 4);
  assert.equal(sharedSegments([{ startPeriod: 1, endPeriod: 1, examTime: "08:30-08:50" }])[0].end, 20/45);
});

test("shared partial course times survive school cache and private or public sharing", () => {
  const timed = { name: "测试", weekday: 2, week: 1, periods: [1], startPeriod: 1, endPeriod: 1,
    startTime: "08:45", endTime: "09:15" };
  const rows = normalizeCourses(serializeCourses([timed]));
  for (const privacy of [true, false]) {
    const result = decodeTimetableShareCode(encodeTimetableShareCode(rows, { privacy, includeCourses: true }));
    assert.equal(result.courses[0].startTime, timed.startTime);
    assert.equal(result.courses[0].endTime, timed.endTime);
    if (privacy) assert.equal(result.courses[0].name, "TA 有课");
  }
});
