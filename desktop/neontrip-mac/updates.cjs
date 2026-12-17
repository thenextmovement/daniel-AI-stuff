const base = "https://ops.neontrip.de/telefonie/mac";

function createUpdates({ app, autoUpdater, dialog, Notification }, refresh, enabled) {
  let phase = enabled ? "idle" : "pilot";
  let manual = false;
  const labels = {
    pilot: "Lokaler Testbuild · Updates inaktiv",
    idle: "Automatische Updates aktiv",
    checking: "Suche nach Updates …",
    downloading: "Update verfügbar · wird geladen …",
    ready: "Update bereit · Installation beim Beenden",
    current: "Auf dem neuesten Stand",
    error: "Updateprüfung fehlgeschlagen",
  };

  function show() {
    const detail = {
      pilot: "Für automatische Updates wird die signierte Mitarbeiterversion benötigt.",
      current: "Für diesen Mac liegt keine neuere Version vor.",
      ready: "Nach dem Gespräch „Telefonie beenden“ wählen und die App erneut öffnen. Fenster schließen allein reicht nicht.",
      error: "Bitte die Internetverbindung prüfen und es später erneut versuchen. Die aktuelle Version bleibt aktiv.",
    }[phase];
    if (detail) void dialog.showMessageBox({
      type: phase === "error" ? "warning" : "info",
      message: labels[phase], detail, buttons: ["OK"],
    });
  }

  function change(next) {
    phase = next;
    refresh();
    if (busy()) return;
    if (manual) show();
    manual = false;
  }

  function busy() {
    return phase === "checking" || phase === "downloading";
  }

  function check(user = false) {
    if (phase === "pilot" || phase === "ready") {
      if (user) show();
      return;
    }
    if (busy()) return;
    manual = user;
    change("checking");
    try {
      autoUpdater.setFeedURL({ url: base + "/" + process.arch + "/releases.json", serverType: "json" });
      autoUpdater.checkForUpdates();
    } catch {
      change("error");
    }
  }

  if (enabled) {
    autoUpdater.on("error", () => change("error"));
    autoUpdater.on("update-not-available", () => change("current"));
    autoUpdater.on("update-available", () => change("downloading"));
    autoUpdater.on("update-downloaded", () => {
      if (phase === "ready") return;
      const notify = !manual;
      // Squirrel installs on normal exit. Never close a live phone window.
      change("ready");
      if (notify && Notification.isSupported()) {
        new Notification({ title: "NEONTRIP Telefonie", body: labels.ready, silent: true }).show();
      }
    });
    setTimeout(check, 15000).unref();
    setInterval(check, 4 * 60 * 60 * 1000).unref();
  }

  return () => [
    { label: "Version " + app.getVersion() + " · " + labels[phase], enabled: false },
    { label: phase === "ready" ? "Update beim Beenden installieren …" : "Nach Updates suchen …",
      enabled: !busy(), click: () => check(true) },
  ];
}

module.exports = { createUpdates, base };
