import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { once } from 'node:events';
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
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('expired auth state is rejected before browser use', () => {
  assert.throws(() => assertAuthStateNotExpired('2020-01-01T00:00:00.000Z', Date.parse('2021-01-01T00:00:00.000Z')), (error) => error instanceof AuthStateError && error.code === 'auth-state-expired');
});

test('redaction removes auth material from headers, URLs, and nested log data', () => {
  assert.equal(redactUrl('https://example.test/path?token=opaque-value&view=summary'), 'https://example.test/path?token=%5BREDACTED%5D&view=summary');
  assert.deepEqual(redactHeaders({ Authorization: 'opaque-value', 'X-Trace': 'visible' }), { Authorization: '[REDACTED]', 'X-Trace': 'visible' });
  assert.deepEqual(redactLogData({ cookie: 'opaque-value', nested: { sessionId: 'opaque-value' }, label: 'visible' }), { cookie: '[REDACTED]', nested: { sessionId: '[REDACTED]' }, label: 'visible' });
  assert.deepEqual(redactPersistedAuthInput({ storageState: { cookies: [{ value: 'opaque-value' }] }, role: 'reviewer' }), { role: 'reviewer' });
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
