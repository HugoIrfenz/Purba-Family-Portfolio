const cookie = require('cookie');

function sendJson(res, status, value, extraHeaders) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  for (const [k, v] of Object.entries(extraHeaders || {})) res.setHeader(k, v);
  res.end(JSON.stringify(value));
}

function sendError(res, status, message, code) {
  sendJson(res, status, { error: message, code: code || 'ERROR' });
}

async function readJson(req, limitBytes) {
  const limit = limitBytes || 1024 * 1024;
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    // Vercel may parse the body before the function sees it. Still enforce the
    // route's logical limit for that already-buffered representation.
    if (JSON.stringify(req.body).length > limit) {
      throw Object.assign(new Error('Request body too large'), { statusCode: 413 });
    }
    return req.body;
  }
  if (typeof req.body === 'string' || Buffer.isBuffer(req.body)) {
    if (req.body.length > limit) throw Object.assign(new Error('Request body too large'), { statusCode: 413 });
    try { return JSON.parse(req.body.toString()); }
    catch (e) { throw Object.assign(new Error('Invalid JSON'), { statusCode: 400 }); }
  }
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(Object.assign(new Error('Request body too large'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text ? JSON.parse(text) : {});
      } catch (e) {
        reject(Object.assign(new Error('Invalid JSON'), { statusCode: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function queryOf(req) {
  if (req.query && typeof req.query === 'object') return req.query;
  try { return Object.fromEntries(new URL(req.url || '/', 'http://local').searchParams.entries()); }
  catch (e) { return {}; }
}

function requestOrigin(req) {
  if (process.env.PUBLIC_APP_URL) return new URL(process.env.PUBLIC_APP_URL).origin;
  const proto = req.headers['x-forwarded-proto'] || 'http';
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  return `${proto}://${host}`;
}

function assertWebMutation(req) {
  if (req.headers['x-purba-client'] !== 'web') {
    throw Object.assign(new Error('Missing web client header'), { statusCode: 403, code: 'CSRF' });
  }
  const origin = req.headers.origin;
  if (origin && origin !== requestOrigin(req)) {
    throw Object.assign(new Error('Cross-origin mutation rejected'), { statusCode: 403, code: 'CSRF' });
  }
}

function parseCookies(req) {
  return cookie.parse(req.headers.cookie || '');
}

function appendCookie(res, name, value, options) {
  const serialized = cookie.serialize(name, value, options || {});
  const previous = res.getHeader('Set-Cookie');
  const list = previous ? (Array.isArray(previous) ? previous : [previous]) : [];
  res.setHeader('Set-Cookie', list.concat(serialized));
}

function handle(handler) {
  return async function (req, res) {
    try {
      await handler(req, res);
    } catch (error) {
      const status = error.statusCode || 500;
      if (status >= 500) console.error(error);
      if (!res.headersSent) sendError(res, status, status >= 500 ? 'Internal server error' : error.message, error.code);
      else if (!res.writableEnded) res.end();
    }
  };
}

function method(req, res, allowed) {
  if (allowed.includes(req.method)) return true;
  res.setHeader('Allow', allowed.join(', '));
  sendError(res, 405, 'Method not allowed', 'METHOD');
  return false;
}

module.exports = {
  sendJson, sendError, readJson, requestOrigin, assertWebMutation,
  parseCookies, appendCookie, handle, method, queryOf,
};
