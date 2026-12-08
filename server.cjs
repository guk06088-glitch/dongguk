'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { randomBytes, randomUUID } = require('node:crypto');

const root = path.resolve(process.env.GAME_ROOT || __dirname);
const files = new Map([
  ['index.html', 'text/html; charset=utf-8'],
  ['multiplayer.json', 'application/json; charset=utf-8'],
  ['campus.webmanifest', 'application/manifest+json; charset=utf-8'],
  ['campus-icon-180.png', 'image/png'],
  ['campus-icon-192.png', 'image/png'],
  ['campus-icon-512.png', 'image/png'],
]);
const sessions = new Map();
const history = [];
const maxSessions = 80;
const lifetimeMs = 25000;
const maxHistory = 1024;
let cursor = 0;

function json(res, code, data) {
  res.writeHead(code, {'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff'});
  res.end(JSON.stringify(data));
}

function error(code, message) {
  return Object.assign(new Error(message), {status:code});
}

// The browser sends only the origin, including for GitHub Pages project URLs.
function configuredOrigin() {
  try {
    const config = JSON.parse(fs.readFileSync(path.join(root, 'multiplayer.json'), 'utf8'));
    if (!config.pagesUrl) return null;
    const page = new URL(config.pagesUrl);
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(page.hostname);
    if (page.username || page.password || !(page.protocol === 'https:' || (loopback && page.protocol === 'http:'))) {
      throw new Error('pagesUrl must point to an HTTPS site');
    }
    return page.origin;
  } catch (e) {
    if (e.code !== 'ENOENT') console.warn('multiplayer.json · Pages 주소 확인:', e.message);
    return null;
  }
}
const pagesOrigin = configuredOrigin();

function authorizeOrigin(req, res) {
  const origin = req.headers.origin;
  const site = req.headers['sec-fetch-site'];
  res.setHeader('Vary', 'Origin');
  if (pagesOrigin && origin === pagesOrigin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    return;
  }
  if (site === 'cross-site' || site === 'same-site' || req.method === 'OPTIONS') throw error(403, 'origin not allowed');
  if (!origin) return; // Native HTTP clients and browsers that omit Origin.
  if (origin === 'null') throw error(403, 'origin not allowed');
  // Same-origin Pages may also be served by this process, directly or behind
  // an HTTPS-terminating reverse proxy. These responses never expose CORS access.
  const proto = (req.headers['x-forwarded-proto'] || '').split(',')[0].trim() || (req.socket.encrypted ? 'https' : 'http');
  const forwarded = (req.headers['x-forwarded-host'] || '').split(',')[0].trim();
  const hosts = [req.headers.host, forwarded].filter(Boolean);
  if (!['http','https'].includes(proto) || !hosts.some(host => origin === proto + '://' + host)) {
    throw error(403, 'origin not allowed');
  }
}

function preflight(req, res) {
  const requested = (req.headers['access-control-request-headers'] || '').toLowerCase().split(',').map(v => v.trim()).filter(Boolean);
  res.setHeader('Vary', 'Origin, Access-Control-Request-Method, Access-Control-Request-Headers');
  if (req.headers['access-control-request-method'] !== 'POST' || requested.some(h => h !== 'content-type')) {
    throw error(403, 'preflight not allowed');
  }
  res.writeHead(204, {'Access-Control-Allow-Methods':'POST', 'Access-Control-Allow-Headers':'Content-Type',
    'Access-Control-Max-Age':'600', 'Cache-Control':'no-store'});
  res.end();
}

function text(value, max) {
  if (typeof value !== 'string') return '';
  return Array.from(value.replace(/[\u0000-\u001F\u007F-\u009F]/g, ' ').trim()).slice(0, max).join('');
}

function numeric(value, low, high, fallback = 0) {
  return Number.isFinite(value) ? Math.min(high, Math.max(low, value)) : fallback;
}

function profile(input) {
  return {nickname:text(input?.nickname, 24) || '방문자',
    charType:['monk','male','female'].includes(input?.charType) ? input.charType : 'monk'};
}

function state(input) {
  if (!input || !['jeonggakwon','myeongjin'].includes(input.scene)) throw error(400, 'invalid interior');
  if (![input.x, input.y, input.z, input.yaw].every(Number.isFinite)) throw error(400, 'invalid coordinates');
  const seat = input.seatId;
  const seatId = input.scene === 'jeonggakwon' && Number.isInteger(seat) && seat >= 1 && seat <= 100 ? seat : null;
  return {
    scene:input.scene, floor:Math.trunc(numeric(input.floor, -5, 30, 1)), room:text(input.room, 80),
    x:numeric(input.x, -75, 75), y:numeric(input.y, -5, 35), z:numeric(input.z, -75, 75),
    yaw:numeric(input.yaw, -100000, 100000), flip:input.flip === true, moving:input.moving === true,
    mode:text(input.mode, 24) || 'walk', pose:text(input.pose, 24) || 'idle',
    elapsed:numeric(input.elapsed, 0, 100000), greeting:input.greeting === true,
    bowCount:Math.trunc(numeric(input.bowCount, 0, 100000)), seatId,
  };
}

function bucket(s) {
  return JSON.stringify([s.scene, s.floor, s.room]);
}

function prune(now) {
  for (const [token, user] of sessions) if (now - user.seen >= lifetimeMs) sessions.delete(token);
}
setInterval(() => prune(Date.now()), 5000).unref();

function receiveChats(user, chats, now) {
  for (const chat of chats) {
    const key = text(chat?.key, 64);
    const message = text(chat?.text, 250);
    if (!key || !message || user.chatKeys.has(key)) continue;
    user.chatKeys.add(key);
    if (user.chatKeys.size > maxHistory) user.chatKeys.delete(user.chatKeys.values().next().value);
    history.push({bucket:user.bucket, message:{
      id:++cursor, key, playerId:user.id, nickname:user.profile.nickname, text:message, at:now,
    }});
  }
  if (history.length > maxHistory) history.splice(0, history.length - maxHistory);
}

function updateState(user, current) {
  const place = bucket(current);
  let denied = null;
  if (current.seatId !== null) {
    for (const other of sessions.values()) {
      if (other !== user && other.bucket === place && other.state.seatId === current.seatId) {
        denied = current.seatId;
        Object.assign(current, {seatId:null, mode:'walk', pose:'idle', elapsed:0, bowCount:0});
        break;
      }
    }
  }
  user.bucket = place;
  user.state = current;
  return denied;
}

function snapshot(user, after, denied) {
  const peers = [];
  for (const other of sessions.values()) {
    if (other !== user && other.bucket === user.bucket) peers.push({
      id:other.id, playerId:other.id, ...other.profile, ...other.state,
    });
  }
  const messages = [];
  for (const row of history) {
    if (row.message.id > after && row.bucket === user.bucket && row.message.playerId !== user.id) messages.push(row.message);
  }
  return {id:user.id, peers, messages, cursor, total:sessions.size, roomTotal:peers.length + 1, seatDenied:denied};
}

function sessionRequest(action, data, res) {
  const now = Date.now();
  prune(now);
  if (action === 'join') {
    const current = state(data.state);
    const visitKey = data.visitKey;
    if (visitKey !== undefined) {
      if (typeof visitKey !== 'string' || !/^[A-Za-z0-9_-]{22,96}$/.test(visitKey)) throw error(400, 'invalid visit key');
      // A join response may be lost even though its session was created.
      for (const [token, existing] of sessions) {
        if (existing.visitKey === visitKey) {
          existing.seen = now;
          return json(res, 200, {token, ...snapshot(existing, existing.firstCursor, existing.firstSeatDenied)});
        }
      }
    }
    if (sessions.size >= maxSessions) throw error(503, 'server full');
    const token = randomBytes(24).toString('base64url');
    const user = {id:randomUUID(), visitKey, profile:profile(data.profile), seen:now, chatKeys:new Set(), firstCursor:cursor};
    const denied = updateState(user, current);
    user.firstSeatDenied = denied;
    sessions.set(token, user);
    return json(res, 200, {token, ...snapshot(user, cursor, denied)});
  }
  const user = sessions.get(data.token);
  if (!user) throw error(401, 'session expired');
  if (action === 'leave') {
    sessions.delete(data.token);
    return json(res, 200, {ok:true});
  }
  const current = state(data.state);
  const chats = data.chats ?? [];
  if (!Array.isArray(chats) || chats.length > 8) throw error(400, 'invalid chat batch');
  if (bucket(current) !== user.bucket) user.firstCursor = cursor;
  if (data.profile) user.profile = profile(data.profile);
  user.seen = now;
  const denied = updateState(user, current);
  const after = Math.max(user.firstCursor, numeric(data.after, 0, cursor, cursor));
  receiveChats(user, chats, now);
  json(res, 200, snapshot(user, after, denied));
}

async function readBody(req) {
  let length = 0;
  const chunks = [];
  for await (const part of req) {
    length += part.length;
    if (length > 24576) throw error(413, 'request too large');
    chunks.push(part);
  }
  let data;
  try {data = JSON.parse(Buffer.concat(chunks, length).toString('utf8'));} catch {throw error(400, 'invalid JSON');}
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw error(400, 'invalid request');
  return data;
}

async function staticFile(req, res, url) {
  const name = url.endsWith('/') ? 'index.html' : url.slice(url.lastIndexOf('/') + 1);
  const download = name === 'dongguk-campus-server.zip' && process.env.DOWNLOAD_FILE;
  if (!download && !files.has(name)) throw error(404, 'not found');
  const filename = download ? path.resolve(process.env.DOWNLOAD_FILE) : path.join(root, name);
  let file;
  try {file = await fs.promises.open(filename, 'r');} catch {throw error(404, 'not found');}
  try {
    const stat = await file.stat();
    const etag = '"' + stat.size.toString(16) + '-' + Math.trunc(stat.mtimeMs).toString(16) + '"';
    const headers = {'Content-Type':download ? 'application/zip' : files.get(name),
      'Cache-Control':'no-cache', 'X-Content-Type-Options':'nosniff', ETag:etag};
    if (download) headers['Content-Disposition'] = 'attachment; filename="dongguk-campus-server.zip"';
    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304, headers); res.end(); await file.close(); return;
    }
    res.writeHead(200, {...headers,'Content-Length':stat.size});
    if (req.method === 'HEAD') {res.end(); await file.close(); return;}
    const stream = file.createReadStream();
    res.on('close', () => stream.destroy());
    stream.on('error', () => res.destroy());
    stream.pipe(res);
  } catch (e) {await file.close(); throw e;}
}

async function handle(req, res) {
  try {
    const url = new URL(req.url, 'http://localhost').pathname;
    const endpoint = url.match(/\/api\/multi\/(join|sync|leave)$/);
    if (endpoint) {
      authorizeOrigin(req, res);
      if (req.method === 'OPTIONS') return preflight(req, res);
      if (req.method !== 'POST') throw error(405, 'POST required');
      const type = (req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
      if (type !== 'application/json' && !(endpoint[1] === 'leave' && type === 'text/plain')) throw error(415, 'JSON required');
      if (Number(req.headers['content-length']) > 24576) throw error(413, 'request too large');
      return sessionRequest(endpoint[1], await readBody(req), res);
    }
    if (req.method !== 'HEAD' && req.method !== 'GET') throw error(405, 'GET required');
    if (url === '/healthz') return json(res, 200, {ok:true});
    await staticFile(req, res, url);
  } catch (e) {
    if (!res.headersSent && !res.destroyed) json(res, e.status || 500, {error:e.status ? e.message : 'server error'});
  }
}

module.exports = {handle};
if (require.main === module) {
  const server = http.createServer(handle);
  server.requestTimeout = 15000;
  server.headersTimeout = 12000;
  server.listen(Number(process.env.PORT || 3000), process.env.HOST || '0.0.0.0', () => {
    console.log('동국 전공게임 · 포트 ' + server.address().port);
    for (const entries of Object.values(require('node:os').networkInterfaces())) {
      for (const iface of entries || []) {
        if ((iface.family === 'IPv4' || iface.family === 4) && !iface.internal)
          console.log('같은 와이파이 접속 주소  http://' + iface.address + ':' + server.address().port + '/');
      }
    }
  });
}
