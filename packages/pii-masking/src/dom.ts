import type { eventWithTime, recordOptions } from "rrweb";
import { sanitizeTelemetry, sensitiveKey } from "./telemetry.js";
import { REDACTED, sanitizeText, sanitizeUrl } from "./text.js";

const visibleCharacter = /\S/g;
const urlAttribute =
  /^(?:src|href|rr_src|poster|action|formaction|xlink:href)$/i;
const privateAttribute =
  /^(?:value|title|alt|placeholder|aria-label|srcdoc|srcset|nonce|integrity|on\w+|data-.*|aria-valuetext|aria-valuenow)$/i;
const dataUrl = /^(?:data|blob|javascript):/i;
const mask = (value: string) => value.replace(visibleCharacter, "*");

export const rrwebMaskingOptions = Object.freeze({
  maskAllInputs: true,
  maskTextClass: "rr-mask",
  maskTextSelector:
    ".rr-mask, [data-private], [data-pii], [contenteditable], textarea, option, title",
  blockClass: "rr-block",
  blockSelector: ".rr-block",
  maskTextFn: mask,
  maskInputFn: (value: string) => "*".repeat(value.length),
  recordCanvas: false,
  inlineImages: false,
  collectFonts: false,
  slimDOMOptions: true,
} satisfies recordOptions<eventWithTime>);

// Keep the DOM tree intact even when a page has >10 levels of markup. Custom
// payloads and plugins go through the separately depth-limited JSON path.
function cleanNode(value: unknown, key = "", attrs = false): unknown {
  if (value == null) return value;
  if (attrs && (privateAttribute.test(key) || sensitiveKey(key)))
    return REDACTED;
  if (typeof value === "string") {
    if (urlAttribute.test(key))
      return dataUrl.test(value) ? REDACTED : sanitizeUrl(value);
    return sanitizeText(value);
  }
  if (Array.isArray(value)) return value.map((item) => cleanNode(item));
  if (typeof value !== "object") return value;
  const result: Record<string, unknown> = Object.create(null);
  for (const [name, child] of Object.entries(value)) {
    result[sanitizeText(name)] = cleanNode(child, name, key === "attributes");
  }
  return result;
}

export function sanitizeRecordingEvent(event: eventWithTime): eventWithTime {
  // rrweb EventType.Custom = 5, Plugin = 6, IncrementalSnapshot = 3, Input = 5.
  if (event.type === 5 || event.type === 6)
    return { ...event, data: sanitizeTelemetry(event.data) } as eventWithTime;
  if (event.type === 3 && event.data.source === 5) {
    return { ...event, data: { ...event.data, text: mask(event.data.text) } };
  }
  return { ...event, data: cleanNode(event.data) } as eventWithTime;
}

/** Give rrweb only this emit callback. Compress or buffer inside the safe sink. */
export function maskedRecorderOptions(
  emit: (event: eventWithTime, checkout?: boolean) => void,
  extraSelector?: string,
) {
  return {
    ...rrwebMaskingOptions,
    maskTextSelector: [rrwebMaskingOptions.maskTextSelector, extraSelector]
      .filter(Boolean)
      .join(", "),
    emit(event: eventWithTime, checkout?: boolean) {
      emit(sanitizeRecordingEvent(event), checkout);
    },
  };
}
