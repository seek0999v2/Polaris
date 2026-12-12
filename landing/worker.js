// polaris.fm: the landing page and its links page, as static files with strict headers. Nothing else.
import home from './index.html';
import links from './links.html';
import scene from './g.js';
import style from './s.css';

const SECURITY = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), interest-cohort=()',
  'Strict-Transport-Security': 'max-age=31536000',
};
const FILES = {
  '/': [home, 'text/html', 600], '/index.html': [home, 'text/html', 600],
  '/links': [links, 'text/html', 600], '/links/': [links, 'text/html', 600],
  '/g.js': [scene, 'text/javascript', 3600], '/s.css': [style, 'text/css', 3600],
};

export default {
  fetch(req) {
    const f = FILES[new URL(req.url).pathname];
    if (!f) return Response.redirect('https://polaris.fm/', 302);
    return new Response(f[0], { headers: { 'Content-Type': `${f[1]}; charset=utf-8`, 'Cache-Control': `public, max-age=${f[2]}`, ...SECURITY } });
  },
};
