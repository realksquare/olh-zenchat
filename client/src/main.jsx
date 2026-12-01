import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { SocketProvider } from "./context/SocketContext";
import "./index.css";
import App from "./App.jsx";

// Global image load retry fallback for flaky networks
window.addEventListener(
  "error",
  (e) => {
    if (e.target && e.target.tagName === "IMG") {
      const img = e.target;
      const currentSrc = img.src;
      // Skip if the image source is empty or is a local placeholder data URL (like LQIP)
      if (currentSrc && !currentSrc.startsWith("data:") && !currentSrc.includes("img-retry=")) {
        const separator = currentSrc.includes("?") ? "&" : "?";
        img.src = `${currentSrc}${separator}img-retry=${Date.now()}`;
      }
    }
  },
  true // capture phase is required for resource errors
);

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <BrowserRouter>
      <SocketProvider>
        <App />
      </SocketProvider>
    </BrowserRouter>
  </StrictMode>
);

if ('serviceWorker' in navigator) {
  const bootTime = Date.now();
  let refreshing = false;
  // Check if there was already a service worker controlling the page on load
  const hadController = !!navigator.serviceWorker.controller;

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // Only auto-reload if this is an update during initial boot (< 4s) so active sessions aren't yanked mid-use
    if (!refreshing && hadController && Date.now() - bootTime < 4000) {
      refreshing = true;
      window.location.reload();
    }
  });

  navigator.serviceWorker
    .register('/firebase-messaging-sw.js', { updateViaCache: 'none' })
    .then((registration) => {
      console.log('Service Worker registered with scope:', registration.scope);
      registration.update().catch(() => {});

      // Auto-check for updates when app is brought to foreground
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          registration.update().catch(() => {});
        }
      });
    })
    .catch((err) => {
      console.log('Service Worker registration failed:', err);
    });
}