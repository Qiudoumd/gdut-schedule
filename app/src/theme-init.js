(() => {
  const storageKey = "gdut-theme-mode";
  const allowedModes = new Set(["system", "light", "dark"]);
  let mode = "system";

  try {
    const saved = localStorage.getItem(storageKey);
    if (allowedModes.has(saved)) mode = saved;
  } catch {}

  const resolved =
    mode === "system"
      ? window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light"
      : mode;

  document.documentElement.dataset.theme = resolved;
  document.documentElement.dataset.themeMode = mode;
  document.documentElement.style.colorScheme = resolved;
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", resolved === "dark" ? "#101318" : "#f5f7fb");
})();
