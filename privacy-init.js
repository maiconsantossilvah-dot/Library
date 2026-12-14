try {
  document.documentElement.dataset.palette =
    localStorage.getItem("vault_theme") || "dark";
  document.documentElement.dataset.accent =
    localStorage.getItem("vault_accent") || "default";
  document.documentElement.dataset.reduceMotion =
    localStorage.getItem("vault_reduce_motion") || "false";
  document.documentElement.dataset.discreet =
    localStorage.getItem("vault_discreet") === "true"
      ? localStorage.getItem("vault_discreet_preview") || "blur"
      : "off";
} catch {
  document.documentElement.dataset.discreet = "off";
}
