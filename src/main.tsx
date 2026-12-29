import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";

const CapturePage = lazy(() => import("./CapturePage"));
const App = lazy(() => import("./App"));

/** /capture is the public phone page opened from a QR code; everything else is the staff app. */
const isCapture = window.location.pathname.replace(/\/+$/, "").toLowerCase() === "/capture";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Suspense fallback={null}>{isCapture ? <CapturePage /> : <App />}</Suspense>
  </StrictMode>,
);
