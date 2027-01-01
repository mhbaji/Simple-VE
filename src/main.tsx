import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

// Hanya saat pengembangan: akses state untuk pengujian otomatis.
if (import.meta.env.DEV) {
  void Promise.all([import("./state/store"), import("./state/export")]).then(([s, e]) =>
    Object.assign(window, { simpleve: s.useStore, simpleveExport: e.useExport }),
  );
}
