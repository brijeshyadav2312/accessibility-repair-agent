import { createServer } from 'node:http';
import { once } from 'node:events';

function writeResponse(response, status, body, headers = {}) {
  response.writeHead(status, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    ...headers,
  });
  response.end(body);
}

function escapeXml(value) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;');
}

function page(title, body) {
  return `<!doctype html><html lang="en"><head><title>${title}</title></head><body><main><h1>${title}</h1>${body}</main></body></html>`;
}

function urlset(urls) {
  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map((url) => `<url><loc>${escapeXml(url)}</loc></url>`).join('')}</urlset>`;
}

function sitemapIndex(urls) {
  return `<?xml version="1.0" encoding="UTF-8"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map((url) => `<sitemap><loc>${escapeXml(url)}</loc></sitemap>`).join('')}</sitemapindex>`;
}

async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Fixture server did not receive a TCP address.');
  return `http://127.0.0.1:${address.port}`;
}

/**
 * Starts deterministic local HTTP fixtures for bounded-crawler tests.
 * The fixture intentionally records every request so tests can prove that
 * skipped downloads and destructive actions were never fetched/submitted.
 */
export async function createBoundedCrawlerFixture() {
  const requests = [];
  const primary = createServer(async (request, response) => {
    const requestUrl = new URL(request.url ?? '/', 'http://127.0.0.1');
    const method = request.method ?? 'GET';
    requests.push({ server: 'primary', method, path: requestUrl.pathname, query: requestUrl.search });

    if (requestUrl.pathname === '/slow') {
      await new Promise((resolve) => setTimeout(resolve, 100));
      writeResponse(response, 200, page('Slow', '<p data-fixture="slow">Delayed deterministically.</p>'));
      return;
    }
    if (requestUrl.pathname === '/redirect') {
      response.writeHead(302, { location: '/same-origin' });
      response.end();
      return;
    }
    if (requestUrl.pathname === '/redirect-external') {
      response.writeHead(302, { location: `${externalOrigin}/external` });
      response.end();
      return;
    }
    if (requestUrl.pathname === '/download/report.pdf') {
      writeResponse(response, 200, '%PDF-fixture', { 'content-type': 'application/pdf', 'content-disposition': 'attachment; filename="report.pdf"' });
      return;
    }
    if (requestUrl.pathname === '/account/delete' || requestUrl.pathname === '/dangerous-delete') {
      writeResponse(response, 200, page('Destructive endpoint', '<p>This endpoint must never be reached by generic discovery.</p>'));
      return;
    }
    if (requestUrl.pathname === '/sitemap.xml') {
      writeResponse(response, 200, urlset([url('/'), url('/same-origin'), url('/nested/child'), url('/download/report.pdf')] ), { 'content-type': 'application/xml; charset=utf-8' });
      return;
    }
    if (requestUrl.pathname === '/sitemap-index.xml') {
      writeResponse(response, 200, sitemapIndex([url('/sitemap-part-1.xml'), url('/sitemap-part-2.xml'), 'https://outside.example.test/sitemap.xml']), { 'content-type': 'application/xml; charset=utf-8' });
      return;
    }
    if (requestUrl.pathname === '/sitemap-part-1.xml') {
      writeResponse(response, 200, urlset([url('/same-origin'), url('/nested/child')]), { 'content-type': 'application/xml; charset=utf-8' });
      return;
    }
    if (requestUrl.pathname === '/sitemap-part-2.xml') {
      writeResponse(response, 200, urlset([url('/nested/grandchild'), url('/redirect')]), { 'content-type': 'application/xml; charset=utf-8' });
      return;
    }
    if (requestUrl.pathname === '/malformed-sitemap.xml') {
      writeResponse(response, 200, '<?xml version="1.0"?><urlset><url><loc>/broken</loc></url>', { 'content-type': 'application/xml; charset=utf-8' });
      return;
    }
    if (requestUrl.pathname === '/robots.txt') {
      writeResponse(response, 200, 'User-agent: *\nDisallow: /nested\nAllow: /nested/child-public\n', { 'content-type': 'text/plain; charset=utf-8' });
      return;
    }
    if (requestUrl.pathname === '/simple') {
      writeResponse(response, 200, page('Simple root', '<a href="/simple-child">Same-origin child</a><a href="/simple-child#section">Fragment duplicate</a>'));
      return;
    }
    if (requestUrl.pathname === '/simple-child') {
      writeResponse(response, 200, page('Simple child', '<p>Reachable without external resources.</p>'));
      return;
    }
    if (requestUrl.pathname === '/same-origin') {
      writeResponse(response, 200, page('Same origin', `<p>Second page.</p><a href="/nested/child">Nested child</a><a href="/same-origin?utm_source=fixture">Tracking duplicate</a>`));
      return;
    }
    if (requestUrl.pathname === '/nested/child') {
      writeResponse(response, 200, page('Nested child', '<a href="/nested/grandchild">Grandchild</a>'));
      return;
    }
    if (requestUrl.pathname === '/nested/grandchild') {
      writeResponse(response, 200, page('Grandchild', '<p>Depth boundary.</p>'));
      return;
    }
    if (requestUrl.pathname === '/fixture') {
      writeResponse(response, 200, page('Fixture root', [
        '<a href="/same-origin">Same-origin page</a>',
        '<a href="/nested/child">Nested child</a>',
        '<a href="/redirect">Same-origin redirect</a>',
        '<a href="/redirect-external">Cross-origin redirect</a>',
        '<a href="https://outside.example.test/external">External origin</a>',
        '<a href="http://192.168.0.1/private">Private network</a>',
        '<a href="mailto:fixture@example.test">Unsupported mailto</a>',
        '<a href="javascript:void(0)">Unsupported javascript</a>',
        '<a href="ftp://outside.example.test/archive">Unsupported ftp</a>',
        '<a href="/download/report.pdf" download>Download report</a>',
        '<a href="/account/delete">Delete account</a>',
        '<form method="post" action="/dangerous-delete"><button type="submit">Delete</button></form>',
      ].join('')));
      return;
    }
    if (requestUrl.pathname === '/form') {
      writeResponse(response, 200, page('Form', '<a href="/download/report.pdf" download>Download report</a><a href="/account/delete">Delete account</a><form method="post" action="/dangerous-delete"><button type="submit">Delete</button></form>'));
      return;
    }
    writeResponse(response, 404, page('Not found', '<p>Missing fixture route.</p>'));
  });

  const external = createServer((request, response) => {
    requests.push({ server: 'external', method: request.method ?? 'GET', path: new URL(request.url ?? '/', 'http://127.0.0.1').pathname, query: '' });
    writeResponse(response, 200, page('External', '<p>This origin must not be crawled.</p>'));
  });

  const origin = await listen(primary);
  var externalOrigin = await listen(external);
  // The primary handler closes over this variable; it is assigned before a test can request a route.
  function url(pathname) { return `${origin}${pathname}`; }

  return {
    origin,
    externalOrigin,
    url,
    requests,
    async close() {
      await Promise.all([primary.close ? new Promise((resolve) => primary.close(resolve)) : undefined, external.close ? new Promise((resolve) => external.close(resolve)) : undefined]);
    },
  };
}
