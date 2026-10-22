import dns from 'node:dns/promises';
import net from 'node:net';

export interface UrlSafetyPolicy {
  allowHttp?: boolean;
  allowPrivateNetwork?: boolean;
  allowLocalhost?: boolean;
  allowedPorts?: number[];
  allowedOrigins?: string[];
  maxUrlLength?: number;
  resolver?: (hostname: string) => Promise<string[]>;
}

export type UrlSafetyCode =
  | 'invalid-url'
  | 'unsupported-protocol'
  | 'http-disabled'
  | 'unsupported-port'
  | 'origin-not-allowed'
  | 'private-address'
  | 'dns-failure'
  | 'url-too-long';

export interface SafeUrl {
  ok: true;
  url: string;
  origin: string;
  hostname: string;
  addresses: string[];
}

export interface UnsafeUrl {
  ok: false;
  code: UrlSafetyCode;
  message: string;
  input: string;
}

export type UrlSafetyResult = SafeUrl | UnsafeUrl;

export interface UrlNormalizationOptions {
  removeTrailingSlash?: boolean;
  ignoredQueryParams?: RegExp | readonly string[];
}

const DEFAULT_IGNORED_QUERY_PARAMS = [/^utm_/i, /^fbclid$/i, /^gclid$/i, /^_ga$/i];

function isIgnoredQueryParam(name: string, option: UrlNormalizationOptions['ignoredQueryParams']): boolean {
  const patterns = option ?? DEFAULT_IGNORED_QUERY_PARAMS;
  return !(patterns instanceof RegExp)
    ? patterns.some((pattern) => (typeof pattern === 'string' ? pattern === name : pattern.test(name)))
    : patterns.test(name);
}

/** Canonicalizes a URL without network access. Fragments never identify a server resource. */
export function normalizeUrl(input: string, options: UrlNormalizationOptions = {}): string {
  if (typeof input !== 'string' || input.trim() === '') throw new TypeError('URL must be a non-empty string');
  const url = new URL(input.trim());
  if (!['http:', 'https:'].includes(url.protocol)) throw new TypeError(`Unsupported URL protocol: ${url.protocol}`);
  url.hash = '';
  if ((url.protocol === 'https:' && url.port === '443') || (url.protocol === 'http:' && url.port === '80')) url.port = '';
  if (options.removeTrailingSlash !== false && url.pathname.length > 1) url.pathname = url.pathname.replace(/\/+$/, '') || '/';

  const entries = Array.from(url.searchParams.entries())
    .filter(([name]) => !isIgnoredQueryParam(name, options.ignoredQueryParams))
    .sort(([leftName, leftValue], [rightName, rightValue]) => leftName.localeCompare(rightName) || leftValue.localeCompare(rightValue));
  url.search = '';
  for (const [name, value] of entries) url.searchParams.append(name, value);
  return url.toString();
}

function normalizedHostname(hostname: string): string {
  return hostname.replace(/^\[/, '').replace(/\]$/, '').toLowerCase();
}

function ipv4ToNumber(value: string): number | null {
  const parts = value.split('.');
  if (parts.length !== 4 || parts.some((part) => !/^\d+$/.test(part) || Number(part) > 255)) return null;
  return parts.reduce((number, part) => number * 256 + Number(part ?? 0), 0);
}

function inIpv4Range(value: number, start: string, end: string): boolean {
  const first = ipv4ToNumber(start);
  const last = ipv4ToNumber(end);
  return first !== null && last !== null && value >= first && value <= last;
}

function expandIpv6(value: string): number[] | null {
  if (value.includes('%')) return null;
  const halves = value.toLowerCase().split('::');
  if (halves.length > 2) return null;
  const parse = (part: string): number[] | null => {
    if (!part) return [];
    const output: number[] = [];
    for (const piece of part.split(':')) {
      if (piece.includes('.')) {
        const ipv4 = ipv4ToNumber(piece);
        if (ipv4 === null) return null;
        output.push((ipv4 >>> 16) & 0xffff, ipv4 & 0xffff);
      } else if (/^[0-9a-f]{1,4}$/.test(piece)) output.push(Number.parseInt(piece, 16));
      else return null;
    }
    return output;
  };
  const left = parse(halves[0] ?? '');
  const right = parse(halves[1] ?? '');
  if (!left || !right) return null;
  if (halves.length === 1 && left.length !== 8) return null;
  if (halves.length === 2 && left.length + right.length >= 8) return null;
  return [...left, ...Array(8 - left.length - right.length).fill(0), ...right];
}

/** Returns true for loopback, private, link-local, multicast, documentation, and reserved ranges. */
export function isPrivateIp(value: string): boolean {
  const ip = normalizedHostname(value);
  if (net.isIPv4(ip)) {
    const number = ipv4ToNumber(ip);
    if (number === null) return true;
    const ranges: Array<readonly [string, string]> = [
      ['0.0.0.0', '0.255.255.255'], ['10.0.0.0', '10.255.255.255'], ['100.64.0.0', '100.127.255.255'],
      ['127.0.0.0', '127.255.255.255'], ['169.254.0.0', '169.254.255.255'], ['172.16.0.0', '172.31.255.255'],
      ['192.0.0.0', '192.0.0.255'], ['192.0.2.0', '192.0.2.255'], ['192.168.0.0', '192.168.255.255'],
      ['198.18.0.0', '198.19.255.255'], ['198.51.100.0', '198.51.100.255'], ['203.0.113.0', '203.0.113.255'],
      ['224.0.0.0', '255.255.255.255'],
    ];
    return ranges.some(([start, end]) => inIpv4Range(number, start, end));
  }
  if (!net.isIPv6(ip)) return true;
  const groups = expandIpv6(ip);
  if (!groups) return true;
  const first = groups[0] ?? 0;
  const second = groups[1] ?? 0;
  const isIpv4Mapped = groups.slice(0, 6).every((part, index) => index < 5 ? part === 0 : part === 0xffff);
  if (isIpv4Mapped) {
    const group6 = groups[6] ?? 0;
    const group7 = groups[7] ?? 0;
    return isPrivateIp(`${group6 >> 8}.${group6 & 255}.${group7 >> 8}.${group7 & 255}`);
  }
  return groups.every((part) => part === 0) ||
    groups.slice(0, 7).every((part) => part === 0) && groups[7] === 1 ||
    (first & 0xfe00) === 0xfc00 || (first & 0xffc0) === 0xfe80 || (first & 0xff00) === 0xff00 ||
    (first === 0x2001 && second === 0x0db8) || (first === 0x2001 && second === 0x0010);
}

function isLoopbackAddress(value: string): boolean {
  const ip = normalizedHostname(value);
  if (net.isIPv4(ip)) return inIpv4Range(ipv4ToNumber(ip) ?? -1, '127.0.0.0', '127.255.255.255');
  const groups = expandIpv6(ip);
  return groups !== null && groups.slice(0, 7).every((part) => part === 0) && groups[7] === 1;
}

function originAllowed(origin: string, allowedOrigins: readonly string[] | undefined): boolean {
  if (!allowedOrigins || allowedOrigins.length === 0) return true;
  try {
    const candidate = new URL(origin);
    return allowedOrigins.some((allowed) => {
      try {
        const expected = new URL(allowed);
        const expectedPort = expected.port || (expected.protocol === 'https:' ? '443' : '80');
        const candidatePort = candidate.port || (candidate.protocol === 'https:' ? '443' : '80');
        return expected.protocol === candidate.protocol && expectedPort === candidatePort &&
          (expected.hostname.startsWith('*.') ? candidate.hostname.endsWith(expected.hostname.slice(1)) : expected.hostname === candidate.hostname);
      } catch { return false; }
    });
  } catch { return false; }
}

export async function validateUrlSafety(input: string, policy: UrlSafetyPolicy = {}): Promise<UrlSafetyResult> {
  const maxLength = policy.maxUrlLength ?? 2048;
  if (typeof input !== 'string' || input.trim() === '') return { ok: false, code: 'invalid-url', message: 'URL must be a non-empty string.', input };
  if (input.length > maxLength) return { ok: false, code: 'url-too-long', message: 'URL exceeds the configured length limit.', input };
  let url: URL;
  try { url = new URL(input.trim()); } catch { return { ok: false, code: 'invalid-url', message: 'URL is not valid.', input }; }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return { ok: false, code: 'unsupported-protocol', message: 'Only HTTP and HTTPS URLs are allowed.', input };
  if (url.protocol === 'http:' && !policy.allowHttp) return { ok: false, code: 'http-disabled', message: 'HTTP targets are disabled; explicitly enable HTTP for a trusted fixture.', input };
  const port = url.port ? Number(url.port) : url.protocol === 'https:' ? 443 : 80;
  const ports = policy.allowedPorts ?? (policy.allowHttp ? [80, 443] : [443]);
  if (!ports.includes(port)) return { ok: false, code: 'unsupported-port', message: `Port ${port} is not allowed.`, input };
  const hostname = normalizedHostname(url.hostname);
  if (!originAllowed(url.origin, policy.allowedOrigins)) return { ok: false, code: 'origin-not-allowed', message: 'URL origin is not on the allowlist.', input };

  const literal = net.isIP(hostname) !== 0;
  let addresses: string[];
  if (literal) addresses = [hostname];
  else if (hostname === 'localhost' || hostname.endsWith('.localhost') || hostname === 'metadata.google.internal' || hostname === 'metadata') addresses = ['127.0.0.1'];
  else {
    try { addresses = await (policy.resolver ?? (async (host) => (await dns.lookup(host, { all: true })).map(({ address }) => address)))(hostname); }
    catch { return { ok: false, code: 'dns-failure', message: 'Hostname could not be resolved safely.', input }; }
  }
  const unsafeAddress = addresses.find((address) => isPrivateIp(address));
  const localhostAllowed = policy.allowLocalhost === true && (hostname === 'localhost' || hostname.endsWith('.localhost') || addresses.every(isLoopbackAddress));
  if (unsafeAddress && !policy.allowPrivateNetwork && !localhostAllowed) return { ok: false, code: 'private-address', message: `Host resolves to a private or reserved address (${unsafeAddress}).`, input };
  return { ok: true, url: normalizeUrl(url.toString()), origin: url.origin, hostname, addresses };
}

export class UrlSafetyError extends Error {
  constructor(public readonly result: UnsafeUrl) { super(result.message); this.name = 'UrlSafetyError'; }
}

export async function assertSafeUrl(input: string, policy: UrlSafetyPolicy = {}): Promise<SafeUrl> {
  const result = await validateUrlSafety(input, policy);
  if (!result.ok) throw new UrlSafetyError(result);
  return result;
}

export async function validateRedirectChain(urls: readonly string[], policy: UrlSafetyPolicy = {}): Promise<UrlSafetyResult> {
  if (urls.length === 0) return { ok: false, code: 'invalid-url', message: 'Redirect chain is empty.', input: '' };
  const first = await validateUrlSafety(urls[0]!, policy);
  if (!first.ok) return first;
  const origins = policy.allowedOrigins ?? [first.origin];
  for (const input of urls.slice(1)) {
    const result = await validateUrlSafety(input, { ...policy, allowedOrigins: origins });
    if (!result.ok) return result;
  }
  return first;
}
