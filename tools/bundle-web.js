import { copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const toolsDir = dirname(fileURLToPath(import.meta.url));
const root = resolve(toolsDir, "..");
const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf(name);
  if (index === -1) return fallback;
  const value = args[index + 1];
  if (!value || value.startsWith("--")) {
    throw new Error(`Missing value for ${name}`);
  }
  return value;
};
const resolveProjectPath = (value) =>
  resolve(root, value.replace(/^[\\/]+/, ""));
const appDir = resolveProjectPath(option("--app", "app"));
const outputDir = resolveProjectPath(
  option("--out", "native-android/assets/public"),
);

const APP_MODULES = [
  "app-core.js",
  "academic.js",
  "picker.js",
  "personalize.js",
  "custom-schedule.js",
  "exams-view.js",
  "grades-view.js",
  "tasks.js",
  "tasks-view.js",
  "backup.js",
  "social-ddl.js",
  "phase4.js",
];

const [
  html,
  scheduleSource,
  examsSource,
  gradesSource,
  appSource,
  ...appModuleSources
] = await Promise.all([
  readFile(join(appDir, "index.html"), "utf8"),
  readFile(join(appDir, "src", "schedule.js"), "utf8"),
  readFile(join(appDir, "src", "exams.js"), "utf8"),
  readFile(join(appDir, "src", "grades.js"), "utf8"),
  readFile(join(appDir, "src", "app.js"), "utf8"),
  ...APP_MODULES.map((file) => readFile(join(appDir, "src", file), "utf8")),
]);

const moduleBlock =
  /[ \t]*<!-- BUILD_BUNDLE -->[\s\S]*?<script type="module" src="\.\/src\/app\.js"><\/script>[\s\S]*?<!-- END_BUILD_BUNDLE -->/;
const moduleBlockMatch = html.match(moduleBlock);
if (!moduleBlockMatch) {
  throw new Error("Could not find the BUILD_BUNDLE marker in app/index.html");
}
const moduleIndent = moduleBlockMatch[0].match(/^[ \t]*/)?.[0] || "";
const styleBlock =
  /^(?:[ \t]*<link rel="stylesheet" href="\.\/src\/[^"]+\.css" \/>\r?\n)+/m;
const styleBlockMatch = html.match(styleBlock);
const stylesheetAssets = styleBlockMatch
  ? [
      ...new Set(
        [...styleBlockMatch[0].matchAll(/href="\.\/src\/([^"]+\.css)"/g)].map(
          (match) => match[1],
        ),
      ),
    ]
  : [];
if (!stylesheetAssets.includes("styles.css")) {
  throw new Error("Could not find the bundled stylesheet block in app/index.html");
}
const styleIndent = styleBlockMatch[0].match(/^[ \t]*/)?.[0] || "";
const motionScriptBlock =
  /^[ \t]*<script defer src="\.\/src\/(ui-tests\/material-motion\.js)"><\/script>\r?\n/m;
const motionScriptAsset = html.match(motionScriptBlock)?.[1] || null;

const [stylesheetSources, motionScriptSource] = await Promise.all([
  Promise.all(
    stylesheetAssets.map((path) =>
      readFile(join(appDir, "src", path), "utf8"),
    ),
  ),
  motionScriptAsset
    ? readFile(join(appDir, "src", motionScriptAsset), "utf8")
    : Promise.resolve(""),
]);

const importBlock = /^import\s+\{[^}]*\}\s+from\s+"\.\/schedule\.js";\s*/m;
if (!importBlock.test(appSource)) {
  throw new Error("Could not find the schedule.js import in app/src/app.js");
}
const examImportBlock = /^import\s+\{[^}]*\}\s+from\s+"\.\/exams\.js";\s*/m;
if (!examImportBlock.test(appSource)) {
  throw new Error("Could not find the exams.js import in app/src/app.js");
}
const gradeImportBlock = /^import\s+\{[^}]*\}\s+from\s+"\.\/grades\.js";\s*/m;
if (!gradeImportBlock.test(appSource)) {
  throw new Error("Could not find the grades.js import in app/src/app.js");
}

const bundledFiles = new Set([
  "schedule.js",
  "exams.js",
  "grades.js",
  ...APP_MODULES,
]);
const localImportCheck = /^import\s+\{[^}]*\}\s+from\s+"\.\/([a-zA-Z0-9_-]+\.js)";\s*/gm;
for (const [label, src] of [
  ["schedule.js", scheduleSource],
  ["exams.js", examsSource],
  ["grades.js", gradesSource],
  ["app.js", appSource],
  ...APP_MODULES.map((file, index) => [file, appModuleSources[index]]),
]) {
  for (const match of src.matchAll(localImportCheck)) {
    const targetFile = match[1];
    if (!bundledFiles.has(targetFile)) {
      throw new Error(
        `Unbundled local module "./${targetFile}" imported by ${label}. Add it to APP_MODULES in tools/bundle-web.js.`,
      );
    }
  }
}

const localImportBlock = /^import\s+\{[^}]*\}\s+from\s+"\.\/[a-zA-Z0-9_-]+\.js";\s*/gm;
const scheduleBundle = scheduleSource.replace(/^export\s+/gm, "").trim();
const examsBundle = examsSource.replace(/^export\s+/gm, "").trim();
const gradesBundle = gradesSource.replace(/^export\s+/gm, "").trim();
const extraModuleBundles = appModuleSources.map((source) =>
  source
    .replace(localImportBlock, "")
    .replace(/^export\s+/gm, "")
    .trim(),
);
const appBundle = appSource
  .replace(importBlock, "")
  .replace(examImportBlock, "")
  .replace(gradeImportBlock, "")
  .replace(localImportBlock, "")
  .trim();
const moduleEntries = [
  ["schedule.js", scheduleBundle],
  ["exams.js", examsBundle],
  ["grades.js", gradesBundle],
  ...APP_MODULES.map((file, index) => [file, extraModuleBundles[index]]),
  ["app.js", appBundle],
];
function extractTopLevelSymbols(source) {
  const symbols = [];
  for (const match of source.matchAll(
    /^(?:async\s+)?function\s*\*?\s+([A-Za-z_$][A-Za-z0-9_$]*)/gm,
  )) {
    symbols.push(match[1]);
  }
  for (const match of source.matchAll(/^class\s+([A-Za-z_$][A-Za-z0-9_$]*)/gm)) {
    symbols.push(match[1]);
  }
  for (const match of source.matchAll(/^(?:const|let|var)\s+([^\r\n;]+)/gm)) {
    const rest = match[1].trim();
    if (rest.startsWith("{") || rest.startsWith("[")) {
      const open = rest[0];
      const close = open === "{" ? "}" : "]";
      let depth = 0;
      let end = -1;
      for (let i = 0; i < rest.length; i += 1) {
        if (rest[i] === open) depth += 1;
        else if (rest[i] === close) {
          depth -= 1;
          if (depth === 0) {
            end = i;
            break;
          }
        }
      }
      if (end > 0) {
        const inner = rest.slice(1, end);
        for (const piece of inner.split(",")) {
          const cleaned = piece.replace(/=.*$/, "").trim();
          const aliasMatch = cleaned.match(/:\s*([A-Za-z_$][A-Za-z0-9_$]*)$/);
          const directMatch = cleaned.match(/^(?:\.\.\.)?([A-Za-z_$][A-Za-z0-9_$]*)$/);
          const name = aliasMatch?.[1] || directMatch?.[1];
          if (name) symbols.push(name);
        }
      }
      continue;
    }
    let depth = 0;
    let inQuote = "";
    let start = 0;
    const parts = [];
    for (let i = 0; i < rest.length; i += 1) {
      const ch = rest[i];
      if (inQuote) {
        if (ch === "\\" ) i += 1;
        else if (ch === inQuote) inQuote = "";
        continue;
      }
      if (ch === "'" || ch === '"' || ch === "`") {
        inQuote = ch;
      } else if (ch === "(" || ch === "[" || ch === "{") {
        depth += 1;
      } else if (ch === ")" || ch === "]" || ch === "}") {
        depth = Math.max(0, depth - 1);
      } else if (ch === "," && depth === 0) {
        parts.push(rest.slice(start, i));
        start = i + 1;
      }
    }
    parts.push(rest.slice(start));
    for (const part of parts) {
      const m = part.trim().match(/^([A-Za-z_$][A-Za-z0-9_$]*)/);
      if (m) symbols.push(m[1]);
    }
  }
  return symbols;
}

const seenTopLevel = new Map();
const collisions = [];
for (const [fileName, source] of moduleEntries) {
  for (const symbol of extractTopLevelSymbols(source)) {
    if (seenTopLevel.has(symbol)) {
      collisions.push(`${symbol} (${seenTopLevel.get(symbol)} & ${fileName})`);
    } else {
      seenTopLevel.set(symbol, fileName);
    }
  }
}
if (collisions.length > 0) {
  throw new Error(
    `Top-level symbol collision in bundle: ${collisions.join(", ")}`,
  );
}

const bundle = [
  "// Generated by tools/bundle-web.js. Edit files under app/ instead.",
  "(() => {",
  '"use strict";',
  scheduleBundle,
  examsBundle,
  gradesBundle,
  `;${motionScriptSource.trim()}`,
  ...extraModuleBundles,
  appBundle,
  "})();",
  "",
].join("\n\n");
const styleBundle = [
  "/* Generated by tools/bundle-web.js. Edit files under app/ instead. */",
  ...stylesheetSources.map((source) => source.trim()),
  "",
].join("\n\n");
const nativeHtml = html
  .replace(
    styleBlock,
    `${styleIndent}<link rel="stylesheet" href="./src/app.css" />\n`,
  )
  .replace(motionScriptBlock, "")
  .replace(
    moduleBlock,
    `${moduleIndent}<script src="./src/bundle.js"></script>`,
  );

const sourceAssetPattern =
  /(?:href|src)="\.\/src\/([^"]+\.(?:css|js))"/g;
const sourceAssets = new Set(
  [...html.matchAll(sourceAssetPattern)]
    .map((match) => match[1])
    .filter(
      (path) =>
        path !== "app.js" &&
        path !== motionScriptAsset &&
        !stylesheetAssets.includes(path),
    ),
);

if (
  outputDir === root ||
  outputDir === appDir ||
  !outputDir.startsWith(`${root}${sep}`)
) {
  throw new Error(`Refusing to wipe unsafe output directory: ${outputDir}`);
}
await rm(outputDir, { recursive: true, force: true });
await mkdir(join(outputDir, "src"), { recursive: true });
await Promise.all([
  writeFile(join(outputDir, "index.html"), nativeHtml, "utf8"),
  writeFile(join(outputDir, "src", "app.css"), styleBundle, "utf8"),
  writeFile(join(outputDir, "src", "bundle.js"), bundle, "utf8"),
  ...[...sourceAssets].map(async (path) => {
    const destination = join(outputDir, "src", path);
    await mkdir(dirname(destination), { recursive: true });
    await copyFile(join(appDir, "src", path), destination);
  }),
]);

console.log(`Android WebView assets bundled from ${appDir} to ${outputDir}.`);
