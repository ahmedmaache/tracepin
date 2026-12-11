// This whole function runs in Chrome's isolated world. Only geometric data is
// returned across the boundary. Mask every text run, control and media surface.
function geometry() {
  const masks: number[][] = [];
  const boxes: { area: number[]; color: string }[] = [];
  function rect(r: DOMRect) {
    return [
      Math.floor(r.left),
      Math.floor(r.top),
      Math.ceil(r.width),
      Math.ceil(r.height),
    ];
  }
  for (const el of document.querySelectorAll("body,body *")) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || r.top >= innerHeight || r.bottom < 0) continue;
    const style = getComputedStyle(el);
    if (
      el.closest(
        ".rr-block,.rr-mask,[data-pii],[data-private],[contenteditable]",
      ) ||
      el.shadowRoot ||
      el.localName.includes("-") ||
      el.matches(
        "input,textarea,select,img,svg,canvas,iframe,video,object,embed,audio",
      ) ||
      style.backgroundImage.includes("url(") ||
      getComputedStyle(el, "::before").content !== "none" ||
      getComputedStyle(el, "::after").content !== "none"
    ) {
      masks.push(rect(r));
      continue;
    }
    boxes.push({ area: rect(r), color: style.backgroundColor });
    for (const child of el.childNodes) {
      if (child.nodeType !== Node.TEXT_NODE || !child.textContent?.trim())
        continue;
      const range = new Range();
      range.selectNodeContents(child);
      for (const box of range.getClientRects()) masks.push(rect(box));
    }
  }
  return { width: innerWidth, height: innerHeight, masks, boxes };
}
async function bounds(tabId: number) {
  const [frame] = await chrome.scripting.executeScript({
    target: { tabId },
    func: geometry,
  });
  if (!frame?.result) throw Error("Viewport not available");
  return frame.result;
}
export async function captureMasked(tabId: number, debug: boolean) {
  const before = await bounds(tabId);
  const { width, height, boxes, masks } = before;
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, width, height);
  let drawn = false;
  if (debug) {
    const shot = (await chrome.debugger.sendCommand(
      { tabId },
      "Page.captureScreenshot",
      { format: "png", fromSurface: true },
    )) as { data: string };
    // Do not use a raster from a changing layout. Raw pixels stay local.
    const after = await bounds(tabId);
    if (JSON.stringify(before) === JSON.stringify(after)) {
      const bitmap = await createImageBitmap(
        await (await fetch("data:image/png;base64," + shot.data)).blob(),
      );
      ctx.drawImage(bitmap, 0, 0, width, height);
      bitmap.close();
      drawn = true;
    }
  }
  if (!drawn) {
    for (const { area, color } of boxes) {
      ctx.fillStyle = color;
      ctx.strokeStyle = "#bcc3d0";
      ctx.fillRect(area[0]!, area[1]!, area[2]!, area[3]!);
      ctx.strokeRect(area[0]!, area[1]!, area[2]!, area[3]!);
    }
  }
  ctx.fillStyle = "#c6ccda";
  for (const a of masks)
    ctx.fillRect(a[0]! - 4, a[1]! - 4, a[2]! + 8, a[3]! + 8);
  const blob = await canvas.convertToBlob({ type: "image/png" });
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(Error("Image conversion failed"));
    reader.readAsDataURL(blob);
  });
}
