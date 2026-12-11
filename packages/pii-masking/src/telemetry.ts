import {
  REDACTED,
  TRUNCATED,
  isLuhnValid,
  sanitizeStackTrace,
  sanitizeText,
  sanitizeUrl,
} from "./text.js";

export type Sanitized =
  | string
  | number
  | boolean
  | null
  | undefined
  | Sanitized[]
  | { [key: string]: Sanitized };
export const MAX_DEPTH = 10;
const maxEntries = 10_000;
const separator = /[^a-z0-9]/g;
const sensitive =
  /(?:password|passwd|passphrase|passcode|pwd|authorization|bearer|token|apikey|secret|privatekey|sessionid|cookie|ssn|socialsecuritynumber|creditcard(?:number)?|cardnumber|pan|cvv|cvc|email(?:address)?|phone(?:number)?|dateofbirth|dob)$/;
const ipKeys =
  /^(?:(?:client|remote|source|user|request|real|server)?ip(?:v[46])?(?:address)?|remoteaddr(?:ess)?|xforwardedfor|forwarded|xrealip|cfconnectingip|trueclientip)$/;
const forbiddenHeaders = new Set([
  "authorization",
  "proxyauthorization",
  "cookie",
  "setcookie",
  "xapikey",
]);
const urlKey = /(?:url|uri|href|src|referrer|referer|location|action)$/;
const headerKey = /headers$/;
const canonical = (name: string) => name.toLowerCase().replace(separator, "");

export function sensitiveKey(name: string) {
  return sensitive.test(canonical(name));
}

function data(object: object, key: string): unknown {
  // Never invoke a property's getter or serialize a user-supplied toJSON function.
  return Object.getOwnPropertyDescriptor(object, key)?.value;
}

function pairs(input: object): [string, unknown][] {
  if (typeof Headers !== "undefined" && input instanceof Headers)
    return [...input.entries()];
  if (!Array.isArray(input))
    return Object.keys(input).map((key) => [key, data(input, key)]);
  const out: [string, unknown][] = [];
  for (let i = 0; i < Math.min(input.length, maxEntries); i++) {
    const entry = data(input, String(i));
    if (!entry || typeof entry !== "object") continue;
    const name = data(entry, Array.isArray(entry) ? "0" : "name");
    if (typeof name === "string")
      out.push([name, data(entry, Array.isArray(entry) ? "1" : "value")]);
  }
  return out;
}

function sanitize(value: unknown, asHeaders: boolean): Sanitized {
  const ancestors = new WeakSet<object>();
  let remaining = maxEntries;
  function visit(v: unknown, depth: number, headers = false): Sanitized {
    if (depth > MAX_DEPTH || --remaining < 0) return TRUNCATED;
    if (v === null || v === undefined || typeof v === "boolean") return v;
    if (typeof v === "string") return sanitizeText(v);
    if (typeof v === "bigint") return sanitizeText(String(v));
    if (typeof v === "number")
      return !Number.isFinite(v) ? null : isLuhnValid(String(v)) ? REDACTED : v;
    if (typeof v !== "object") return REDACTED;
    if (ancestors.has(v)) return "[Circular]";
    ancestors.add(v);
    try {
      if (v instanceof URL) return sanitizeUrl(v.href);
      if (v instanceof Date) return v.toISOString();
      if (Array.isArray(v) && !headers) {
        const result: Sanitized[] = [];
        for (let i = 0; i < v.length; i++) {
          if (remaining <= 0) {
            result.push(TRUNCATED);
            break;
          }
          result.push(visit(data(v, String(i)), depth + 1));
        }
        return result;
      }
      const out: Record<string, Sanitized> = Object.create(null);
      if (v instanceof Error) {
        out.name = sanitizeText(v.name);
        out.message = sanitizeText(v.message);
        if (v.stack) out.stack = sanitizeStackTrace(v.stack);
        if ("cause" in v) out.cause = visit(data(v, "cause"), depth + 1);
      }
      headers ||= typeof Headers !== "undefined" && v instanceof Headers;
      const entries = headers
        ? pairs(v)
        : Object.keys(v).map((key): [string, unknown] => [key, data(v, key)]);
      for (const [key, child] of entries) {
        if (remaining <= 0) {
          out["..."] = TRUNCATED;
          break;
        }
        const name = canonical(key);
        if (ipKeys.test(name) || (headers && forbiddenHeaders.has(name)))
          continue;
        const safeKey = sanitizeText(key);
        if (depth >= MAX_DEPTH) out[safeKey] = TRUNCATED;
        else if (sensitive.test(name)) out[safeKey] = REDACTED;
        else if (typeof child === "string" && urlKey.test(name))
          out[safeKey] = sanitizeUrl(child);
        else if (
          typeof child === "string" &&
          (name === "stack" || name === "stacktrace")
        )
          out[safeKey] = sanitizeStackTrace(child);
        else if (name === "search" && typeof child === "string")
          out[safeKey] = "";
        else if (headerKey.test(name) && typeof child === "string")
          out[safeKey] = REDACTED;
        else out[safeKey] = visit(child, depth + 1, headerKey.test(name));
      }
      return out;
    } catch {
      // Revoked proxies and host objects can throw even during key inspection.
      return REDACTED;
    } finally {
      ancestors.delete(v);
    }
  }
  return visit(value, 0, asHeaders);
}

export function sanitizeTelemetry(input: unknown): Sanitized {
  return sanitize(input, false);
}

export function sanitizeHeaders(input: object): Record<string, Sanitized> {
  const result = sanitize(input, true);
  return result && typeof result === "object" && !Array.isArray(result)
    ? result
    : {};
}
