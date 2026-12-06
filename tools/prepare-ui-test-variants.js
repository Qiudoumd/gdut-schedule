import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const toolsDir = dirname(fileURLToPath(import.meta.url));
const root = resolve(toolsDir, "..");
const sourceApp = join(root, "app");
const variantsRoot = join(root, "dist", "ui-tests");

const variants = [
  {
    id: "google-pure",
    label: "Google 纯净版",
    stylesheet: "material-pure.css",
    finalStylesheet: "native-google.css",
    themeColor: "#f8fafd",
  },
  {
    id: "google-hybrid",
    label: "Google 融合版",
    stylesheet: "material-hybrid.css",
    finalStylesheet: null,
    themeColor: "#f7f4ed",
  },
];

await rm(variantsRoot, { recursive: true, force: true });
await mkdir(variantsRoot, { recursive: true });

const manifest = [];
for (const variant of variants) {
  const outputApp = join(variantsRoot, variant.id, "app");
  await cp(sourceApp, outputApp, { recursive: true });

  const indexPath = join(outputApp, "index.html");
  let html = await readFile(indexPath, "utf8");
  const generatedStylesheetPattern =
    /^[ \t]*<link rel="stylesheet" href="\.\/src\/(?:ui-tests\/material-(?:motion|pure|hybrid)|native-google)\.css" \/>\r?\n/gm;
  const generatedMotionScriptPattern =
    /^[ \t]*<script defer src="\.\/src\/ui-tests\/material-motion\.js"><\/script>\r?\n/gm;

  html = html
    .replace(generatedStylesheetPattern, "")
    .replace(generatedMotionScriptPattern, "")
    .replace(
      /<meta name="theme-color" content="#[0-9a-fA-F]{6}" \/>/,
      `<meta name="theme-color" content="${variant.themeColor}" />`,
    )
    .replace(
      /<title>.*?<\/title>/,
      `<title>广工课表 · ${variant.label}</title>`,
    )
    .replace(
      /<body(?: data-ui-variant="[^"]*")?>/,
      `<body data-ui-variant="${variant.id}">`,
    );
  html = html.replace(
    '<link rel="stylesheet" href="./src/styles.css" />',
    [
      '<link rel="stylesheet" href="./src/styles.css" />',
      '<link rel="stylesheet" href="./src/ui-tests/material-motion.css" />',
      `<link rel="stylesheet" href="./src/ui-tests/${variant.stylesheet}" />`,
      variant.finalStylesheet
        ? `<link rel="stylesheet" href="./src/${variant.finalStylesheet}" />`
        : null,
    ]
      .filter(Boolean)
      .join("\n    "),
  );
  html = html.replace(
    "</head>",
    '  <script defer src="./src/ui-tests/material-motion.js"></script>\n  </head>',
  );
  await writeFile(indexPath, html, "utf8");

  manifest.push({
    id: variant.id,
    label: variant.label,
    appDir: outputApp,
    apkName: `广工课表-2.14.0-${variant.id}-test.apk`,
  });
}

await writeFile(
  join(variantsRoot, "manifest.json"),
  `${JSON.stringify(manifest, null, 2)}\n`,
  "utf8",
);

console.log(`Prepared ${manifest.length} UI test variants in ${variantsRoot}`);
for (const item of manifest) console.log(`- ${item.label}: ${item.appDir}`);
