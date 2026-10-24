import { readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import type { BrowserContext, Page } from 'playwright';

export interface StorageStateCookie {
  name: string;
  value: string;
  domain: string;
  path: string;
  expires: number;
  httpOnly: boolean;
  secure: boolean;
  sameSite: 'Strict' | 'Lax' | 'None';
}

export interface StorageStateOrigin {
  origin: string;
  localStorage: Array<{ name: string; value: string }>;
}

/** The JSON subset accepted by Playwright's browserContext.storageState option. */
export interface StorageState {
  cookies: StorageStateCookie[];
  origins: StorageStateOrigin[];
}

export type StorageStateSource = string | StorageState;
export type RoleIdentity = string | { id: string; name?: string; description?: string; scopes?: string[] };

export interface SessionStorageEntry {
  name: string;
  value: string;
}

/** Declarative sessionStorage setup. It intentionally has no script/eval field. */
export interface SessionStorageSetup {
  origin: string;
  entries: SessionStorageEntry[];
}

export interface AuthStateOptions {
  storageState?: StorageStateSource;
  allowedLocalRoot?: string;
  role?: RoleIdentity;
  expiresAt?: string | number;
  sessionStorage?: SessionStorageSetup[];
}

export interface AuthStateMetadata {
  roleId?: string;
  roleName?: string;
  expiresAt?: string;
  source: 'path' | 'memory';
  sessionStorageOrigins: number;
}

export interface ResolvedAuthState {
  storageState: StorageState;
  metadata: AuthStateMetadata;
  sessionStorage: SessionStorageSetup[];
}

export type AuthFailureCode =
  | 'auth-login-redirect'
  | 'auth-mfa-required'
  | 'auth-captcha-required'
  | 'auth-unauthorized'
  | 'auth-session-expired';

export interface AuthFailure {
  code: AuthFailureCode;
  message: string;
  url?: string;
  status?: number;
}

export class AuthStateError extends Error {
  constructor(public readonly code: string, message: string) {
    super(message);
    this.name = 'AuthStateError';
  }
}

const SECRET_KEY = /(?:authorization|cookie|set-cookie|token|secret|password|passwd|api[-_]?key|client[-_]?secret|session|csrf|xsrf|credential|assertion|otp|one[-_]?time)/i;
const SENSITIVE_QUERY = /(?:token|key|secret|password|passwd|auth|code|state|nonce|session|sid|csrf|xsrf|assertion|credential)/i;
const LOGIN_TEXT = /(?:log\s*in|sign\s*in|sign-in|authenticate|authentication required|session expired|unauthorized|access denied)/i;
const MFA_TEXT = /(?:multi[- ]?factor|two[- ]factor|2fa|mfa|one[- ]time password|verification code|security code|authenticator app)/i;
const CAPTCHA_TEXT = /(?:captcha|recaptcha|hcaptcha|human verification|verify you are human)/i;
const LOGIN_PATH = /(?:\/login(?:\b|\/)|\/signin(?:\b|\/)|\/sign-in(?:\b|\/)|\/authenticate(?:\b|\/)|\/auth\/(?:login|signin))/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function roleParts(role: RoleIdentity | undefined): { id?: string; name?: string } {
  if (role === undefined) return {};
  if (typeof role === 'string') {
    if (!/^[A-Za-z][A-Za-z0-9_.:-]{0,63}$/.test(role)) throw new AuthStateError('invalid-role', 'Auth role must be a short stable identifier.');
    return { id: role };
  }
  if (!isRecord(role) || typeof role.id !== 'string' || !/^[A-Za-z][A-Za-z0-9_.:-]{0,63}$/.test(role.id)) throw new AuthStateError('invalid-role', 'Auth role id must be a short stable identifier.');
  if (role.name !== undefined && (typeof role.name !== 'string' || role.name.length > 160)) throw new AuthStateError('invalid-role', 'Auth role name must be a short string.');
  if (role.description !== undefined && (typeof role.description !== 'string' || role.description.length > 512)) throw new AuthStateError('invalid-role', 'Auth role description must be a short string.');
  if (role.scopes !== undefined && (!Array.isArray(role.scopes) || role.scopes.some((scope) => typeof scope !== 'string' || scope.length > 128))) throw new AuthStateError('invalid-role', 'Auth role scopes must contain short strings.');
  return { id: role.id, ...(role.name === undefined ? {} : { name: role.name }) };
}

function expiryValue(value: string | number | undefined): string | undefined {
  if (value === undefined) return undefined;
  const date = typeof value === 'number' ? new Date(value) : new Date(value);
  if (!Number.isFinite(date.getTime())) throw new AuthStateError('invalid-expiry', 'Auth state expiry metadata is not a valid date.');
  return date.toISOString();
}

export function assertAuthStateNotExpired(expiresAt: string | number | undefined, now = Date.now()): string | undefined {
  const normalized = expiryValue(expiresAt);
  if (normalized && Date.parse(normalized) <= now) throw new AuthStateError('auth-state-expired', 'Auth state has expired.');
  return normalized;
}

function validateCookie(cookie: unknown, index: number): StorageStateCookie {
  if (!isRecord(cookie) || typeof cookie.name !== 'string' || typeof cookie.value !== 'string' || typeof cookie.domain !== 'string' || typeof cookie.path !== 'string') throw new AuthStateError('invalid-storage-state', `Storage state cookie ${index} is invalid.`);
  if (cookie.name.length > 512 || cookie.value.length > 1_000_000 || cookie.domain.length > 512 || cookie.path.length > 4096) throw new AuthStateError('invalid-storage-state', `Storage state cookie ${index} is oversized.`);
  if (cookie.expires !== undefined && (typeof cookie.expires !== 'number' || !Number.isFinite(cookie.expires))) throw new AuthStateError('invalid-storage-state', `Storage state cookie ${index} has an invalid expiry.`);
  if (cookie.sameSite !== undefined && !['Strict', 'Lax', 'None'].includes(String(cookie.sameSite))) throw new AuthStateError('invalid-storage-state', `Storage state cookie ${index} has an invalid SameSite value.`);
  return {
    name: cookie.name,
    value: cookie.value,
    domain: cookie.domain,
    path: cookie.path,
    expires: typeof cookie.expires === 'number' ? cookie.expires : -1,
    httpOnly: cookie.httpOnly === true,
    secure: cookie.secure === true,
    sameSite: cookie.sameSite === 'Strict' || cookie.sameSite === 'None' ? cookie.sameSite : 'Lax',
  };
}

export function validateStorageState(value: unknown): StorageState {
  if (!isRecord(value) || !Array.isArray(value.cookies) || !Array.isArray(value.origins)) throw new AuthStateError('invalid-storage-state', 'Storage state must contain cookies and origins arrays.');
  if (value.cookies.length > 10_000 || value.origins.length > 1_000) throw new AuthStateError('invalid-storage-state', 'Storage state is too large.');
  const cookies = value.cookies.map(validateCookie);
  const origins = value.origins.map((origin, index) => {
    if (!isRecord(origin) || typeof origin.origin !== 'string') throw new AuthStateError('invalid-storage-state', `Storage state origin ${index} is invalid.`);
    let parsed: URL;
    try { parsed = new URL(origin.origin); } catch { throw new AuthStateError('invalid-storage-state', `Storage state origin ${index} is invalid.`); }
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash) throw new AuthStateError('invalid-storage-state', `Storage state origin ${index} must be an HTTP(S) origin.`);
    if (origin.localStorage !== undefined && (!Array.isArray(origin.localStorage) || origin.localStorage.some((entry) => !isRecord(entry) || typeof entry.name !== 'string' || typeof entry.value !== 'string'))) throw new AuthStateError('invalid-storage-state', `Storage state origin ${index} localStorage is invalid.`);
    return { origin: parsed.origin, localStorage: (origin.localStorage ?? []) as Array<{ name: string; value: string }> };
  });
  return { cookies, origins };
}

export function validateSessionStorageSetup(value: unknown): SessionStorageSetup[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 100) throw new AuthStateError('invalid-session-storage', 'sessionStorage must be a bounded array of declarations.');
  return value.map((declaration, index) => {
    if (!isRecord(declaration) || typeof declaration.origin !== 'string' || !Array.isArray(declaration.entries) || Object.keys(declaration).some((key) => !['origin', 'entries'].includes(key))) throw new AuthStateError('invalid-session-storage', `Session storage declaration ${index} is invalid.`);
    let origin: URL;
    try { origin = new URL(declaration.origin); } catch { throw new AuthStateError('invalid-session-storage', `Session storage declaration ${index} has an invalid origin.`); }
    if (!['http:', 'https:'].includes(origin.protocol) || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash) throw new AuthStateError('invalid-session-storage', `Session storage declaration ${index} must use an HTTP(S) origin.`);
    if (declaration.entries.length > 1_000 || declaration.entries.some((entry) => !isRecord(entry) || typeof entry.name !== 'string' || typeof entry.value !== 'string' || entry.name.length > 512 || entry.value.length > 1_000_000)) throw new AuthStateError('invalid-session-storage', `Session storage declaration ${index} entries are invalid.`);
    return { origin: origin.origin, entries: declaration.entries as SessionStorageEntry[] };
  });
}

export function validateLocalAuthStatePath(input: string, allowedLocalRoot: string): string {
  if (typeof input !== 'string' || input.trim() === '') throw new AuthStateError('invalid-storage-state-path', 'Auth storageState path must be a non-empty local path.');
  if (typeof allowedLocalRoot !== 'string' || allowedLocalRoot.trim() === '' || !path.isAbsolute(allowedLocalRoot)) throw new AuthStateError('invalid-auth-root', 'An explicit absolute allowedLocalRoot is required for file-backed auth state.');
  if (/^[A-Za-z][A-Za-z0-9+.-]*:\/\//.test(input.trim()) || input.startsWith('\\\\')) throw new AuthStateError('remote-storage-state', 'Remote storageState URLs and UNC paths are not allowed.');
  const root = path.resolve(allowedLocalRoot);
  const candidate = path.resolve(input);
  const relative = path.relative(root, candidate);
  if (relative === '' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) throw new AuthStateError('storage-state-outside-root', 'Auth storageState path is outside the explicit allowedLocalRoot.');
  return candidate;
}

function unwrapState(value: unknown): { storageState: StorageState; expiresAt?: string | number } {
  if (isRecord(value) && 'storageState' in value && isRecord(value.storageState)) return { storageState: validateStorageState(value.storageState), ...(value.expiresAt === undefined ? {} : { expiresAt: value.expiresAt as string | number }) };
  return { storageState: validateStorageState(value) };
}

export async function resolveAuthState(options: AuthStateOptions | undefined, now = Date.now()): Promise<ResolvedAuthState | undefined> {
  if (!options) return undefined;
  const role = roleParts(options.role);
  const sessionStorage = validateSessionStorageSetup(options.sessionStorage);
  if (options.storageState === undefined && role.id === undefined && sessionStorage.length === 0 && options.expiresAt === undefined) return undefined;
  let raw: unknown;
  let source: 'path' | 'memory' = 'memory';
  let fileExpiry: string | number | undefined;
  if (typeof options.storageState === 'string') {
    const file = validateLocalAuthStatePath(options.storageState, options.allowedLocalRoot ?? '');
    let canonical: string;
    try { canonical = await realpath(file); } catch { throw new AuthStateError('storage-state-unreadable', 'Auth storageState file could not be read.'); }
    const root = await realpath(path.resolve(options.allowedLocalRoot!)).catch(() => undefined);
    if (!root || (path.relative(root, canonical) === '' || path.relative(root, canonical).startsWith(`..${path.sep}`) || path.isAbsolute(path.relative(root, canonical)))) throw new AuthStateError('storage-state-outside-root', 'Auth storageState file resolves outside the explicit allowedLocalRoot.');
    try { raw = JSON.parse(await readFile(canonical, 'utf8')) as unknown; } catch { throw new AuthStateError('invalid-storage-state', 'Auth storageState file is not valid JSON.'); }
    source = 'path';
  } else if (options.storageState !== undefined) {
    raw = options.storageState;
    source = 'memory';
  }
  const unwrapped = raw === undefined ? { storageState: { cookies: [], origins: [] } as StorageState } : unwrapState(raw);
  fileExpiry = unwrapped.expiresAt;
  const expiresAt = assertAuthStateNotExpired(options.expiresAt ?? fileExpiry, now);
  return {
    storageState: unwrapped.storageState,
    sessionStorage,
    metadata: { source, sessionStorageOrigins: sessionStorage.length, ...(role.id === undefined ? {} : { roleId: role.id }), ...(role.name === undefined ? {} : { roleName: role.name }), ...(expiresAt === undefined ? {} : { expiresAt }) },
  };
}

export function authMetadataFields(metadata: AuthStateMetadata | undefined): Record<string, string | number | boolean> {
  if (!metadata) return {};
  return {
    authStateSource: metadata.source,
    authStateSessionStorageOrigins: metadata.sessionStorageOrigins,
    ...(metadata.roleId === undefined ? {} : { authRoleId: metadata.roleId }),
    ...(metadata.roleName === undefined ? {} : { authRoleName: metadata.roleName }),
    ...(metadata.expiresAt === undefined ? {} : { authStateExpiresAt: metadata.expiresAt }),
  };
}

export function redactCookie(cookie: unknown): unknown {
  if (!isRecord(cookie)) return '[REDACTED]';
  return { ...cookie, ...(Object.hasOwn(cookie, 'value') ? { value: '[REDACTED]' } : {}) };
}

export function redactHeaders(headers: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(headers).map(([key, value]) => [key, SECRET_KEY.test(key) ? '[REDACTED]' : typeof value === 'string' ? redactUrl(value) : value]));
}

export function redactUrl(input: string): string {
  try {
    const url = new URL(input);
    url.username = '';
    url.password = '';
    for (const key of Array.from(url.searchParams.keys())) if (SENSITIVE_QUERY.test(key)) url.searchParams.set(key, '[REDACTED]');
    if (url.hash) url.hash = '[REDACTED]';
    return url.toString();
  } catch {
    return input.replace(/([?&](?:token|key|secret|password|auth|code|state|nonce|session|sid)=[^&\s]*)/gi, (match) => `${match.slice(0, match.indexOf('=') + 1)}[REDACTED]`);
  }
}

export function redactLogData(value: unknown, keyHint = ''): unknown {
  if (SECRET_KEY.test(keyHint)) return '[REDACTED]';
  if (typeof value === 'string') return redactUrl(value);
  if (Array.isArray(value)) return value.map((entry) => redactLogData(entry));
  if (isRecord(value)) return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, redactLogData(entry, key)]));
  return value;
}

/** Removes browser storage values before a job/manifest is written to ordinary durable storage. */
export function redactPersistedAuthInput<T>(value: T): T {
  const visit = (entry: unknown, keyHint = ''): unknown => {
    if (keyHint === 'storageState' && typeof entry === 'object' && entry !== null) return undefined;
    if (keyHint === 'sessionStorage' && Array.isArray(entry)) {
      return entry.map((declaration) => {
        if (!isRecord(declaration) || !Array.isArray(declaration.entries)) return '[REDACTED]';
        return {
          ...(typeof declaration.origin === 'string' ? { origin: declaration.origin } : {}),
          entries: declaration.entries.map((item) => isRecord(item) ? {
            ...(typeof item.name === 'string' ? { name: item.name } : {}),
            value: '[REDACTED]',
          } : '[REDACTED]'),
        };
      });
    }
    if (Array.isArray(entry)) return entry.map((item) => visit(item));
    if (isRecord(entry)) {
      const output: Record<string, unknown> = {};
      for (const [key, child] of Object.entries(entry)) {
        const safe = visit(child, key);
        if (safe !== undefined) output[key] = safe;
      }
      return output;
    }
    return entry;
  };
  return visit(value) as T;
}

export function classifyAuthFailure(input: { url?: string; status?: number; text?: string; title?: string; error?: unknown }): AuthFailure | undefined {
  const url = input.url;
  const text = `${input.title ?? ''} ${input.text ?? ''}`;
  if (input.status === 401 || input.status === 403) return { code: 'auth-unauthorized', message: `Authentication was rejected (${input.status}).`, ...(url === undefined ? {} : { url: redactUrl(url) }), status: input.status };
  if (CAPTCHA_TEXT.test(text)) return { code: 'auth-captcha-required', message: 'A CAPTCHA or human-verification challenge blocked authenticated scanning.', ...(url === undefined ? {} : { url: redactUrl(url) }), ...(input.status === undefined ? {} : { status: input.status }) };
  if (MFA_TEXT.test(text)) return { code: 'auth-mfa-required', message: 'Multi-factor authentication is required to continue authenticated scanning.', ...(url === undefined ? {} : { url: redactUrl(url) }), ...(input.status === undefined ? {} : { status: input.status }) };
  if (url && LOGIN_PATH.test(url)) return { code: 'auth-login-redirect', message: 'Authenticated navigation redirected to a login endpoint.', url: redactUrl(url), ...(input.status === undefined ? {} : { status: input.status }) };
  if (LOGIN_TEXT.test(text)) return { code: 'auth-session-expired', message: 'The authenticated session appears to be expired or unauthenticated.', ...(url === undefined ? {} : { url: redactUrl(url) }), ...(input.status === undefined ? {} : { status: input.status }) };
  return undefined;
}

export async function classifyPageAuthFailure(page: Page, status?: number): Promise<AuthFailure | undefined> {
  const url = page.url();
  const text = await page.locator('body').innerText({ timeout: 1_000 }).catch(() => '');
  const title = await page.title().catch(() => '');
  return classifyAuthFailure({ url, ...(status === undefined ? {} : { status }), text, title });
}

export async function applySessionStorageSetup(target: BrowserContext | Page, declarations: readonly SessionStorageSetup[]): Promise<void> {
  if (declarations.length === 0) return;
  const addInitScript = target.addInitScript.bind(target);
  await addInitScript(({ declarations: configured }: { declarations: SessionStorageSetup[] }) => {
    const declaration = configured.find((entry) => entry.origin === window.location.origin);
    if (!declaration) return;
    for (const entry of declaration.entries) window.sessionStorage.setItem(entry.name, entry.value);
  }, { declarations: declarations as SessionStorageSetup[] });
  if ('url' in target) {
    const page = target as Page;
    const currentUrl = page.url();
    let currentOrigin = '';
    try { currentOrigin = currentUrl ? new URL(currentUrl).origin : ''; } catch { /* about:blank and non-network pages have no matching declaration */ }
    const declaration = declarations.find((entry) => entry.origin === currentOrigin);
    if (declaration) await page.evaluate((entries: SessionStorageEntry[]) => {
      for (const entry of entries) window.sessionStorage.setItem(entry.name, entry.value);
    }, declaration.entries);
  }
}

/** Applies the localStorage portion of storageState to a caller-owned page without running caller code. */
export async function applyStorageStateToPage(page: Page, storageState: StorageState): Promise<void> {
  await page.context().addCookies(storageState.cookies);
  await page.addInitScript(({ origins }: { origins: StorageStateOrigin[] }) => {
    const entry = origins.find((candidate) => candidate.origin === window.location.origin);
    if (!entry) return;
    for (const item of entry.localStorage) window.localStorage.setItem(item.name, item.value);
  }, { origins: storageState.origins });
  const currentUrl = page.url();
  if (!currentUrl || currentUrl === 'about:blank') return;
  let currentOrigin: string;
  try { currentOrigin = new URL(currentUrl).origin; } catch { return; }
  const origin = storageState.origins.find((entry) => entry.origin === currentOrigin);
  if (!origin || origin.localStorage.length === 0) return;
  await page.evaluate((entries: Array<{ name: string; value: string }>) => {
    for (const entry of entries) window.localStorage.setItem(entry.name, entry.value);
  }, origin.localStorage);
}
