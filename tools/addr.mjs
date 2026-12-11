// Asks a server what address it takes this connection to come from, plainly and then with forged
// headers. No account: it joins as a spectator. Usage: node tools/addr.mjs [url] [--show]
//   node tools/addr.mjs                       (http://localhost:2567)
//   node tools/addr.mjs https://play.pokeplay.fun
// On a live server both answers must be the same public address (see server/src/ip.ts). It speaks
// the room protocol by hand over the ws package, because that is what lets it send its own headers.
import WebSocket from 'ws';
const base = (process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'http://localhost:2567').replace(/\/$/, '');
const FAKE = '203.0.113.7';
const JOIN_ROOM = 10, ROOM_DATA = 13;
async function ask(headers) {
  const r = await fetch(base + '/matchmake/joinOrCreate/world', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json', ...headers }, body: JSON.stringify({ spectate: true }) });
  const j = await r.json();
  if (!j.room) return 'matchmake refused: ' + JSON.stringify(j).slice(0, 120);
  const url = base.replace(/^http/, 'ws') + '/' + j.room.processId + '/' + j.room.roomId + '?sessionId=' + j.sessionId;
  return await new Promise((res) => {
    const ws = new WebSocket(url, { headers });
    const done = (v) => { try { ws.close(); } catch {} res(v); };
    ws.on('error', (e) => done('ws error: ' + e.message));
    ws.on('close', (c) => done('closed ' + c));
    ws.on('message', (buf) => {
      const b = Buffer.from(buf);
      if (b[0] === JOIN_ROOM) { ws.send(Buffer.from([JOIN_ROOM])); ws.send(Buffer.concat([Buffer.from([ROOM_DATA, 0xa4]), Buffer.from('addr')])); return; }
      if (b[0] === ROOM_DATA && b.subarray(1, 6).toString('latin1') === '\xa4addr') {
        const body = b.subarray(6); // msgpack { addr: <str | nil> }
        const at = body.indexOf('addr');
        const t = body[at + 4];
        if (t === 0xc0) return done(null);
        const len = (t & 0xe0) === 0xa0 ? [t & 0x1f, 1] : t === 0xd9 ? [body[at + 5], 2] : [0, 1];
        done(body.subarray(at + 4 + len[1], at + 4 + len[1] + len[0]).toString());
      }
    });
    setTimeout(() => done('no answer'), 10000);
  });
}
const plain = await ask({});
const forged = await ask({ 'cf-connecting-ip': FAKE, 'x-real-ip': FAKE, 'x-forwarded-for': FAKE, 'x-pp-peer': FAKE });
const isAddr = (a) => typeof a === 'string' && /^[0-9a-f:.]+$/i.test(a);
const priv = (a) => /^(127\.|10\.|192\.168\.|::1$)/.test(a ?? '');
console.log('plain answer is an address:', isAddr(plain), '| it is a public one:', isAddr(plain) && !priv(plain), '| forged answer equals plain:', forged === plain, '| forged address accepted:', forged === FAKE);
if (!isAddr(plain)) console.log('plain:', plain === null ? 'null (the server knows no address)' : plain);
if (process.argv.includes('--show')) console.log(plain, forged);
process.exit(0);
