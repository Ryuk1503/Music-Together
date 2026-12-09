import { readFile } from 'node:fs/promises';

const pages = new Set(['/profile', '/inventory', '/shop']);
const routes = new Map([
  ['GET', new Set(['/auth/me', '/guest/profile', '/shop', '/shop/inventory', '/shop/recipients'])],
  ['PATCH', new Set(['/guest/profile'])],
  ['POST', new Set(['/auth/password', '/auth/logout', '/shop/buy', '/shop/use'])],
]);
const types = new Map([
  ['js', 'text/javascript; charset=utf-8'], ['css', 'text/css; charset=utf-8'], ['png', 'image/png'],
  ['webp', 'image/webp'], ['svg', 'image/svg+xml'], ['woff2', 'font/woff2'],
]);
const apiPrefix = '/account-ui/api';
const assetPrefix = '/account-ui/assets/';

export function createAccountUI(options) {
  const { basePath, brand, directory, requestAccount, readInput, requireOrigin, setSession, logout, json } = options;
  return async (request, response, url, path, token) => {
    if (path.startsWith(`${apiPrefix}/`)) {
      const endpoint = path.slice(apiPrefix.length);
      if (!routes.get(request.method)?.has(endpoint)) {
        json(response, 404, { error: 'Không tìm thấy thao tác này.' });
        return true;
      }
      if (request.method !== 'GET') requireOrigin(request);
      if (endpoint === '/auth/logout') {
        await logout(token);
        setSession(request, response, '', 0);
        json(response, 200, { user: null });
        return true;
      }
      let upstreamPath = endpoint.slice(1);
      if (endpoint === '/shop/recipients') {
        upstreamPath += `?${new URLSearchParams({ q: (url.searchParams.get('q') ?? '').slice(0, 80) })}`;
      }
      const input = request.method === 'GET' ? undefined : await readInput(request, 100 * 1024);
      const result = await requestAccount(token, upstreamPath, request.method, input);
      if (endpoint === '/auth/password') {
        setSession(request, response, result.token);
        json(response, 200, { user: result.user });
      } else {
        json(response, 200, result);
      }
      return true;
    }

    const page = pages.has(path);
    if (!page && !path.startsWith(assetPrefix)) return false;
    if (!['GET', 'HEAD'].includes(request.method)) {
      response.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return true;
    }
    if (page && !token) {
      response.writeHead(302, { Location: `${basePath}/?account=login`, 'Cache-Control': 'no-store' }).end();
      return true;
    }
    const file = path.slice(assetPrefix.length);
    const type = /^[a-zA-Z0-9][a-zA-Z0-9._-]*\.[a-zA-Z0-9]+$/.test(file) && types.get(file.split('.').at(-1));
    if (!page && !type) {
      response.writeHead(404).end();
      return true;
    }
    try {
      const data = page
        ? (await readFile(new URL('together-account.html', directory), 'utf8'))
          .replaceAll('__TOGETHER_BASE__', basePath)
          .replaceAll('__TOGETHER_BRAND__', brand)
          .replaceAll('./assets/', `${basePath}${assetPrefix}`)
        : await readFile(new URL(`assets/${file}`, directory));
      response.writeHead(200, {
        'Content-Type': page ? 'text/html; charset=utf-8' : type,
        'Cache-Control': page ? 'no-store' : 'public, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
      });
      response.end(request.method === 'HEAD' ? undefined : data);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      response.writeHead(404).end();
    }
    return true;
  };
}
