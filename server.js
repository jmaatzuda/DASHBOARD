import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const config = {
  url: process.env.SUPABASE_URL,
  key: process.env.SUPABASE_PUBLISHABLE_KEY,
};
const assets = new Map([
  ['/', ['index.html', 'text/html']],
  ['/dashboard.js', ['dashboard.js', 'text/javascript']],
  ['/app.js', ['app.js', 'text/javascript']],
  ["/supabase.js", ["../node_modules/@supabase/supabase-js/dist/umd/supabase.js", "text/javascript"]],
]);
const server = createServer(async (request, response) => {
  const { pathname } = new URL(request.url, 'http://localhost');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'no-referrer');
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('Content-Security-Policy', [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    `connect-src 'self' ${config.url || ''}`,
    "base-uri 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
  ].join('; '));
  if (!['GET', 'HEAD'].includes(request.method)) {
    response.writeHead(405).end();
    return;
  }
  if (pathname === '/health') {
    response.writeHead(config.url && config.key ? 200 : 503).end('Dashboard Comercial');
    return;
  }
  if (pathname === '/config.js') {
    response.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' })
      .end('export default ' + JSON.stringify(config));
    return;
  }
  const asset = assets.get(pathname);
  if (!asset) {
    response.writeHead(404).end();
    return;
  }
  try {
    const [file, type] = asset;
    const content = await readFile(new URL('public/' + file, import.meta.url));
    response.writeHead(200, { 'Content-Type': type + '; charset=utf-8' }).end(content);
  } catch {
    response.writeHead(500).end();
  }
});
server.listen(Number(process.env.PORT || 3000), '0.0.0.0');
