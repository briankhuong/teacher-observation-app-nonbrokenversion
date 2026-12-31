// src/main.tsx
import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./styles.css";
import "@fontsource-variable/nunito";
import "./theme/tokens.css";
import "./theme/theme.css";
import { AuthProvider } from "./auth/AuthContext";
import { AuthGate } from "./AuthGate";
import { PublicSchoolReport } from "./pages/PublicSchoolReport";
// 🟢 PWA: Import the service worker registration
import { registerSW } from 'virtual:pwa-register';
const publicReportToken = new URLSearchParams(window.location.search).get("report");
// Chỉ đăng ký Service Worker khi Trainer dùng app chính (tránh popup Reload cho Admin)
if (!publicReportToken) {
  const updateSW = registerSW({
    onNeedRefresh() {
      if (confirm("New content available. Reload?")) {
        updateSW(true);
      }
    },
    onOfflineReady() {
      console.log("✅ App is ready to work offline!");
    },
  });
}
ReactDOM.createRoot(
  document.getElementById("root") as HTMLElement
).render(
  <React.StrictMode>
    {publicReportToken ? (
      <PublicSchoolReport token={publicReportToken} />
    ) : (
      <AuthProvider>
        <AuthGate>
          <App />
        </AuthGate>
      </AuthProvider>
    )}
  </React.StrictMode>
);
