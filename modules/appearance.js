export function preferredScrollBehavior() {
  return document.documentElement.dataset.reduceMotion === "true" ||
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    ? "auto"
    : "smooth";
}

export function installAppearance() {
  const root = document.documentElement;
  const themes = ["dark", "light", "classic", "after-dark"];
  const colors = ["default", "blue", "violet", "peach", "rose", "slate"];
  const themeInputs = document.querySelectorAll('[name="vault-theme"]');
  const accentInputs = document.querySelectorAll('[name="vault-accent"]');
  const afterDark = document.getElementById("afterDarkToggle");
  const density = document.getElementById("interfaceDensity");
  const motion = document.getElementById("reduceMotion");

  function saved(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }
  function persist(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch {
      /* Apply for this session. */
    }
  }
  function applyTheme(theme) {
    root.dataset.palette = theme;
    document.body.dataset.theme = theme === "light" ? "light" : "dark";
    const night = theme === "after-dark";
    document.body.dataset.visualTheme = night ? "after-dark" : "default";
    for (const input of themeInputs) input.checked = input.value === theme;
    const label = night
      ? "Desativar tema After Dark"
      : "Ativar tema After Dark";
    afterDark.setAttribute("aria-label", label);
    afterDark.title = label;
    afterDark.setAttribute("aria-pressed", String(night));
    document.getElementById("afterDarkToggleText").textContent = label;
    document.querySelector('meta[name="theme-color"]').content = {
      dark: "#101214",
      light: "#f8f9fa",
      classic: "#111c18",
      "after-dark": "#140d15",
    }[theme];
  }
  function selectTheme(theme) {
    applyTheme(theme);
    persist("vault_theme", theme);
  }
  const theme = saved("vault_theme");
  applyTheme(themes.includes(theme) ? theme : "dark");
  themeInputs.forEach((input) =>
    input.addEventListener("change", () => selectTheme(input.value)),
  );
  afterDark.addEventListener("click", () =>
    selectTheme(root.dataset.palette === "after-dark" ? "dark" : "after-dark"),
  );

  const accent = saved("vault_accent");
  root.dataset.accent = colors.includes(accent) ? accent : "default";
  accentInputs.forEach((input) => {
    input.checked = input.value === root.dataset.accent;
    input.addEventListener("change", () => {
      root.dataset.accent = input.value;
      persist("vault_accent", input.value);
    });
  });
  density.value =
    saved("vault_interface_density") === "compact" ? "compact" : "comfortable";
  root.dataset.density = density.value;
  density.addEventListener("change", () => {
    root.dataset.density = density.value;
    persist("vault_interface_density", density.value);
  });
  motion.checked = saved("vault_reduce_motion") === "true";
  root.dataset.reduceMotion = String(motion.checked);
  motion.addEventListener("change", () => {
    root.dataset.reduceMotion = String(motion.checked);
    persist("vault_reduce_motion", root.dataset.reduceMotion);
  });
}
