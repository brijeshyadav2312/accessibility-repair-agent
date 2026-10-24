import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { once } from 'node:events';
import { chromium } from 'playwright';
import {
  AuthStateError,
  assertAuthStateNotExpired,
  classifyAuthFailure,
  crawlSite,
  redactHeaders,
  redactLogData,
  redactPersistedAuthInput,
  redactUrl,
  resolveAuthState,
  runInteractiveFlow,
  scanPage,
  scanPageInContext,
  validateSessionStorageSetup,
  validateLocalAuthStatePath,
} from '../dist/index.js';

const state = { cookies: [], origins: [] };

async function authFixture() {
  const server = createServer((request, response) => {
    const authorized = request.headers.cookie?.includes('session=valid') === true;
    if (request.url === '/private' && !authorized) {
      response.writeHead(302, { location: '/login?state=opaque-secret' });
      response.end();
      return;
    }
    if (request.url?.startsWith('/login')) {
      response.writeHead(200, { 'content-type': 'text/html' });
      response.end('<!doctype html><html lang="en"><head><title>Sign in</title></head><body><main><h1>Sign in</h1><p>Authentication required</p></main></body></html>');
      return;
    }
    if (request.url === '/mfa' || request.url === '/captcha') {
      response.writeHead(200, { 'content-type': 'text/html' });
      response.end(`<!doctype html><html lang="en"><head><title>Challenge</title></head><body><main><h1>${request.url === '/mfa' ? 'Multi-factor authentication required' : 'Please complete CAPTCHA'}</h1></main></body></html>`);
      return;
    }
    if (request.url === '/unauthorized') {
      response.writeHead(401, { 'content-type': 'text/html' });
      response.end('<!doctype html><html lang="en"><head><title>Unauthorized</title></head><body><main><h1>Unauthorized</h1></main></body></html>');
      return;
    }
    if (request.url === '/storage-private') {
      response.writeHead(200, { 'content-type': 'text/html' });
      response.end(`<!doctype html><html lang="en"><head><title>Storage protected</title></head><body><main id="content">Loading</main><script>const authorized = localStorage.getItem('auth') === 'valid' && sessionStorage.getItem('mode') === 'user'; document.querySelector('#content').textContent = authorized ? 'Private area' : 'Sign in required';</script></body></html>`);
      return;
    }
    response.writeHead(200, { 'content-type': 'text/html' });
    response.end('<!doctype html><html lang="en"><head><title>Private</title></head><body><main><h1>Private area</h1><p>Accessible content.</p></main></body></html>');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  const origin = `http://127.0.0.1:${address.port}`;
  return { origin, close: () => new Promise((resolve) => server.close(resolve)) };
}

function localAuthState() {
  return { cookies: [{ name: 'session', value: 'valid', domain: '127.0.0.1', path: '/', expires: -1, httpOnly: true, secure: false, sameSite: 'Lax' }], origins: [] };
}

test('local auth-state paths require an explicit in-root file and reject remote/outside paths', async () => {
  const root = await mkdtemp(join(tmpdir(), 'auth-state-'));
  try {
    const file = join(root, 'state.json');
    await writeFile(file, JSON.stringify(state));
    assert.equal(validateLocalAuthStatePath(file, root), file);
    assert.throws(() => validateLocalAuthStatePath(join(root, '..', 'outside.json'), root), (error) => error instanceof AuthStateError && error.code === 'storage-state-outside-root');
    assert.throws(() => validateLocalAuthStatePath('https://example.test/state.json', root), (error) => error instanceof AuthStateError && error.code === 'remote-storage-state');
    const resolved = await resolveAuthState({ storageState: file, allowedLocalRoot: root, role: { id: 'reviewer', name: 'Reviewer' }, expiresAt: Date.now() + 60_000 });
    assert.equal(resolved.metadata.roleId, 'reviewer');
    assert.equal(resolved.metadata.roleName, 'Reviewer');
    assert.equal(resolved.metadata.source, 'path');
    const wrappedFile = join(root, 'wrapped.json');
    await writeFile(wrappedFile, JSON.stringify({ storageState: state, expiresAt: '2099-01-01T00:00:00.000Z' }));
    const wrapped = await resolveAuthState({ storageState: wrappedFile, allowedLocalRoot: root });
    assert.equal(wrapped.metadata.expiresAt, '2099-01-01T00:00:00.000Z');
    await writeFile(join(root, 'bad-expiry.json'), JSON.stringify({ storageState: state, expiresAt: {} }));
    await assert.rejects(() => resolveAuthState({ storageState: join(root, 'bad-expiry.json'), allowedLocalRoot: root }), (error) => error instanceof AuthStateError && error.code === 'invalid-expiry');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('expired auth state is rejected before browser use', () => {
  assert.throws(() => assertAuthStateNotExpired('2020-01-01T00:00:00.000Z', Date.parse('2021-01-01T00:00:00.000Z')), (error) => error instanceof AuthStateError && error.code === 'auth-state-expired');
  assert.throws(() => validateSessionStorageSetup([{ origin: 'https://example.test', entries: [], script: 'alert(1)' }]), (error) => error instanceof AuthStateError && error.code === 'invalid-session-storage');
});

test('redaction removes auth material from headers, URLs, and nested log data', () => {
  assert.equal(redactUrl('https://example.test/path?token=opaque-value&view=summary'), 'https://example.test/path?token=%5BREDACTED%5D&view=summary');
  assert.deepEqual(redactHeaders({ Authorization: 'opaque-value', 'X-Trace': 'visible' }), { Authorization: '[REDACTED]', 'X-Trace': 'visible' });
  assert.deepEqual(redactLogData({ cookie: 'opaque-value', nested: { sessionId: 'opaque-value' }, label: 'visible' }), { cookie: '[REDACTED]', nested: { sessionId: '[REDACTED]' }, label: 'visible' });
  assert.deepEqual(redactPersistedAuthInput({ storageState: { cookies: [{ value: 'opaque-value' }] }, role: 'reviewer' }), { role: 'reviewer' });
  const persisted = redactPersistedAuthInput({ authState: { sessionStorage: [{ origin: 'https://example.test', entries: [{ name: 'session-token', value: 'opaque-value' }] }] } });
  assert.doesNotMatch(JSON.stringify(persisted), /opaque-value/);
  assert.equal(persisted.authState.sessionStorage[0].entries[0].value, '[REDACTED]');
});

test('auth failures are classified without retaining raw page text', () => {
  assert.equal(classifyAuthFailure({ url: 'https://example.test/login?state=opaque-value' }).code, 'auth-login-redirect');
  assert.equal(classifyAuthFailure({ text: 'Multi-factor authentication required' }).code, 'auth-mfa-required');
  assert.equal(classifyAuthFailure({ text: 'Please complete CAPTCHA' }).code, 'auth-captcha-required');
  const failure = classifyAuthFailure({ status: 401, text: 'private detail' });
  assert.equal(failure.code, 'auth-unauthorized');
  assert.doesNotMatch(failure.message, /private detail/);
});

test('authenticated scans apply local state, preserve role identity, and keep raw values out of metadata', async () => {
  const fixture = await authFixture();
  try {
    const result = await scanPage({
      url: `${fixture.origin}/private`,
      storageState: localAuthState(),
      role: 'user',
      urlPolicy: { allowHttp: true, allowLocalhost: true, allowedPorts: [Number(new URL(fixture.origin).port)] },
    });
    assert.equal(result.status, 'completed');
    assert.equal(result.metadata.authRoleId, 'user');
    assert.equal(result.metadata.authStateSource, 'memory');
    assert.doesNotMatch(JSON.stringify(result.metadata), /opaque-secret|valid/);
  } finally {
    await fixture.close();
  }
});

test('new browser contexts apply localStorage and declarative sessionStorage before page scripts run', async () => {
  const fixture = await authFixture();
  try {
    const result = await scanPage({
      url: `${fixture.origin}/storage-private`,
      storageState: { cookies: [], origins: [{ origin: fixture.origin, localStorage: [{ name: 'auth', value: 'valid' }] }] },
      sessionStorage: [{ origin: fixture.origin, entries: [{ name: 'mode', value: 'user' }] }],
      role: 'storage-user',
      urlPolicy: { allowHttp: true, allowLocalhost: true, allowedPorts: [Number(new URL(fixture.origin).port)] },
    });
    assert.equal(result.status, 'completed');
    assert.equal(result.metadata.authRoleId, 'storage-user');
  } finally {
    await fixture.close();
  }
});

test('missing authentication is classified as a login redirect without retaining secret query data', async () => {
  const fixture = await authFixture();
  try {
    const result = await scanPage({
      url: `${fixture.origin}/private`,
      role: 'user',
      urlPolicy: { allowHttp: true, allowLocalhost: true, allowedPorts: [Number(new URL(fixture.origin).port)] },
    });
    assert.equal(result.status, 'failed');
    assert.equal(result.errors[0].code, 'auth-login-redirect');
    assert.doesNotMatch(result.errors[0].message, /opaque-secret/);
  } finally {
    await fixture.close();
  }
});

test('scanner classifies MFA, CAPTCHA, and HTTP authorization failures', async () => {
  const fixture = await authFixture();
  const policy = { allowHttp: true, allowLocalhost: true, allowedPorts: [Number(new URL(fixture.origin).port)] };
  try {
    for (const [path, code] of [['/mfa', 'auth-mfa-required'], ['/captcha', 'auth-captcha-required'], ['/unauthorized', 'auth-unauthorized']]) {
      const result = await scanPage({ url: `${fixture.origin}${path}`, role: 'user', urlPolicy: policy });
      assert.equal(result.status, 'failed');
      assert.equal(result.errors[0].code, code);
    }
  } finally {
    await fixture.close();
  }
});

test('interactive flows surface classified authentication failures in the manifest', async () => {
  const fixture = await authFixture();
  try {
    const result = await runInteractiveFlow({ id: 'mfa-flow', version: 1, startUrl: `${fixture.origin}/mfa`, steps: [] }, {
      role: 'user',
      urlPolicy: { allowHttp: true, allowLocalhost: true, allowedPorts: [Number(new URL(fixture.origin).port)] },
    });
    assert.equal(result.status, 'failed');
    assert.equal(result.manifest.errors[0].code, 'flow-auth-mfa-required');
  } finally {
    await fixture.close();
  }
});

test('expired state fails before navigation and declarative session storage is accepted', async () => {
  const fixture = await authFixture();
  try {
    const expired = await scanPage({
      url: `${fixture.origin}/private`,
      storageState: localAuthState(),
      expiresAt: '2020-01-01T00:00:00.000Z',
      urlPolicy: { allowHttp: true, allowLocalhost: true, allowedPorts: [Number(new URL(fixture.origin).port)] },
    });
    assert.equal(expired.status, 'failed');
    assert.equal(expired.errors[0].code, 'auth-auth-state-expired');

    const session = await scanPage({
      url: `${fixture.origin}/private`,
      sessionStorage: [{ origin: fixture.origin, entries: [{ name: 'mode', value: 'user' }] }],
      urlPolicy: { allowHttp: true, allowLocalhost: true, allowedPorts: [Number(new URL(fixture.origin).port)] },
    });
    assert.equal(session.metadata.authStateSessionStorageOrigins, 1);
  } finally {
    await fixture.close();
  }
});

test('caller-owned scan rejects malformed auth state with a classified auth error', async () => {
  const fixture = await authFixture();
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  try {
    const result = await scanPageInContext(page, {
      url: `${fixture.origin}/`,
      storageState: { cookies: [{}], origins: [] },
      urlPolicy: { allowHttp: true, allowLocalhost: true, allowedPorts: [Number(new URL(fixture.origin).port)] },
    });
    assert.equal(result.status, 'failed');
    assert.equal(result.errors[0].code, 'auth-invalid-storage-state');
  } finally {
    await page.close();
    await browser.close();
    await fixture.close();
  }
});

test('bounded crawl keeps authentication values out of its manifest configuration', async () => {
  const fixture = await authFixture();
  try {
    const result = await crawlSite({
      startUrls: [`${fixture.origin}/private`],
      linkDiscovery: 'explicit',
      maxPages: 1,
      maxDepth: 0,
      storageState: localAuthState(),
      role: 'admin',
      urlPolicy: { allowHttp: true, allowLocalhost: true, allowedPorts: [Number(new URL(fixture.origin).port)] },
    });
    assert.equal(result.status, 'completed');
    assert.doesNotMatch(JSON.stringify(result.manifest), /valid/);
    assert.equal(result.manifest.config.role, 'admin');
    assert.equal(result.metadata.authRoleId, 'admin');
  } finally {
    await fixture.close();
  }
});

test('authenticated interactive flow retains role metadata and checkpoint state without exposing storage values', async () => {
  const fixture = await authFixture();
  try {
    const result = await runInteractiveFlow({
      id: 'private-check',
      version: 1,
      startUrl: `${fixture.origin}/private`,
      authState: { storageState: localAuthState(), role: { id: 'admin', name: 'Administrator' } },
      steps: [{ type: 'scan', stateId: 'private-home' }],
    }, { urlPolicy: { allowHttp: true, allowLocalhost: true, allowedPorts: [Number(new URL(fixture.origin).port)] } });
    assert.equal(result.status, 'completed');
    assert.equal(result.pages[0].stateId, 'private-home');
    assert.equal(result.metadata.authRoleId, 'admin');
    assert.equal(result.metadata.authRoleName, 'Administrator');
    assert.doesNotMatch(JSON.stringify(result), /opaque-secret/);
  } finally {
    await fixture.close();
  }
});

test('caller-owned pages receive cookies, localStorage, and sessionStorage declarations', async () => {
  const fixture = await authFixture();
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await page.goto(`${fixture.origin}/`);
    const result = await scanPageInContext(page, {
      url: `${fixture.origin}/`,
      alreadyNavigated: true,
      storageState: { cookies: [{ name: 'session', value: 'valid', domain: '127.0.0.1', path: '/', expires: -1, httpOnly: true, secure: false, sameSite: 'Lax' }], origins: [{ origin: fixture.origin, localStorage: [{ name: 'auth', value: 'valid' }] }] },
      sessionStorage: [{ origin: fixture.origin, entries: [{ name: 'mode', value: 'user' }] }],
      role: 'caller-owned',
      urlPolicy: { allowHttp: true, allowLocalhost: true, allowedPorts: [Number(new URL(fixture.origin).port)] },
    });
    assert.equal(result.status, 'completed');
    assert.equal(result.metadata.authRoleId, 'caller-owned');
    assert.deepEqual(await page.evaluate(() => ({ local: localStorage.getItem('auth'), session: sessionStorage.getItem('mode') })), { local: 'valid', session: 'user' });
    const flow = await runInteractiveFlow({
      id: 'caller-owned-auth',
      version: 1,
      startUrl: `${fixture.origin}/private`,
      steps: [{ type: 'scan', stateId: 'private' }],
    }, {
      page,
      authState: { storageState: localAuthState(), role: 'caller-flow' },
      urlPolicy: { allowHttp: true, allowLocalhost: true, allowedPorts: [Number(new URL(fixture.origin).port)] },
    });
    assert.equal(flow.status, 'completed');
    assert.equal(flow.metadata.authRoleId, 'caller-flow');
  } finally {
    await page.close();
    await context.close();
    await browser.close();
    await fixture.close();
  }
});
