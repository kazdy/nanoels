// A fake H5 on a real WebSocket: the same H5Sim the demo uses, served on ws://host:port so the Pi app talks to it
// exactly as it talks to the ELS (protocol v2, kw/docs/interfejs.md). No packages needed.
//   node kw/pi/test/ws_h5.mjs [port]        then: python3 kw/pi/server.py --h5 ws://127.0.0.1:8181
// Physical inputs (START, pot, E-stop) are typed on stdin: start | stop | estop | reset | pot 0.7 | sw F|0|R
import http from 'node:http';
import crypto from 'node:crypto';
import readline from 'node:readline';
import { H5Sim, B } from '../static/h5sim.js';

const PORT = +(process.argv[2] || 8181);
const sim = new H5Sim(); sim.zero = { x: true, z: true }; sim.chuckSaid = true;      // bar and face touched: a program in AUTO asks for them

function frame(text) {
  const data = Buffer.from(text);
  const len = data.length;
  const head = len < 126 ? Buffer.from([0x81, len]) : len < 65536 ? Buffer.from([0x81, 126, len >> 8, len & 255]) : (() => { const b = Buffer.alloc(10); b[0] = 0x81; b[1] = 127; b.writeBigUInt64BE(BigInt(len), 2); return b; })();
  return Buffer.concat([head, data]);
}

const server = http.createServer((req, res) => { res.writeHead(426); res.end('WebSocket only'); });
server.on('upgrade', (req, sock) => {
  const key = req.headers['sec-websocket-key'];
  const accept = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  console.log('client connected');
  const unsub = sim.onMessage((t) => { if (!sock.destroyed) sock.write(frame(t)); });
  let buf = Buffer.alloc(0);
  sock.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    for (;;) {
      if (buf.length < 2) return;
      const op = buf[0] & 15, masked = buf[1] & 128;
      let len = buf[1] & 127, off = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10; }
      const mask = masked ? buf.subarray(off, off + 4) : null;
      if (masked) off += 4;
      if (buf.length < off + len) return;
      const data = Buffer.from(buf.subarray(off, off + len));
      buf = buf.subarray(off + len);
      if (mask) for (let i = 0; i < data.length; i++) data[i] ^= mask[i & 3];
      if (op === 8) { sock.end(); return; }
      if (op === 9) { sock.write(Buffer.concat([Buffer.from([0x8a, data.length]), data])); continue; }
      if (op === 1) sim.send(data.toString());
    }
  });
  sock.on('close', () => { unsub(); console.log('client gone'); });
  sock.on('error', () => {});
});
server.listen(PORT, () => console.log(`fake H5 on ws://127.0.0.1:${PORT}`));

readline.createInterface({ input: process.stdin }).on('line', (l) => {
  const [cmd, arg] = l.trim().split(/\s+/);
  if (cmd === 'start') sim.panel(B.ON);
  else if (cmd === 'stop') sim.panel(B.OFF);
  else if (cmd === 'estop') sim.setEstop(true);
  else if (cmd === 'reset') sim.setEstop(false);
  else if (cmd === 'pot') sim.setPot(+arg);
  else if (cmd === 'sw') sim.setSpindleSwitch(arg === 'R' ? -1 : arg === '0' ? 0 : 1);
  else console.log('start | stop | estop | reset | pot 0..1 | sw F|0|R');
});
