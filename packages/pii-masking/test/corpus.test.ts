import { expect, it, describe } from "vitest";
import fc from "fast-check";
import { REDACTED, sanitizeText, sanitizeTelemetry } from "../src/index.js";

const bad = [
  "me@example.com",
  "Jane.Doe+tag@sub.example.co.uk",
  "a_b%test@example.org",
  "üser@exämple.de",
  "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.A-1_b",
  "Bearer secretXYZ",
  "bEaReR opaque-token-123",
  "Basic dXNlcjpwYXNz",
  "123-45-6789",
  "999 99 9999",
  "AKIAIOSFODNN7EXAMPLE",
  "ASIA0123456789ABCDEF",
  "ghp_0123456789abcdefghijklmnopqrstuvwxyz",
  "gho_0123456789abcdefghijklmnopqrstuvwxyz",
  "ghs_0123456789abcdef",
  "ghr_0123456789abcdef",
  "ghu_0123456789abcdef",
  "github_pat_abc0123456789_DEFghijklmnop",
  "sk_live_abcdefghijklmnop",
  "sk_test_abcdef0123456789",
  "rk_live_1234567890abcdef",
  "pk_test_1234567890abcdef",
  "whsec_abcdef12345678",
  "4111111111111111",
  "4012 8888 8888 1881",
  "5555-5555-5555-4444",
  "378282246310005",
  "4222222222222",
  "4000000000000000006",
  "192.0.2.14",
  "127.0.0.1",
  "255.255.255.255",
  "2001:db8::1234",
  "::1",
  "fe80::1%eth0",
  "::ffff:192.0.2.1",
  "2001:0db8:85a3:0000:0000:8a2e:0370:7334",
  "name%40example.org",
  "name%2540example.org",
  "Bearer%20abc123",
  "123%2D45%2D6789",
  btoa("private@example.test"),
  btoa("123-45-6789"),
  btoa("Bearer hide-me"),
  btoa(btoa("test@example.org")),
  btoa('{"password":"classified"}'),
  btoa("user%40example.com"),
  encodeURIComponent(btoa("private@example.io")),
  Buffer.from("üser@example.org").toString("base64url"),
];
const safe = [
  "1234567890123456",
  "4111111111111112",
  "order 9876543210123456",
  "2026-01-30",
  "12:34:56",
  "2026-02-04T13:10:10.000Z",
  "version 1.2.3",
  "999.888.777.666",
  "a@b",
  "hello world",
  "log_level=info",
  "hello%20world",
  btoa("ordinary text"),
  "not-a-card",
  "ghp_short",
  "404",
  "",
  "main.ts:81:42",
  "price 50%",
  "user@example",
];
describe("fixed corpus", () => {
  it.each(bad)("masks sample %#", (value) => {
    expect(sanitizeText(value)).toBe(REDACTED);
    expect(sanitizeText("before " + value + " after")).toBe(
      "before " + REDACTED + " after",
    );
  });
  it.each(safe)("retains benign example %#", (value) =>
    expect(sanitizeText(value)).toBe(value),
  );
  it.each([null, undefined])("preserves %s", (v) =>
    expect(sanitizeTelemetry(v)).toBe(v),
  );
});
it("scrubs generated plain, escaped, wrapped and nested credentials", () => {
  fc.assert(
    fc.property(
      fc.integer({ min: 1, max: 1_000_000 }),
      fc.constantFrom("email", "pAssWord", "api-key", "authToken"),
      (id, k) => {
        const email = "test+" + id + "@example.org";
        const encoded = encodeURIComponent(email);
        const b64 = btoa(email);
        const clean = JSON.stringify(
          sanitizeTelemetry([{ [k]: "hidden", msg: [email, encoded, b64] }]),
        );
        for (const raw of ["hidden", email, encoded, b64])
          expect(clean).not.toContain(raw);
      },
    ),
    { numRuns: 250, seed: 3021 },
  );
});
it("always returns serializable output for generated JSON", () => {
  fc.assert(
    fc.property(fc.jsonValue(), (v) => {
      expect(() => JSON.stringify(sanitizeTelemetry(v))).not.toThrow();
    }),
    { seed: 114, numRuns: 250 },
  );
});
