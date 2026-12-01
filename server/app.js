import { createSuspensionStore, installationReference, validInstallationId } from './chat-suspensions.js';
import http from 'node:http';
import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createChatReporter } from './chat-reports.js';
import { CHAT_POLICY_VERSION } from '../web/chat-policy.js';
import { loadModeration } from './moderation.js';
import { newGame, other, play } from '../web/engine.js';

const WEB_ROOT = fileURLToPath(new URL('../web/', import.meta.url));
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MIME = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.css':'text/css; charset=utf-8', '.svg':'image/svg+xml', '.png':'image/png', '.webmanifest':'application/manifest+json', '.json':'application/json' };
const CSP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'";
class HttpError extends Error { constructor(status, code) { super(code); this.status=status; } }
const fail=(status,code)=>{throw new HttpError(status,code);};
const secureEquals=(a,b)=>typeof a==='string' && typeof b==='string' && a.length===b.length && timingSafeEqual(Buffer.from(a),Buffer.from(b));
const token=()=>randomBytes(32).toString('hex');
function code() { return Array.from({length:6},()=>ALPHABET[randomInt(ALPHABET.length)]).join(''); }
function send(res,status,data) {
  res.writeHead(status, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
  res.end(JSON.stringify(data));
}
async function jsonBody(req) {
  if (!/^application\/json(?:\s*;.*)?$/i.test(req.headers['content-type'] || '')) fail(415,'json_required');
  const declared=Number(req.headers['content-length']);
  if (declared>2048) { req.resume(); fail(413,'body_too_large'); }
  const body=await new Promise((resolve,reject)=>{
    const chunks=[];
    let size=0,settled=false;
    req.on('data',chunk=>{
      size+=chunk.length;
      if(size>2048) {
        if(!settled) {settled=true;reject(new HttpError(413,'body_too_large'));}
        return;
      }
      if(!settled) chunks.push(chunk);
    });
    req.on('end',()=>{if(!settled){settled=true;resolve(Buffer.concat(chunks).toString('utf8'));}});
    req.on('error',()=>{if(!settled){settled=true;reject(new HttpError(400,'invalid_body'));}});
    req.on('aborted',()=>{if(!settled){settled=true;reject(new HttpError(400,'invalid_body'));}});
  });
  try { const value=JSON.parse(body); if (!value || Array.isArray(value) || typeof value!=='object') fail(400,'invalid_body'); return value; }
  catch (error) { if (error instanceof HttpError) throw error; fail(400,'invalid_json'); }
}

/** Single-process authoritative room service. All mutations run synchronously after body parsing. */
export function createApp({ roomTtlMs=15*60*1000, maxRooms=1000, now=Date.now,
  rateLimit=180, rateWindowMs=60_000, webRoot=WEB_ROOT, blockedTerms=process.env.CHAT_BLOCKED_TERMS,
  allowFreeform=process.env.CHAT_FREEFORM_ENABLED === 'true',
  suspensions=createSuspensionStore(process.env.CHAT_SUSPENSIONS_REDIS_URL, process.env.CHAT_SUSPENSIONS_REDIS_READ_TOKEN),
  reportChat=createChatReporter(process.env.CHAT_REPORT_WEBHOOK_URL, process.env.CHAT_REPORT_WEBHOOK_API_KEY) }={}) {
  const moderation=loadModeration(blockedTerms);
  const chatEnabled=Boolean(allowFreeform && moderation && reportChat && suspensions);
  const reportAttempts=[];
  const rooms=new Map(), buckets=new Map();
  const expiresAt = room => Math.min(room.updatedAt + roomTtlMs, room.createdAt + 24*60*60*1000);
  function snapshot(room) {
    const remainingMs = expiresAt(room) - now();
    const idleWarningMinutes = remainingMs <= 5*60*1000 ? Math.max(1, Math.ceil(remainingMs / 60_000)) : null;
    return { code:room.code, game:room.game, revision:room.revision, joined:!!(room.tokens.O && room.tokens.X),
      rematch:{...room.rematch}, idleWarningMinutes, filterConfigured:!!moderation, chatEnabled, chatClosed:room.chatClosed, chatAccepted:{...room.chatAccepted}, names:room.chatClosed?{O:'',X:''}:{...room.names}, opponentLeft:room.opponentLeft };
  }
  function removeRoom(code, room) {
    rooms.delete(code);
    for (const stream of room.streams.values()) stream.end();
    room.streams.clear();
  }
  async function checkSuspension(id, res) {
    let seconds;
    try { seconds = await suspensions.remaining(id); }
    catch { fail(503, 'moderation_unavailable'); }
    if (seconds > 0) {
      res.setHeader('Retry-After', seconds);
      fail(403, 'chat_suspended');
    }
  }

  async function acceptInstallation(body, res) {
    if (body.chatPolicy !== CHAT_POLICY_VERSION || !chatEnabled) return null;
    if (!validInstallationId(body.installationCredential)) fail(400, 'installation_required');
    const id = installationReference(body.installationCredential);
    await checkSuspension(id, res);
    return id;
  }

  function readName(body) {
    if (Object.keys(body).some(key => key !== 'name' && key !== 'chatPolicy' && key !== 'installationCredential')) fail(400, 'invalid_body');
    if (!Object.hasOwn(body, 'name')) return '';
    if (typeof body.name !== 'string' || body.name.length > 24 || /[\p{C}]/u.test(body.name)) {
      fail(400, 'invalid_body');
    }
    const name=body.name.trim();
    if (name && body.chatPolicy !== CHAT_POLICY_VERSION) fail(403, 'chat_terms_required');
    if (name && !chatEnabled) fail(503, 'moderation_unavailable');
    if (name && moderation.blocks(name)) fail(422, 'name_blocked');
    return name;
  }
  const expire=()=>{
    const time=now();
    for(const [key,room] of rooms) if(time>=expiresAt(room)) removeRoom(key, room);
    for(const [key,bucket] of buckets) if(time>=bucket.until) buckets.delete(key);
  };
  const timer=setInterval(expire,Math.min(roomTtlMs,60_000)); timer.unref();
  const heartbeat = setInterval(() => {
    for (const room of rooms.values()) {
      for (const stream of room.streams.values()) {
        if (stream.writableLength > 1024) stream.destroy();
        else stream.write('\n');
      }
    }
  }, 15_000);
  heartbeat.unref();
  const server=http.createServer({ requestTimeout:15_000, headersTimeout:10_000, maxHeaderSize:8192 }, async(req,res)=>{
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Content-Security-Policy',CSP);
    res.setHeader('X-Frame-Options','DENY');
    try {
      const url=new URL(req.url,'http://localhost');
      if(url.pathname==='/health' && req.method==='GET') return send(res,200,{ok:true});
      if(!url.pathname.startsWith('/api/')) {
        if(req.method!=='GET' && req.method!=='HEAD') fail(405,'method_not_allowed');
        let relative;
        try { relative=decodeURIComponent(url.pathname); } catch { fail(400,'invalid_path'); }
        if(relative==='/' || relative==='/index.html') relative='/index.html';
        // Only public web assets are served; secrets, source reports and dotfiles are inaccessible.
        if(relative.includes('\\') || relative.split('/').some(part=>part.startsWith('.') || part==='..') || !MIME[path.extname(relative)]) fail(404,'not_found');
        const filename=path.resolve(webRoot,`.${relative}`);
        if(!filename.startsWith(path.resolve(webRoot)+path.sep)) fail(404,'not_found');
        let data;try {data=await readFile(filename);} catch {fail(404,'not_found');}
        res.writeHead(200,{'Content-Type':MIME[path.extname(filename)], 'Cache-Control':'no-cache'});
        return res.end(req.method==='HEAD'?undefined:data);
      }
      const originHeader = req.headers.origin;
      const nativeOrigin = originHeader === 'https://localhost' || originHeader === 'capacitor://localhost';
      const roomRoute = /^\/api\/rooms(?:\/[A-Z2-9]{6}(?:\/(?:join|moves|rematch|leave|chat|block|report))?)?$/.test(url.pathname);
      const allowNative = nativeOrigin && roomRoute;
      if (allowNative) {
        res.setHeader('Access-Control-Allow-Origin', originHeader);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Expose-Headers', 'Retry-After');
        if (req.method === 'OPTIONS') {
          const method = req.headers['access-control-request-method'];
          const headers = String(req.headers['access-control-request-headers'] || '')
            .toLowerCase().split(',').map(header => header.trim()).filter(Boolean);
          if (!['GET', 'POST'].includes(method) || headers.some(header => !['authorization', 'content-type'].includes(header))) {
            fail(403, 'origin_forbidden');
          }
          res.setHeader('Access-Control-Allow-Methods', 'GET, POST');
          res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
          res.setHeader('Access-Control-Max-Age', '600');
          res.writeHead(204);
          return res.end();
        }
      }
      expire();
      const ip=req.socket.remoteAddress || 'unknown';
      let bucket=buckets.get(ip);
      if(!bucket) {
        if(buckets.size>=5000) fail(503,'busy');
        bucket={count:0,until:now()+rateWindowMs}; buckets.set(ip,bucket);
      }
      if(++bucket.count>rateLimit) {res.setHeader('Retry-After',Math.max(1,Math.ceil((bucket.until-now())/1000)));fail(429,'rate_limited');}
      if(req.headers.origin && !allowNative) {
        let origin; try {origin=new URL(req.headers.origin);} catch {fail(403,'origin_forbidden');}
        if(!['http:','https:'].includes(origin.protocol) || origin.host!==req.headers.host) fail(403,'origin_forbidden');
      }
      if(req.method==='POST') {
        if(!allowNative && req.headers['sec-fetch-site']==='cross-site') fail(403,'origin_forbidden');
      }
      if(url.pathname==='/api/rooms' && req.method==='POST') {
        const body=await jsonBody(req);
        const name=readName(body);
        const installation=await acceptInstallation(body, res);
        if(rooms.size>=maxRooms) fail(503,'rooms_full');
        let roomCode;do {roomCode=code();}while(rooms.has(roomCode));
        const room={code:roomCode,tokens:{O:token(),X:null},names:{O:name,X:''},opponentLeft:false,
          chatClosed:false, installations:{O:installation,X:null}, reportState:new Map(), chatAccepted:{O:!!installation,X:false},streams:new Map(),lastChat:new Map(),game:newGame(),revision:0,
          rematch:{O:false,X:false},receipts:new Map(),createdAt:now(),updatedAt:now()};
        rooms.set(roomCode,room);
        return send(res,201,{code:roomCode,token:room.tokens.O,seat:'O',room:snapshot(room)});
      }
      const match=url.pathname.match(/^\/api\/rooms\/([A-Z2-9]{6})(?:\/(join|moves|rematch|leave|chat|block|report))?$/);
      if(!match) fail(404,'not_found');
      const [,roomCode,action]=match;
      let body;
      if(req.method==='POST') body=await jsonBody(req);
      // Recheck expiry after reading a potentially delayed body.
      expire();
      const room=rooms.get(roomCode);if(!room) fail(404,'room_not_found');
      if(action==='join' && req.method==='POST') {
        const name=readName(body);
        const installation=await acceptInstallation(body, res);
        expire();
        if(rooms.get(roomCode)!==room || room.opponentLeft) fail(404,'room_not_found');
        if(room.tokens.X) fail(409,'room_full');
        room.tokens.X=token();room.names.X=name;room.chatAccepted.X=!!installation;room.installations.X=installation;room.updatedAt=now();room.revision++;
        return send(res,200,{code:roomCode,token:room.tokens.X,seat:'X',room:snapshot(room)});
      }
      const bearer=req.headers.authorization?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
      const seat=secureEquals(bearer,room.tokens.O)?'O':room.tokens.X&&secureEquals(bearer,room.tokens.X)?'X':null;
      if(!seat) fail(401,'unauthorized');
      if(action==='leave' && req.method==='POST') {
        if(Object.keys(body).length) fail(400,'invalid_body');
        room.streams.get(seat)?.end();
        room.streams.delete(seat);
        room.tokens[seat]=null;
        if(!room.tokens.O && !room.tokens.X) removeRoom(roomCode, room);
        else {
          room.opponentLeft=true;
          for (const stream of room.streams.values()) stream.end();
          room.streams.clear();
          room.revision++;
        }
        return send(res,200,{ok:true});
      }
      if (action === 'block' || action === 'report') {
        if (req.method !== 'POST') fail(405, 'method_not_allowed');
        const peer = other(seat);
        if (!room.tokens[peer] && !room.opponentLeft) fail(409, 'chat_unavailable');
        if (action === 'block') {
          if (Object.keys(body).length) fail(400, 'invalid_body');
          if (!room.chatClosed) {
            room.chatClosed = true;
            room.revision++;
            for (const stream of room.streams.values()) stream.end();
            room.streams.clear();
          }
          return send(res, 200, snapshot(room));
        }
        if (Object.keys(body).length !== 1 || !['chat', 'nickname'].includes(body.category)) fail(400, 'invalid_body');
        if (!chatEnabled) fail(503, 'report_unavailable');
        const existing = room.reportState.get(seat);
        if (existing?.sent) return send(res, 200, { ok:true });
        if (existing?.pending) fail(409, 'report_pending');
        const time = now();
        while (reportAttempts.length && time - reportAttempts[0] >= 60_000) reportAttempts.shift();
        const retryMs = Math.max(
          existing ? existing.lastAttempt + 30_000 - time : 0,
          reportAttempts.length >= 10 ? reportAttempts[0] + 60_000 - time : 0,
        );
        if (retryMs > 0) {
          res.setHeader('Retry-After', Math.ceil(retryMs / 1000));
          fail(429, 'report_rate_limited');
        }
        reportAttempts.push(time);
        const report = existing ?? { id:randomBytes(12).toString('hex'), category:body.category };
        report.pending = true;
        report.lastAttempt = time;
        room.reportState.set(seat, report);
        try {
          await reportChat({ id:report.id, category:report.category, room:room.code, reportedSeat:peer, ...(room.installations[peer] ? { reportedInstallation:room.installations[peer] } : {}) });
          report.sent = true;
        } catch {
          fail(503, 'report_unavailable');
        } finally {
          report.pending = false;
        }
        return send(res, 200, { ok:true });
      }
      if(action==='chat'){
        if(room.opponentLeft) fail(409,'room_not_found');
        if(!chatEnabled) fail(503,'moderation_unavailable');
        if(room.chatClosed) fail(403,'player_blocked');
        if(!room.chatAccepted[seat]) fail(403,'chat_terms_required');
        if(req.method==='GET'){
          await checkSuspension(room.installations[seat], res);
          expire();
          if(rooms.get(roomCode)!==room || room.tokens[seat]!==bearer || room.opponentLeft || room.chatClosed) fail(409,'chat_unavailable');
          const previous=room.streams.get(seat);
          room.streams.set(seat,res);
          previous?.end();
          res.on('close',()=>{
            if(room.streams.get(seat)===res) room.streams.delete(seat);
          });
          res.writeHead(200,{'Content-Type':'application/x-ndjson; charset=utf-8',
            'Cache-Control':'no-store, no-transform','X-Accel-Buffering':'no'});
          res.write('\n');
          return;
        }
        if(req.method!=='POST') fail(405,'method_not_allowed');
        if(Object.keys(body).length!==1 || typeof body.text!=='string' ||
            !body.text.trim() || body.text.length>240 || /[\p{C}]/u.test(body.text)) fail(400,'invalid_body');
        await checkSuspension(room.installations[seat], res);
        expire();
        if(rooms.get(roomCode)!==room || room.tokens[seat]!==bearer || room.opponentLeft || room.chatClosed) fail(409,'chat_unavailable');
        const time=now();
        if(time-(room.lastChat.get(seat)??-Infinity)<1500) fail(409,'chat_slow_down');
        if(moderation.blocks(body.text)) fail(422,'chat_blocked');
        const peer=room.streams.get(other(seat));
        if(!peer || peer.destroyed || peer.writableEnded || peer.writableLength>1024) fail(409,'chat_unavailable');
        room.lastChat.set(seat,time);
        peer.write(JSON.stringify({text:body.text.trim()})+'\n');
        return send(res,200,{ok:true});
      }
      if(!action && req.method==='GET') return send(res,200,snapshot(room));
      if(req.method!=='POST' || !['moves','rematch'].includes(action)) fail(405,'method_not_allowed');
      const allowed=action==='moves'?['index','revision','requestId']:['revision','requestId'];
      if(Object.keys(body).some(key=>!allowed.includes(key)) || !Number.isSafeInteger(body.revision) || body.revision<0 ||
        typeof body.requestId!=='string' || !/^[a-zA-Z0-9_-]{8,80}$/.test(body.requestId)) fail(400,'invalid_body');
      const requestKey=`${seat}:${body.requestId}`;
      const fingerprint=JSON.stringify([action,body.index,body.revision]);
      if(room.receipts.has(requestKey)) {
        if(room.receipts.get(requestKey)!==fingerprint) fail(409,'request_id_reused');
        return send(res,200,snapshot(room));
      }
      if(room.revision!==body.revision) fail(409,'stale_revision');
      if(!room.tokens.O||!room.tokens.X||room.opponentLeft) fail(409,'waiting_for_opponent');
      if(action==='moves') {
        if(room.game.turn!==seat) fail(409,'not_your_turn');
        if(!Number.isInteger(body.index) || body.index<0 || body.index>8) fail(400,'invalid_index');
        try {room.game=play(room.game,body.index);} catch {fail(409,'illegal_move');}
      } else {
        if(!room.game.winner && !room.game.draw) fail(409,'game_not_finished');
        if(room.rematch[seat]) fail(409,'already_requested');
        room.rematch[seat]=true;
        if(room.rematch.O && room.rematch.X) {
          room.game=newGame(other(room.game.starter));room.rematch={O:false,X:false};
        }
      }
      room.receipts.set(requestKey,fingerprint);
      // Bounded replay window; very old retries still fail revision checks.
      if(room.receipts.size>256) room.receipts.delete(room.receipts.keys().next().value);
      room.revision++;room.updatedAt=now();
      return send(res,200,snapshot(room));
    } catch(error) {
      if(res.headersSent) return res.end();
      send(res,error instanceof HttpError?error.status:500,{error:error instanceof HttpError?error.message:'internal_error'});
    }
  });
  server.on('close',()=>{clearInterval(timer);clearInterval(heartbeat);rooms.clear();buckets.clear();});
  return server;
}
