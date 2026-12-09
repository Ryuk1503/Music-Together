const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { Server } = require('socket.io');
const { io: connect } = require('../../../client/node_modules/socket.io-client');
const jwt = require('jsonwebtoken');
const { setupSocket: productionSetup } = require('./handler');
function setupSocket(io, options) {
  productionSetup(io, {...options, originAllowed:()=>true, authenticateSession:async socket=>{
    const decoded=jwt.verify(socket.handshake.auth.token,process.env.JWT_SECRET);
    return {id:decoded.userId,username:decoded.username,token_hash:'test-session'};
  }});
}

const { deleteRoom } = require('../utils/roomManager');

test('room clock survives stale host reports, refresh and listener play/pause', { timeout: 8000 }, async t => {
 const server = http.createServer(); const io = new Server(server);
 productionSetup(io, { originAllowed: () => true,
   authenticateSession: async socket => ({id:socket.handshake.auth.user,username:socket.handshake.auth.user,token_hash:'test'}),
   artistMetadata: async () => null, persistPlayback: async () => {} });
 await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
 const url = `http://127.0.0.1:${server.address().port}`;
 const sockets = []; let roomId;
 t.after(async () => { sockets.forEach(s=>s.disconnect());await new Promise(r=>io.close(r));if(roomId)deleteRoom(roomId); });
 const client = async user => {
   const s = connect(url,{transports:['websocket'],auth:{user},reconnection:false});sockets.push(s);
   await new Promise((r,j)=>{s.once('connect',r);s.once('connect_error',j)});return s;
 };
 const host = await client('host'); const guest = await client('guest');
 const ack = (s,event,data)=>s.timeout(2000).emitWithAck(event,data);
 roomId=(await ack(host,'room:create',{name:'Clock'})).room.id;
 await ack(guest,'room:join',{roomId});
 await ack(host,'queue:add',{author: 'Artist', videoId: 'aaaaaaaaaaa',title:'Song',duration:'4:29'});
 host.emit('player:seek',{currentTime:200});
 await ack(host,'room:join',{roomId});
 const clock = new Promise(r=>guest.once('player:clock',r));
 host.emit('player:clock',{author: 'Artist', videoId: 'aaaaaaaaaaa',currentTime:0,duration:269});
 guest.emit('player:clock',{author: 'Artist', videoId: 'aaaaaaaaaaa',currentTime:10,duration:269});
 const snapshot = await ack(host,'room:join',{roomId});
 assert.ok(snapshot.playbackState.currentTime>=200 && snapshot.playbackState.currentTime<203);
 assert.ok((await clock).currentTime>=200);
 const left = new Promise(r=>guest.once('member:left',r));
 host.disconnect();await left;
 assert.equal((await ack(guest,'room:join',{roomId})).room.hostId,'host');
 const guestClock = new Promise(r=>guest.once('player:clock',r));
 assert.ok((await guestClock).currentTime>=200, 'room keeps ticking without a host player');
 const returned = await client('host');
 const rejoined = await ack(returned,'room:join',{roomId});
 assert.equal(rejoined.room.hostId,'host');
 assert.ok(rejoined.playbackState.currentTime>=200);
 returned.emit('player:clock',{author: 'Artist', videoId: 'aaaaaaaaaaa',currentTime:13,duration:269});
 await ack(returned,'room:join',{roomId});
 const hostClock = new Promise(r=>returned.once('player:clock',r));
 assert.ok((await hostClock).currentTime>=200, 'refreshed host follows the room too');
 const pauses = [returned,guest].map(s=>new Promise(r=>s.once('player:pause',r)));
 guest.emit('player:pause',{currentTime:5});
 const paused = await Promise.all(pauses);
 assert.deepEqual(paused[0],paused[1]);
 assert.ok(paused[0].currentTime>=200);
 const plays = [returned,guest].map(s=>new Promise(r=>s.once('player:play',r)));
 guest.emit('player:play',{currentTime:0});
 const played = await Promise.all(plays);
 assert.deepEqual(played[0],paused[0]);
 assert.deepEqual(played[0],played[1]);
 guest.emit('player:seek',{currentTime:1});
 assert.ok((await ack(guest,'room:join',{roomId})).playbackState.currentTime>=200);
 returned.emit('player:seek',{currentTime:NaN});
 assert.ok((await ack(returned,'room:join',{roomId})).playbackState.currentTime>=200);
 returned.emit('player:seek',{currentTime:42});
 const sought = await ack(returned,'room:join',{roomId});
 assert.ok(sought.playbackState.currentTime>=42 && sought.playbackState.currentTime<44);
});

test('server timer queues and prefetches a recommendation at the room ten-second mark', { timeout: 8000 }, async t => {
 process.env.JWT_SECRET = 'test-only';
 const server = http.createServer(); const io = new Server(server);
 const prefetched = []; let requests = 0;
 setupSocket(io, { artistMetadata: async () => null, prefetch: id => { if (id) prefetched.push(id); },
   recommend: async () => { requests++; return [{ author: 'Artist', videoId: 'bbbbbbbbbbb', duration: '3:00' }]; } });
 await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
 const host = connect(`http://127.0.0.1:${server.address().port}`, { transports: ['websocket'],
   auth: { token: jwt.sign({ userId: 'host', username: 'Host' }, process.env.JWT_SECRET) } });
 let roomId;
 t.after(async () => { host.disconnect(); await new Promise(resolve => io.close(resolve)); if (roomId) deleteRoom(roomId); });
 await new Promise(resolve => host.once('connect', resolve));
 const created = await host.timeout(2000).emitWithAck('room:create', { name: 'Early' }); roomId = created.room.id;
 await host.timeout(2000).emitWithAck('queue:add', { author: 'Artist', videoId: 'aaaaaaaaaaa', duration: '3:00' });
 const queued = new Promise(resolve => host.once('queue:updated', resolve));
 host.emit('player:seek', { currentTime: 170 });
 host.emit('player:clock', { author: 'Artist', videoId: 'aaaaaaaaaaa', currentTime: 0, duration: 180 });
 const state = await queued;
 assert.equal(state.currentIndex, 0); assert.equal(state.queue.length, 2);
 assert.equal(state.queue[1].videoId, 'bbbbbbbbbbb');
 assert.deepEqual(prefetched, ['bbbbbbbbbbb']); assert.equal(requests, 1);
 const changed = new Promise(resolve => host.once('player:songChanged', resolve));
 host.emit('player:ended', { author: 'Artist', videoId: 'aaaaaaaaaaa' });
 assert.equal((await changed).playbackState.currentIndex, 1);
 assert.equal(requests, 1);
});

test('two clients receive the same recommended song after queue exhaustion', {timeout:15000}, async t => {
 process.env.JWT_SECRET='test-only';
 const server=http.createServer();const io=new Server(server);
 let requests=0;
 const prefetched=[];
 setupSocket(io,{prefetch:id=>{if(id)prefetched.push(id);},artistMetadata:async()=>null,persistSession:async()=>{},recommend:async id=>{requests++;return [{author:'Artist',videoId:id==='aaaaaaaaaaa'?'bbbbbbbbbbb':'ccccccccccc',title:'YouTube next',duration:'3:00'}];}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const clients=[];let roomId;
 t.after(async()=>{clients.forEach(s=>s.disconnect());await new Promise(r=>io.close(r));if(roomId)deleteRoom(roomId);});
 for (let i=0;i<2;i++) {
  const socket=connect('http://127.0.0.1:'+server.address().port,{transports:['websocket'],auth:{token:jwt.sign({userId:'user'+i,username:'Tester'+i},process.env.JWT_SECRET)}});
  clients.push(socket);await new Promise((r,j)=>{socket.once('connect',r);socket.once('connect_error',j);});
 }
 const [host,guest]=clients;
 const ack=(s,event,...args)=>s.timeout(3000).emitWithAck(event,...args);
 const created=await ack(host,'room:create',{name:'Auto test'});roomId=created.room.id;
 await ack(guest,'room:join',{roomId});
 await ack(host,'queue:add',{author: 'Artist', videoId: 'aaaaaaaaaaa',title:'Manual',duration:'2:00'});
 const waitSong=s=>new Promise(resolve=>{
  const onChange=({playbackState})=>{if(playbackState.currentSong?.videoId==='bbbbbbbbbbb'){s.off('player:songChanged',onChange);resolve(playbackState);}};
  s.on('player:songChanged',onChange);
 });
 const responses=clients.map(waitSong);
 host.emit('player:ended',{author: 'Artist', videoId: 'aaaaaaaaaaa'});
 const states=await Promise.all(responses);
 assert.equal(requests,1);assert.deepEqual(states[0],states[1]);assert.equal(states[0].isPlaying,true);
 assert.equal(states[0].currentSong.recommended,true);
 const result=await ack(host,'player:toggleAutoplay');assert.equal(result.autoplay,false);
 const stopped=new Promise(r=>host.once('player:songChanged',r));
 host.emit('player:ended',{author: 'Artist', videoId: 'bbbbbbbbbbb'});
 assert.equal((await stopped).playbackState.isPlaying,false);assert.equal(requests,1);
 const queueUpdates=clients.map(s=>new Promise(r=>s.once('queue:updated',r)));
 const added=await ack(guest,'queue:autoAdd');assert.equal(added.success,true);
 const updated=await Promise.all(queueUpdates);
 assert.deepEqual(updated[0],updated[1]);
 assert.equal(updated[0].queue.length,3);
 assert.equal(updated[0].currentIndex,1);
 assert.ok(prefetched.includes('ccccccccccc'));
 assert.equal(updated[0].queue[2].videoId,'ccccccccccc');
 const state=await ack(host,'room:join',{roomId});
 assert.equal(state.playbackState.isPlaying,false);
 const denied=await ack(guest,'room:end');assert.equal(denied.success,false);
 const summaries=clients.map(s=>new Promise(r=>s.once('room:ended',r)));
 const ended=await ack(host,'room:end');assert.equal(ended.success,true);
 const received=await Promise.all(summaries);assert.deepEqual(received[0],received[1]);
 assert.deepEqual(received[0].topMembers,[{name:'Tester0',count:1}]);
 assert.equal((await ack(guest,'room:join',{roomId})).success,false);
 assert.equal((await ack(host,'queue:add',{author: 'Artist', videoId: 'ddddddddddd'})).success,false);
});
