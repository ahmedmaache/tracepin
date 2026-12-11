import { Replayer } from "@rrweb/replay";
import type { Capture } from "@tracepin/capture-core";
const capture: Capture = JSON.parse(
  document.getElementById("capture")!.textContent!,
);
const host = document.getElementById("viewer")!;
document.querySelector("h1")!.textContent = capture.title;
const control = document.querySelector("button")!;
if (capture.replay.length >= 2) {
  const player = new Replayer(capture.replay, {
    root: host,
    mouseTail: false,
    showWarning: false,
  });
  function scale() {
    const ratio = Math.min(
      1,
      (innerWidth - 60) /
        (player.iframe.offsetWidth || capture.context.viewport.width),
    );
    player.wrapper.style.transformOrigin = "top left";
    player.wrapper.style.transform = "scale(" + ratio + ")";
    host.style.height = ratio * player.iframe.offsetHeight + "px";
  }
  player.on("resize", () => requestAnimationFrame(scale));
  window.onresize = scale;
  player.pause(0);
  requestAnimationFrame(scale);
  control.onclick = () => {
    player.play(0);
    control.textContent = "Restart playback";
  };
} else {
  control.disabled = true;
  control.textContent = "No replay frames";
}
for (const e of capture.events) {
  const li = document.createElement("li");
  li.textContent =
    new Date(e.at).toISOString() + "  " + e.kind + "  " + e.message;
  document.querySelector("ol")!.append(li);
}
