import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const APP_SPLIT_FILES = [
  "app/src/app-core.js",
  "app/src/picker.js",
  "app/src/personalize.js",
  "app/src/custom-schedule.js",
  "app/src/exams-view.js",
  "app/src/grades-view.js",
  "app/src/app.js",
];

const readRaw = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const read = async (path) => {
  if (path === "app/src/app.js") {
    const parts = await Promise.all(APP_SPLIT_FILES.map(readRaw));
    return parts.join("\n\n");
  }
  return readRaw(path);
};

test("default UI and test variants share Material motion with reduced-motion support", async () => {
  const [indexHtml, motionCss, motionJs, bundler] = await Promise.all([
    read("app/index.html"),
    read("app/src/ui-tests/material-motion.css"),
    read("app/src/ui-tests/material-motion.js"),
    read("tools/bundle-web.js"),
  ]);

  assert.match(indexHtml, /data-ui-variant="google-pure"/);
  assert.match(indexHtml, /href="\.\/src\/ui-tests\/material-motion\.css"/);
  assert.match(indexHtml, /href="\.\/src\/ui-tests\/material-pure\.css"/);
  assert.match(indexHtml, /src="\.\/src\/ui-tests\/material-motion\.js"/);
  assert.doesNotMatch(indexHtml, /material-hybrid\.css/);
  assert.match(motionCss, /--md-ease-emphasized-decelerate:/);
  assert.match(motionCss, /--md-ease-expressive:/);
  assert.match(motionCss, /--md-ease-press:/);
  assert.match(motionCss, /--md-duration-medium2:/);
  assert.match(motionCss, /--md-duration-nav: 220ms/);
  assert.match(motionCss, /--md-press-scale: 0\.97/);
  assert.match(motionCss, /--md-icon-press-scale: 0\.94/);
  assert.match(motionCss, /--md-dock-icon-press-scale: 0\.9/);
  assert.match(motionCss, /@keyframes md-view-enter/);
  assert.match(motionCss, /@keyframes md-surface-enter/);
  assert.match(motionCss, /@keyframes md-list-enter/);
  assert.match(motionCss, /@keyframes md-course-enter/);
  assert.match(motionCss, /\.grade-semester[\s\S]*?md-list-enter/);
  assert.match(motionCss, /\.view-panel\.md-nav-forward/);
  assert.match(motionCss, /\.view-panel\.md-nav-backward/);
  assert.match(
    motionCss,
    /\.view-panel:is\(\.md-nav-forward, \.md-nav-backward\)[\s\S]*?animation-duration: 1ms/,
  );
  assert.match(motionCss, /\.dialog-backdrop:not\(\.hidden\) > \.dialog/);
  assert.match(motionCss, /radial-gradient\(/);
  assert.match(
    motionCss,
    /button:not\(:disabled\):not\(\.dock-item\):active/,
  );
  assert.match(motionCss, /\.dock-item:active svg/);
  assert.match(motionCss, /\.grade-term-header:active \.grade-term-toggle/);
  assert.match(motionCss, /@media \(prefers-reduced-motion: reduce\)/);
  assert.doesNotMatch(motionCss, /backdrop-filter/);
  assert.doesNotMatch(motionCss, /md-ripple/);
  assert.match(motionJs, /prefers-reduced-motion: reduce/);
  assert.match(motionJs, /\.grade-semester/);
  assert.match(motionJs, /element\.animate/);
  assert.doesNotMatch(motionJs, /animateTitle/);
  assert.match(motionJs, /pointerdown/);
  assert.match(motionJs, /--md-press-x/);
  assert.doesNotMatch(motionCss, /will-change:/);
  assert.match(bundler, /--app/);
  assert.match(bundler, /--out/);
  assert.match(bundler, /stylesheetAssets/);
  assert.match(bundler, /motionScriptBlock/);
  assert.match(bundler, /motionScriptSource/);
  assert.doesNotMatch(bundler, /material-(?:pure|hybrid)\.css/);
  assert.match(bundler, /src", "app\.css"/);
  assert.match(bundler, /styleBlock/);
  assert.match(bundler, /sourceAssetPattern/);
});

test("production Google-native layer and card-rise motion are wired", async () => {
  const [indexHtml, finalCss, motionCss, motionJs, app, variants] =
    await Promise.all([
      read("app/index.html"),
      read("app/src/native-google.css"),
      read("app/src/ui-tests/material-motion.css"),
      read("app/src/ui-tests/material-motion.js"),
      read("app/src/app.js"),
      read("tools/prepare-ui-test-variants.js"),
    ]);

  assert.match(
    indexHtml,
    /material-pure\.css" \/>[\s\S]*?native-google\.css" \/>/,
  );
  assert.match(finalCss, /--md-primary: #0b57d0/);
  assert.match(finalCss, /--md-primary-container: #d3e3fd/);
  assert.match(finalCss, /background: #f8fafd/);
  assert.match(finalCss, /box-shadow: inset 2px 0 0 #0b57d0/);
  assert.match(finalCss, /box-shadow: inset 2px 0 0 #f9ab00/);
  assert.match(finalCss, /\.dialog \{[\s\S]*?outline: none/);
  assert.match(finalCss, /#confirm-dialog-accept[\s\S]*?background: #b3261e/);
  assert.match(motionCss, /@keyframes md-page-card-rise/);
  assert.match(
    motionCss,
    /md-page-card-rise 360ms cubic-bezier\(0\.32, 0\.12, 0\.2, 1\)/,
  );
  assert.match(
    motionCss,
    /calc\(var\(--md-card-order, 0\) \* 70ms\)/,
  );
  assert.match(motionJs, /function startPageRise/);
  assert.match(motionJs, /--md-card-order/);
  assert.match(app, /window\.startPageRise/);
  assert.match(variants, /finalStylesheet: "native-google\.css"/);
});

test("pure Google variant is a Material 3 visual reset", async () => {
  const css = await read("app/src/ui-tests/material-pure.css");

  assert.match(css, /\[data-ui-variant="google-pure"\]/);
  assert.match(css, /body\[data-ui-variant="google-pure"\]/);
  assert.match(css, /--md-primary: #415f91/);
  assert.match(css, /--md-primary-container: #d6e3ff/);
  assert.match(css, /--md-surface: #fbfcff/);
  assert.match(css, /--md-surface-container: #e9edf3/);
  assert.match(css, /--md-outline-variant: #c4c6d0/);
  assert.match(css, /--serif: "Roboto"/);
  assert.match(css, /border-radius: 28px/);
  assert.match(css, /border-radius: 999px/);
  assert.match(css, /\.grade-stamp[\s\S]*?display: none/);
  assert.match(css, /\.dock-item\.active::before/);
  assert.doesNotMatch(css, /scaleX\(/);
  assert.match(
    css,
    /\.dialog-close[\s\S]*?width: 40px[\s\S]*?height: 40px[\s\S]*?border-radius: 50%[\s\S]*?background: transparent/,
  );
  assert.match(
    css,
    /\.dock-item::before[\s\S]*?transition:\s*opacity var\(--md-duration-medium1\) var\(--md-ease-standard\)/,
  );
  assert.match(css, /\.course-block:active[\s\S]*?transform: none/);
  assert.doesNotMatch(css, /inset 3px 0 0/);
  assert.match(css, /\.course-block\.compact \.course-room[\s\S]*?display: none/);
  assert.match(css, /\.exam-card::before[\s\S]*?display: none/);
  assert.match(css, /\.exam-detail-row[\s\S]*?grid-template-columns: 88px/);
  assert.match(css, /\.exam-more[\s\S]*?border-top-color/);
  assert.match(
    css,
    /\.week-navigator,[\s\S]*?\.timetable-card[\s\S]*?border: 1px solid var\(--md-outline-variant\)/,
  );
  assert.match(
    css,
    /\.calendar-nav,[\s\S]*?\.picker-choice[\s\S]*?border-color: var\(--md-outline-variant\)[\s\S]*?background: var\(--md-surface-container\)/,
  );
  assert.match(
    css,
    /\.hidden-school-item[\s\S]*?background: var\(--md-surface-container\)/,
  );
  assert.match(
    css,
    /\.focus-diagnostics[\s\S]*?background: var\(--md-surface-container\)/,
  );
  assert.match(css, /html\[data-theme="dark"\] body\[data-ui-variant="google-pure"\]/);
  assert.match(css, /html\[data-theme="dark"\] \[data-ui-variant="google-pure"\] \.course-block/);
  assert.match(css, /--md-primary: #adc6ff/);
  assert.match(css, /--md-surface: #181a20/);
  assert.match(css, /backdrop-filter: none/);
  assert.match(css, /\.focus-diagnostics/);
  assert.doesNotMatch(css, /will-change:/);
});

test("hybrid Google variant keeps the timetable identity and simplifies it", async () => {
  const css = await read("app/src/ui-tests/material-hybrid.css");

  assert.match(css, /\[data-ui-variant="google-hybrid"\]/);
  assert.match(css, /body\[data-ui-variant="google-hybrid"\]/);
  assert.match(css, /--paper: #f7f4ed/);
  assert.match(css, /--green: #336654/);
  assert.match(css, /--serif: "Noto Serif CJK SC"/);
  assert.match(css, /\.grade-hero::after[\s\S]*?display: none/);
  assert.match(css, /\.primary-button[\s\S]*?border-radius: 999px/);
  assert.match(css, /\.dock-item\.active::before/);
});
