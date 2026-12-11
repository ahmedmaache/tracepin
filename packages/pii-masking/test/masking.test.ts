import { describe, it, expect } from "vitest";
import {
  sanitizeHeaders,
  sanitizeTelemetry as clean,
  sanitizeUrl,
  sanitizeText,
  sanitizeStackTrace,
  REDACTED as R,
  TRUNCATED,
  isLuhnValid,
} from "../src/index.js";

describe("structured masking", () => {
  it.each([
    "password",
    "confirmPassword",
    "PASS-WORD",
    "pwd",
    "authorization",
    "Bearer",
    "refresh_token",
    "token",
    "xApiKey",
    "api_key",
    "ssn",
    "credit_card",
    "creditCardNumber",
    "CVV",
    "email",
    "userEmail",
    "clientSecret",
    "private_key",
    "sessionId",
    "phoneNumber",
  ])("redacts %s without mutating input", (key) => {
    const input = { [key]: { raw: 1 }, ok: true };
    expect(clean([input])).toEqual([{ [key]: R, ok: true }]);
    expect(input[key]).toEqual({ raw: 1 });
  });
  it("drops IP metadata and sensitive header entries, including HAR", () => {
    const headers = {
      "X-Random": "me@example.org",
      aUtHorization: "s",
      Cookie: "s",
      "Set-cookie": "s",
      "X-API-KEY": "s",
      "X-Forwarded-For": "s",
      Accept: "ok",
    };
    for (const form of [
      headers,
      new Headers(headers),
      Object.entries(headers),
      Object.entries(headers).map(([name, value]) => ({ name, value })),
    ]) {
      const result = sanitizeHeaders(form);
      expect(
        Object.keys(result)
          .map((k) => k.toLowerCase())
          .sort(),
      ).toEqual(["accept", "x-random"]);
      expect(Object.values(result).sort()).toEqual([R, "ok"]);
    }
    expect(
      clean({
        headers,
        clientIP: "secret",
        ip_address: "secret",
        remoteAddress: "secret",
      }),
    ).toEqual({ headers: { "X-Random": R, Accept: "ok" } });
    expect(
      clean({
        requestHeaders: "raw",
        responseHeaders: [["Set-Cookie", "secret"]],
      }),
    ).toEqual({ requestHeaders: R, responseHeaders: {} });
  });
  it("keeps shared objects, truncates after depth 10, terminates cycles", () => {
    let input: unknown = "safe";
    for (let i = 0; i < 10; i++) input = [input];
    expect(clean(input)).toEqual(input);
    expect(JSON.stringify(clean([input]))).toContain(TRUNCATED);
    const ref: Record<string, unknown> = { id: 3 };
    ref.self = ref;
    expect(clean([ref, ref])).toEqual(
      Array(2).fill({ id: 3, self: "[Circular]" }),
    );
  });
  it("avoids executing accessors and toJSON, including prototype pollution keys", () => {
    let called = false;
    const value = {
      get trap() {
        called = true;
        return "private";
      },
      toJSON() {
        called = true;
        return "private";
      },
      ["__proto__"]: { password: "private" },
    };
    expect(JSON.stringify(clean(value))).not.toContain("private");
    expect(called).toBe(false);
    const { proxy, revoke } = Proxy.revocable({}, {});
    revoke();
    expect(clean(proxy)).toBe(R);
  });
  it("handles numeric cards, bigint, functions, symbols, dates and non-finite numbers", () => {
    expect(
      clean([
        4111111111111111,
        4111111111111111n,
        1234567890123456,
        Symbol(),
        () => 1,
        Infinity,
        new Date(0),
      ]),
    ).toEqual([R, R, 1234567890123456, R, R, null, new Date(0).toISOString()]);
    expect(isLuhnValid("4111111xx1111111")).toBe(false);
  });
  it("scrubs property names and embedded values", () => {
    expect(clean({ "me@example.io": "from 192.0.2.1" })).toEqual({
      [R]: "from " + R,
    });
    expect(
      sanitizeText('{"password":"two words","access_token":"secret"}'),
    ).not.toMatch(/words|secret/);
    expect(sanitizeText("Cookie: a=1; b=234")).toBe(R);
  });
});
describe("URLs and stack traces", () => {
  it("removes query strings, fragments, credentials and encoded path PII", () => {
    expect(
      sanitizeUrl("https://user:abc@domain.org/profile/a%40b.com?x=123#foo"),
    ).toBe("https://domain.org/profile/" + R);
    expect(sanitizeUrl("?q=secret")).toBe("");
    expect(
      clean({
        href: "/page?q=a",
        location: { search: "?x=1" },
        url: new URL("https://example.org/#private"),
      }),
    ).toEqual({
      href: "/page",
      location: { search: "" },
      url: "https://example.org/",
    });
    expect(sanitizeText("GET /test?a=secret HTTP 200")).toBe(
      "GET /test HTTP 200",
    );
    expect(sanitizeText("%E0%A4%")).toBe(R);
    expect(
      sanitizeText(
        encodeURIComponent(
          encodeURIComponent(encodeURIComponent(encodeURIComponent("a@b.com"))),
        ),
      ),
    ).toBe(R);
  });
  it("preserves source coordinates and clears arbitrary first-line content", () => {
    const stack =
      "TypeError: very personal detail\n    at save (https://site/app.js?user=secret:14:8)\n    at me@example.com";
    expect(sanitizeStackTrace(stack)).toBe(
      "TypeError: " +
        R +
        "\n    at save (https://site/app.js:14:8)\n    at " +
        R,
    );
    expect(clean({ stack })).toEqual({ stack: sanitizeStackTrace(stack) });
    expect(sanitizeStackTrace("    at file.js:23:1")).toBe(
      "    at file.js:23:1",
    );
    expect(sanitizeStackTrace("secret")).toBe(R);
    expect(
      JSON.stringify(
        clean(new Error("me@example.com", { cause: new Error("Bearer hide") })),
      ),
    ).not.toMatch(/example|hide/);
  });
});
it("scrubs URL path segments, keeps IP-based origins parseable, and preserves questions", () => {
  expect(
    sanitizeUrl("https://example.org/profile/" + btoa("name@example.io")),
  ).toBe("https://example.org/profile/" + R);
  expect(sanitizeUrl("http://127.0.0.1:3000/path?q=a")).toBe(
    "http://redacted.invalid:3000/path",
  );
  expect(sanitizeUrl("http://[::1]:3000/path")).toBe(
    "http://redacted.invalid:3000/path",
  );
  expect(sanitizeText("Ready? Yes.")).toBe("Ready? Yes.");
});
