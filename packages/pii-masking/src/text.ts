export const REDACTED = "[REDACTED]";
export const TRUNCATED = "[TRUNCATED]";

// Compile patterns once. Avoid unbounded backtracking on long log lines.
const email =
  /(?<![\p{L}\p{N}._%+'-])[\p{L}\p{N}._%+'-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/gu;
const jwt = /\beyJ[\w-]*\.[\w-]+\.[\w-]*/g;
const bearer = /\b(?:bearer|basic)[ \t]+[^\s,;"'<>]+/gi;
const accessKey =
  /(?:AKIA|ASIA|AIDA|AROA)[A-Z0-9]{16}|gh[pousr]_[a-zA-Z0-9_]{12,}|github_pat_[a-zA-Z0-9_]{12,}|(?:sk|rk|pk|ek)_(?:live|test)_[a-zA-Z0-9]{8,}|whsec_[a-zA-Z0-9]{8,}/g;
const ssn = /(?<!\d)\d{3}[- ]\d{2}[- ]\d{4}(?!\d)/g;
const card = /(?<!\d)\d(?:[ -]?\d){12,18}(?!\d)/g;
const separators = /[ -]/g;
const ipv4 =
  /(?<![\d.])(?:(?:25[0-5]|2[0-4]\d|1\d\d|0?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|0?\d?\d)(?!\d)/g;
const ipv6Candidate =
  /(?<![\da-f:])[\da-f]{0,4}(?::[\da-f]{0,4}){2,8}(?:\.\d{1,3}){0,3}(?:%[\w.-]+)?(?![\da-f:])/gi;
const userInfo = /((?:[a-z][a-z0-9+.-]{0,20}:)?\/\/)[^\s/?#@]*@/gi;
const query = /\?[^\s"'<>()[\]{}]+/g;
const locationSuffix = /:\d+:\d+$/;
const urlFragment =
  /((?:https?|wss?):\/\/[^\s"'<>#]+|(?:^|\s)\/[^\s"'<>#]*)#[^\s"'<>)]*/gi;
const secretAssignment =
  /((?:^|[\s"'?&{,;])(?:pass(?:word|wd|code)?|pwd|(?:api|private|secret)[_-]?key|authorization|(?:access[_-]?|refresh[_-]?|id[_-]?)?token|secret|ssn|email|credit[_-]?card|cvv|x-api-key)["']?\s*[:=]\s*)(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[^\s&,;}\]]+)/gi;
const cookieLine = /\b(?:set-cookie|cookie)\s*:[^\r\n]*/gi;
const maskedHost = /^((?:https?|wss?):\/\/)\[+REDACTED\]+/i;
const opaqueUrl = /^(?:data|blob|javascript):/i;
const urlDelimiter = /[?#]/;
const encodedByte = /%[\da-f]{2}/i;
const encodedRun = /(?:%[\da-f]{2})+/gi;
const encodedWord = /[^\s"'<>()[\]{},;\/]+/g;
const base64Run = /[a-z0-9+/_-]{8,}={0,2}/gi;
const segment = /[a-z0-9+_-]{8,}={0,2}/gi;
const base64UrlMinus = /-/g;
const base64UrlUnderscore = /_/g;
const utf8 = new TextDecoder("utf-8", { fatal: true });
const maxDecodings = 3;

/** Only test plausible payment card lengths. Never convert a full PAN to a number. */
export function isLuhnValid(candidate: string): boolean {
  const digits = candidate.replace(separators, "");
  if (digits.length < 13 || digits.length > 19) return false;
  let total = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--, double = !double) {
    let n = digits.charCodeAt(i) - 48;
    if (n < 0 || n > 9) return false;
    if (double) n *= 2;
    total += n > 9 ? n - 9 : n;
  }
  return total % 10 === 0;
}

function stripIPv6(match: string): string {
  // Use the browser's address grammar to distinguish compact IPv6 from timestamps.
  const address = match.split("%", 1)[0]!;
  if (!address.includes("::") && address.split(":").length < 7) return match;
  try {
    new URL("http://[" + address + "]/");
    return REDACTED;
  } catch {
    return match;
  }
}

function plain(text: string): string {
  return text
    .replace(userInfo, "$1")
    .replace(urlFragment, "$1")
    .replace(query, (part) => part.match(locationSuffix)?.[0] ?? "")
    .replace(cookieLine, REDACTED)
    .replace(bearer, REDACTED)
    .replace(jwt, REDACTED)
    .replace(accessKey, REDACTED)
    .replace(email, REDACTED)
    .replace(ipv6Candidate, stripIPv6)
    .replace(ipv4, REDACTED)
    .replace(card, (match) => (isLuhnValid(match) ? REDACTED : match))
    .replace(ssn, REDACTED)
    .replace(secretAssignment, "$1" + REDACTED);
}

function decodeBase64(token: string): string | undefined {
  if (token.length % 4 === 1) return;
  try {
    const binary = atob(
      token.replace(base64UrlMinus, "+").replace(base64UrlUnderscore, "/"),
    );
    return utf8.decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
  } catch {
    // Many ordinary identifiers match the Base64 alphabet.
    return;
  }
}

// Inspect decoded material locally. Never substitute decoded data into the log.
// The limit prevents maliciously nested encodings from monopolizing the UI thread.
function inspect(text: string, level: number): string {
  if (encodedByte.test(text)) {
    text = text.replace(encodedWord, (token) => {
      if (!encodedByte.test(token)) return token;
      if (level >= maxDecodings) return REDACTED;
      const decoded = token.replace(encodedRun, (bytes) => {
        try {
          return decodeURIComponent(bytes);
        } catch {
          return REDACTED;
        }
      });
      return decoded.includes(REDACTED) ||
        inspect(decoded, level + 1) !== decoded
        ? REDACTED
        : token;
    });
  }
  text = plain(text);
  function maskEncoded(token: string): string {
    const decoded = decodeBase64(token);
    if (!decoded) return token;
    return level >= maxDecodings || inspect(decoded, level + 1) !== decoded
      ? REDACTED
      : token;
  }
  return text.replace(base64Run, (token) => {
    const inspected = maskEncoded(token);
    // A slash is both a Base64 character and a URL path delimiter.
    return inspected !== REDACTED && token.includes("/")
      ? token.replace(segment, maskEncoded)
      : inspected;
  });
}

export function sanitizeText(text: string): string {
  return inspect(text, 0);
}

/** For URLs (including relative URLs) and raw location.search. */
export function sanitizeUrl(url: string): string {
  if (opaqueUrl.test(url)) return REDACTED;
  const index = url.search(urlDelimiter);
  return sanitizeText(index < 0 ? url : url.slice(0, index)).replace(
    maskedHost,
    "$1redacted.invalid",
  );
}

const firstLine = /^[^\r\n]*/;
const errorName = /^(?:[\w$.]*Error|[\w$.]*Exception)\b/;
const stackFrame = /^\s*at\s|^[^\s]*@(?:https?|file|webpack):/;

/** Drop the free-form message, keeping the error type and scrubbed stack frames. */
export function sanitizeStackTrace(stack: string): string {
  return sanitizeText(
    stack.replace(firstLine, (line) => {
      if (!line || stackFrame.test(line)) return line;
      const type = errorName.exec(line)?.[0];
      return type ? type + ": " + REDACTED : REDACTED;
    }),
  );
}
