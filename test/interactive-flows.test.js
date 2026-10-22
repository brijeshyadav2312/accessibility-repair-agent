import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';
import {
  FlowValidationError,
  runInteractiveFlow,
  validateInteractiveFlow,
} from '../dist/index.js';

function fixture() {
  const requests = [];
  const server = createServer((request, response) => {
    requests.push(request.url);
    if (request.url === '/second') {
      response.writeHead(200, { 'content-type': 'text/html' });
      response.end('<!doctype html><html lang="en"><head><title>Second</title></head><body><main><h1>Second</h1></main></body></html>');
      return;
    }
    response.writeHead(200, { 'content-type': 'text/html' });
    response.end(`<!doctype html><html lang="en"><head><title>Fixture</title></head><body>
      <button id="open" aria-label="Open menu" onclick="document.querySelector('#menu').hidden=false">Open menu</button>
      <nav id="menu" hidden><a href="/second">Second</a></nav>
      <label>Search <input id="search"></label>
    </body></html>`);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
    const address = server.address();
    resolve({
      origin: `http://127.0.0.1:${address.port}`,
      requests,
      close: () => new Promise((done) => server.close(() => done())),
    });
  }));
}

function localPolicy(origin) {
  return { allowHttp: true, allowLocalhost: true, allowedPorts: [Number(new URL(origin).port)] };
}

test('versioned flow validation rejects unsupported, destructive, and arbitrary-code actions before execution', () => {
  assert.throws(() => validateInteractiveFlow({ id: 'bad', version: 2, startUrl: 'https://example.com', steps: [] }), FlowValidationError);
  assert.throws(() => validateInteractiveFlow({ id: 'bad', version: 1, startUrl: 'https://example.com', steps: [{ type: 'evaluate', code: 'alert(1)' }] }), /unsupported/);
  assert.throws(() => validateInteractiveFlow({ id: 'bad', version: 1, startUrl: 'https://example.com', steps: [{ type: 'click', locator: { role: 'button', name: 'Delete account' } }] }), /destructive/);
  assert.throws(() => validateInteractiveFlow({ id: 'bad', version: 1, startUrl: 'https://example.com', steps: [{ type: 'goto', url: 'javascript:alert(1)' }] }), /safe/);
});

test('flow runner performs safe actions and retains route/state-aware checkpoint findings', async () => {
  const fixtureServer = await fixture();
  try {
    const result = await runInteractiveFlow({
      id: 'menu-flow',
      version: 1,
      schemaVersion: 1,
      startUrl: `${fixtureServer.origin}/`,
      limits: { maxActions: 8, maxNavigationCount: 4, maxDurationMs: 20_000 },
      steps: [
        { type: 'click', locator: { role: 'button', name: 'Open menu' } },
        { type: 'scan', stateId: 'menu-open' },
        { type: 'fill', locator: { label: 'Search' }, value: 'accessible' },
        { type: 'goto', url: '/second' },
        { type: 'scan', stateId: 'second-route' },
      ],
    }, { urlPolicy: localPolicy(fixtureServer.origin) });
    assert.equal(result.status, 'completed');
    assert.deepEqual(result.checkpoints.map((scan) => scan.pages[0].stateId), ['menu-open', 'second-route']);
    assert.deepEqual(result.pages.map((page) => [page.url, page.stateId]), [
      [`${fixtureServer.origin}/`, 'menu-open'],
      [`${fixtureServer.origin}/second`, 'second-route'],
    ]);
    assert.equal(result.manifest.actions.every((action) => action.status === 'completed'), true);
    assert.equal(result.manifest.navigationCount, 2);
    assert.equal(result.manifest.errors.length, 0);
  } finally {
    await fixtureServer.close();
  }
});

test('flow runner rejects external goto during preflight and honors abort signals', async () => {
  const fixtureServer = await fixture();
  try {
    await assert.rejects(() => runInteractiveFlow({
      id: 'external-flow', version: 1, startUrl: `${fixtureServer.origin}/`,
      steps: [{ type: 'goto', url: 'https://outside.example/unsafe' }],
    }, { urlPolicy: localPolicy(fixtureServer.origin) }), (error) => error?.code === 'cross-origin');
    assert.deepEqual(fixtureServer.requests, []);

    const controller = new AbortController();
    controller.abort();
    const result = await runInteractiveFlow({ id: 'aborted-flow', version: 1, startUrl: `${fixtureServer.origin}/`, steps: [] }, {
      urlPolicy: localPolicy(fixtureServer.origin), signal: controller.signal,
    });
    assert.equal(result.manifest.status, 'aborted');
    assert.equal(result.manifest.errors[0].code, 'flow-aborted');
    assert.deepEqual(fixtureServer.requests, []);
  } finally {
    await fixtureServer.close();
  }
});
