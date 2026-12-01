import { installationReference } from '../server/chat-suspensions.js';
import test from 'node:test';
import http from 'node:http';
import assert from 'node:assert/strict';
import { createApp } from '../server/app.js';

async function setup(t, options={}) {
  const server=createApp({ suspensions:{remaining:async () => 0}, ...options });await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const base=`http://127.0.0.1:${server.address().port}`;
  const call=async(url,{method='GET',token,body,headers={}}={})=>{
    const response=await fetch(base+url,{method,headers:{...(body!==undefined?{'Content-Type':'application/json'}:{}),...(token?{Authorization:`Bearer ${token}`} : {}),...headers},body:body===undefined?undefined:JSON.stringify(body)});
    let data;try{data=await response.json();}catch{data=null;}return {status:response.status,data,response};
  };
  const create=async()=>{const result=await call('/api/rooms',{method:'POST',body:{}});assert.equal(result.status,201);return result.data;};
  const join=async(code)=>{const result=await call(`/api/rooms/${code}/join`,{method:'POST',body:{}});assert.equal(result.status,200);return result.data;};
  return {base,call,create,join};
}
const mutation=(call,code,token,action,body)=>call(`/api/rooms/${code}/${action}`,{method:'POST',token,body});

test('two clients play authoritative game and mutually agree to rematch', async t=>{
  const {call,create,join}=await setup(t);const a=await create(),b=await join(a.code);
  assert.notEqual(a.token,b.token);assert.equal(a.seat,'O');assert.equal(b.seat,'X');assert.equal(b.room.joined,true);
  let room=b.room;
  for(const [n,index] of [0,3,1,4,2].entries()) {
    const response=await mutation(call,a.code,n%2?b.token:a.token,'moves',{index,revision:room.revision,requestId:`move-${n}-request`});
    assert.equal(response.status,200);room=response.data;
  }
  assert.equal(room.game.winner,'O');assert.equal(JSON.stringify(room).includes(a.token),false);
  const first=await mutation(call,a.code,a.token,'rematch',{revision:room.revision,requestId:'rematch-a-1'});
  assert.equal(first.status,200);assert.equal(first.data.game.winner,'O');assert(first.data.rematch.O);
  const second=await mutation(call,a.code,b.token,'rematch',{revision:first.data.revision,requestId:'rematch-b-1'});
  assert.equal(second.status,200);assert.equal(second.data.game.moves,0);assert.equal(second.data.game.turn,'X');
  const reconnect=await call(`/api/rooms/${a.code}`,{token:a.token});assert.deepEqual(reconnect.data,second.data);
});
test('auth, third seat, turn, invalid and stale moves are rejected',async t=>{
  const {call,create,join}=await setup(t);const a=await create();
  const waiting=await mutation(call,a.code,a.token,'moves',{index:0,revision:0,requestId:'waiting-1'});assert.equal(waiting.status,409);
  const b=await join(a.code);
  assert.equal((await call(`/api/rooms/${a.code}`)).status,401);
  assert.equal((await call(`/api/rooms/${a.code}`,{token:'0'.repeat(64)})).status,401);
  assert.equal((await call(`/api/rooms/${a.code}/join`,{method:'POST',body:{}})).status,409);
  const move={index:0,revision:b.room.revision,requestId:'move-first'};
  assert.equal((await mutation(call,a.code,b.token,'moves',move)).data.error,'not_your_turn');
  assert.equal((await mutation(call,a.code,a.token,'moves',{...move,index:9})).status,400);
  const result=await mutation(call,a.code,a.token,'moves',move);assert.equal(result.status,200);
  assert.equal((await mutation(call,a.code,b.token,'moves',{index:1,revision:1,requestId:'move-stale'})).data.error,'stale_revision');
  assert.equal((await mutation(call,a.code,b.token,'moves',{index:0,revision:result.data.revision,requestId:'move-occupied'})).data.error,'illegal_move');
  assert.equal((await mutation(call,a.code,b.token,'rematch',{revision:result.data.revision,requestId:'rematch-early'})).data.error,'game_not_finished');
});
test('lost-response retries and concurrent moves apply only once',async t=>{
  const {call,create,join}=await setup(t);const a=await create(),b=await join(a.code);
  const body={index:0,revision:b.room.revision,requestId:'stable-request-1'};
  const responses=await Promise.all([mutation(call,a.code,a.token,'moves',body),mutation(call,a.code,a.token,'moves',body)]);
  assert(responses.every(x=>x.status===200));assert(responses.every(x=>x.data.game.moves===1));
  assert.equal((await mutation(call,a.code,a.token,'moves',{...body,index:1})).data.error,'request_id_reused');
  const attempts=await Promise.all([1,2].map(index=>mutation(call,a.code,b.token,'moves',{index,revision:2,requestId:`concurrent-${index}`})));
  assert.deepEqual(attempts.map(x=>x.status).sort(),[200,409]);
  assert.equal((await call(`/api/rooms/${a.code}`,{token:a.token})).data.game.moves,2);
});
test('server uses FIFO and checks victory after removing old mark',async t=>{
  const {call,create,join}=await setup(t);const a=await create(),b=await join(a.code);let room=b.room;
  for(const [n,index] of [0,3,1,4,8,6,2].entries()) {
    const result=await mutation(call,a.code,n%2?b.token:a.token,'moves',{index,revision:room.revision,requestId:`fifo-request-${n}`});
    assert.equal(result.status,200);room=result.data;
  }
  assert.equal(room.game.winner,null);assert.equal(room.game.board[0],null);assert.deepEqual(room.game.queues.O,[1,8,2]);
});
test('expiry and capacity limits release memory',async t=>{
  let time=0;const {call,create}=await setup(t,{now:()=>time,roomTtlMs:100,maxRooms:1});const a=await create();
  assert.equal((await call('/api/rooms',{method:'POST',body:{}})).status,503);
  time=101;assert.equal((await call(`/api/rooms/${a.code}`,{token:a.token})).status,404);await create();
});
test('JSON, body, origin and rate limits protect API',async t=>{
  const {base,call}=await setup(t,{rateLimit:8});
  assert.equal((await fetch(base+'/api/rooms',{method:'POST',body:'{}'})).status,415);
  assert.equal((await call('/api/rooms',{method:'POST',body:{},headers:{Origin:'https://evil.example'}})).status,403);
  assert.equal((await fetch(base+'/api/rooms',{method:'POST',headers:{'Content-Type':'application/json'},body:'{'})).status,400);
  assert.equal((await call('/api/rooms',{method:'POST',body:{large:'x'.repeat(3000)}})).status,413);
  for(let i=0;i<4;i++) await call('/api/nothing');
  const limited=await call('/api/nothing');assert.equal(limited.status,429);assert(limited.response.headers.get('retry-after'));
});
test('static assets have security headers and private files are never served',async t=>{
  const {base,call}=await setup(t);
  const script=await fetch(base+'/engine.js');assert.equal(script.status,200);assert.match(script.headers.get('content-type'),/javascript/);
  assert.match(script.headers.get('content-security-policy'),/frame-ancestors 'none'/);
  assert.equal((await fetch(base+'/package.json')).status,404);
  assert.equal((await fetch(base+'/.env')).status,404);
  assert.equal((await fetch(base+'/%2e%2e%2fpackage.json')).status,404);
  assert.equal((await call('/health')).data.ok,true);
});

test('chunked requests cannot bypass body size limits',async t=>{
  const {base}=await setup(t);
  const status=await new Promise((resolve,reject)=>{
    const req=http.request(base+'/api/rooms',{method:'POST',headers:{'Content-Type':'application/json','Transfer-Encoding':'chunked'}},res=>{res.resume();resolve(res.statusCode);});
    req.on('error',reject);req.write('{"value":"');req.write('x'.repeat(3000));req.end('"}');
  });
  assert.equal(status,413);
});

test('Capacitor origins can join the same room and retain token checks', async t => {
  const { call } = await setup(t);
  const android = { Origin: 'https://localhost', 'Sec-Fetch-Site': 'cross-site' };
  const ios = { Origin: 'capacitor://localhost', 'Sec-Fetch-Site': 'cross-site' };
  const preflight = await call('/api/rooms', { method: 'OPTIONS', headers: {
    ...android, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type',
  } });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.response.headers.get('access-control-allow-origin'), android.Origin);
  const host = await call('/api/rooms', { method: 'POST', body: {}, headers: android });
  assert.equal(host.status, 201);
  const room = `/api/rooms/${host.data.code}`;
  const guest = await call(room + '/join', { method: 'POST', body: {}, headers: ios });
  assert.equal(guest.status, 200);
  const move = await call(room + '/moves', { method: 'POST', token: host.data.token, headers: android,
    body: { index: 4, revision: guest.data.room.revision, requestId: 'native-move-1' } });
  assert.equal(move.status, 200);
  const view = await call(room, { token: guest.data.token, headers: ios });
  assert.equal(view.response.headers.get('access-control-allow-origin'), ios.Origin);
  assert.equal(view.data.game.board[4], 'O');
  assert.equal((await call(room, { headers: ios })).status, 401);
  const foreign = await call(room, { token: guest.data.token, headers: { Origin: 'https://localhost.example' } });
  assert.equal(foreign.status, 403);
  assert.equal(foreign.response.headers.get('access-control-allow-origin'), null);
});

test('room warns after ten minutes, ignores polling and resets after a real move', async t => {
  let time = 0;
  const { call, create, join } = await setup(t, { now: () => time });
  const host = await create();
  const guest = await join(host.code);
  const path = `/api/rooms/${host.code}`;
  const poll = token => call(path, { token });
  time = 9 * 60_000;
  assert.equal((await poll(host.token)).data.idleWarningMinutes, null);
  time = 10 * 60_000;
  assert.equal((await poll(host.token)).data.idleWarningMinutes, 5);
  assert.equal((await poll(guest.token)).data.idleWarningMinutes, 5);
  const body = { index: 4, revision: guest.room.revision, requestId: 'idle-reset-1' };
  const move = await call(path + '/moves', { method: 'POST', token: host.token, body });
  assert.equal(move.status, 200);
  assert.equal(move.data.idleWarningMinutes, null);
  time = 24 * 60_000;
  const retry = await call(path + '/moves', { method: 'POST', token: host.token, body });
  assert.equal(retry.data.idleWarningMinutes, 1);
  time = 25 * 60_000;
  assert.equal((await poll(guest.token)).status, 404);
});

const credential = 'a'.repeat(64);
const blockedTerms = JSON.stringify({
  schemaVersion: 1,
  version: 'test',
  matching: { mode: 'exact', fuzzy: false },
  languages: { pl: ['żółtybot'], en: ['purple robot'], ja: ['架空語'] },
});

test('unconfigured or invalid moderation disables chat and custom names while rooms remain available', async t => {
  for (const blockedTerms of ['', '{broken']) {
    const { call, create, join } = await setup(t, { blockedTerms, allowFreeform:true, reportChat: async () => {} });
    assert.equal((await call('/api/rooms', { method: 'POST', body: { name: 'Guest', chatPolicy: 1, installationCredential: credential } })).data.error,
      'moderation_unavailable');
    const host = await create();
    const guest = await join(host.code);
    assert.equal(guest.room.chatEnabled, false);
    const path = `/api/rooms/${host.code}/chat`;
    assert.equal((await call(path, { token: host.token })).status, 503);
    assert.equal((await call(path, { method: 'POST', token: host.token, body: { text: 'Hello' } })).status, 503);
  }
});

test('private chat sends live only and leaving removes the room after the last player', async t => {
  const {base,call}=await setup(t, { blockedTerms, allowFreeform:true, reportChat: async () => {} });
  const rejected = await call('/api/rooms', { method: 'POST', body: { name: 'ZOLTYBOT', chatPolicy: 1, installationCredential: credential } });
  assert.equal(rejected.status, 422);
  assert.deepEqual(rejected.data, { error: 'name_blocked' });
  assert.equal((await call('/api/rooms', {method:'POST', body:{name:'Guest'}})).data.error, 'chat_terms_required');
  const a=(await call('/api/rooms',{method:'POST',body:{chatPolicy:1,installationCredential:credential,name:'Karol'}})).data;
  const path=`/api/rooms/${a.code}`;
  assert.equal((await call(path+'/join', {method:'POST', body:{chatPolicy:1,installationCredential:credential,name:'purple-robot'}})).data.error, 'name_blocked');
  const b=(await call(path+'/join',{method:'POST',body:{chatPolicy:1,installationCredential:credential,name:'Guest'}})).data;
  assert.deepEqual(b.room.names,{O:'Karol',X:'Guest'});
  const post=(suffix,who,body={})=>call(path+suffix,{method:'POST',token:who.token,body});
  assert.equal((await post('/chat',a,{text:'do not queue'})).data.error,'chat_unavailable');

  const stream=await fetch(base+path+'/chat',{headers:{Authorization:`Bearer ${b.token}`}});
  assert.equal(stream.status,200);
  const reader=stream.body.getReader();
  try {
    assert.equal(new TextDecoder().decode((await reader.read()).value),'\n');
    for (const text of ['ZOLTYBOT', 'a purple, ROBOT!', 'これは架空語です']) {
      const result = await post('/chat', a, { text });
      assert.equal(result.status, 422);
      assert.deepEqual(result.data, { error: 'chat_blocked' });
    }
    assert.equal((await post('/chat',a,{text:'Hi purple robots'})).status,200);
    assert.deepEqual(JSON.parse(new TextDecoder().decode((await reader.read()).value)),{text:'Hi purple robots'});
    assert.equal((await post('/chat',a,{text:'again'})).data.error,'chat_slow_down');
    assert.equal((await post('/leave',a)).status,200);
    assert.equal((await reader.read()).done,true);
    const remaining=await call(path,{token:b.token});
    assert.equal(remaining.data.opponentLeft,true);
    assert.equal(remaining.data.joined,false);
    assert.equal((await call(path,{token:a.token})).status,401);
    assert.equal((await call(path+'/join',{method:'POST',body:{}})).status,404);
    assert.equal((await post('/leave',b)).status,200);
    assert.equal((await call(path,{token:b.token})).status,404);
  } finally {
    await reader.cancel();
  }
});


test('a player who has not accepted the rules cannot open or send to chat', async t => {
  const { call, create, join } = await setup(t, { blockedTerms, allowFreeform:true, reportChat: async () => {} });
  const host = await create();
  await join(host.code);
  const path = `/api/rooms/${host.code}/chat`;
  assert.equal((await call(path, {token:host.token})).data.error, 'chat_terms_required');
  assert.equal((await call(path, {method:'POST',token:host.token,body:{text:'Hello'}})).data.error, 'chat_terms_required');
});


test('blocks a room opponent and delivers a report without message or nickname content', async t => {
  const reports = [];
  const { base, call } = await setup(t, { blockedTerms, allowFreeform:true, reportChat: async report => reports.push(report) });
  const host = (await call('/api/rooms', { method:'POST', body:{ name:'Host', chatPolicy:1,installationCredential:credential } })).data;
  const path = `/api/rooms/${host.code}`;
  const guest = (await call(path+'/join', { method:'POST', body:{ name:'Guest', chatPolicy:1,installationCredential:credential } })).data;
  const post = (suffix, token, body) => call(path+suffix, { method:'POST', token, body });
  const stream = await fetch(base+path+'/chat', { headers:{ Authorization:`Bearer ${host.token}` } });
  const reader = stream.body.getReader();
  try {
    await reader.read();
    assert.equal((await post('/report', guest.token, {category:'chat',text:'secret'})).status, 400);
    assert.equal((await post('/report', null, {category:'chat'})).status, 401);
    assert.equal((await post('/report', guest.token, {category:'chat'})).status, 200);
    assert.equal((await post('/report', guest.token, {category:'chat'})).status, 200);
    assert.equal(reports.length, 1);
    assert.deepEqual({ ...reports[0], id:undefined }, { id:undefined, room:host.code, category:'chat', reportedSeat:'O', reportedInstallation:installationReference(credential) });
    const blocked = await post('/block', guest.token, {});
    assert.equal(blocked.data.chatClosed, true);
    assert.deepEqual(blocked.data.names, {O:'',X:''});
    assert.equal((await reader.read()).done, true);
    assert.equal((await post('/chat', host.token, {text:'Hello'})).data.error, 'player_blocked');
    assert.equal((await call(path, {token:host.token})).data.joined, true);
  } finally {
    await reader.cancel();
  }
});

test('keeps free-form features off without explicit enablement and a report destination', async t => {
  for (const options of [{allowFreeform:true, reportChat:null}, {allowFreeform:false, reportChat:async () => {}}]) {
    const { call, create } = await setup(t, { blockedTerms, ...options });
    const host = await create();
    assert.equal(host.room.filterConfigured, true);
    assert.equal(host.room.chatEnabled, false);
    assert.equal((await call('/api/rooms', {method:'POST',body:{name:'Guest',chatPolicy:1,installationCredential:credential}})).status, 503);
  }
});


test('report failures have a retry delay and a service-wide outbound limit without affecting rooms', async t => {
  let time = 0;
  let attempts = 0;
  const { call, create, join } = await setup(t, {
    blockedTerms, allowFreeform: true, now: () => time, rateLimit: 1000,
    reportChat: async () => { attempts++; throw new Error('private upstream details'); },
  });
  const report = host => call(`/api/rooms/${host.code}/report`, {
    method: 'POST', token: host.token, body: { category: 'chat' },
  });
  const hosts = [];
  for (let i = 0; i < 11; i++) {
    const host = await create();
    await join(host.code);
    hosts.push(host);
  }
  assert.deepEqual((await report(hosts[0])).data, { error: 'report_unavailable' });
  const retry = await report(hosts[0]);
  assert.equal(retry.status, 429);
  assert.equal(retry.response.headers.get('retry-after'), '30');
  for (const host of hosts.slice(1, 10)) await report(host);
  assert.equal(attempts, 10);
  assert.equal((await report(hosts[10])).response.headers.get('retry-after'), '60');
  assert.equal((await call(`/api/rooms/${hosts[10].code}`, { token: hosts[10].token })).status, 200);
  time = 60_000;
  assert.equal((await report(hosts[10])).status, 503);
  assert.equal(attempts, 11);
});


test('an active installation suspension blocks nicknames and chat across rooms while anonymous play remains available', async t => {
  let remaining = 0;
  let unavailable = false;
  const { call, join, create } = await setup(t, {
    blockedTerms, allowFreeform:true, reportChat:async () => {}, suspensions:{
      remaining:async id => {
        assert.equal(id, installationReference(credential));
        if (unavailable) throw new Error('store unavailable');
        return remaining;
      },
    },
  });
  const createWithChat = () => call('/api/rooms', { method:'POST', body:{
    name:'Guest', chatPolicy:1, installationCredential:credential,
  } });
  const host = (await createWithChat()).data;
  await join(host.code);
  remaining = 90;
  const denied = await createWithChat();
  assert.equal(denied.status, 403);
  assert.equal(denied.response.headers.get('retry-after'), '90');
  const existing = await call(`/api/rooms/${host.code}/chat`, {
    method:'POST', token:host.token, body:{text:'Hello'},
  });
  assert.equal(existing.data.error, 'chat_suspended');
  await create();
  remaining = 0;
  assert.equal((await createWithChat()).status, 201);
  unavailable = true;
  assert.equal((await createWithChat()).status, 503);
  await create();
});
