import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App.js";
import { ErrorBoundary } from "./components/ErrorBoundary.js";
import { applyDeviceProfile } from "./utils/deviceProfile.js";

applyDeviceProfile();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
);
