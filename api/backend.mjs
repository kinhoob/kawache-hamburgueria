// Vercel rewrites API requests to this function and passes the original path.
process.env.KAWACHE_MODE = '1';
const {handleRequest} = await import('../server.mjs');

export default function backend(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const route = url.searchParams.get('__kawacheRoute');
  if (route) {
    url.pathname = '/api/' + route;
    url.searchParams.delete('__kawacheRoute');
    req.url = url.pathname + url.search;
  }
  return handleRequest(req, res);
}
