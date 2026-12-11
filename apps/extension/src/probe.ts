import { startCapture } from "@tracepin/capture-core/recorder";
declare global {
  interface Window {
    __tracepin?: ReturnType<typeof startCapture>;
  }
}
window.__tracepin?.stop();
window.__tracepin = startCapture();
