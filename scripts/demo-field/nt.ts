/**
 * Enough of a NetworkTables 4 server for pFMS to see robot code running: the
 * `/FMSInfo/` values robot code gets from its Driver Station, and one
 * dashboard in `$clients`. Values are sent once, on subscribing.
 */
const NT4 = 'v4.1.networktables.first.wpi.edu';

type Value = number | string | boolean | Uint8Array | Value[] | { [key: string]: Value };

/** MessagePack, for the few shapes used here. */
function pack(v: Value): Buffer {
  if (typeof v === 'boolean') return Buffer.from([v ? 0xc3 : 0xc2]);
  if (typeof v === 'number') {
    const b = Buffer.alloc(5);
    b[0] = 0xd2;
    b.writeInt32BE(v, 1);
    return b;
  }
  if (typeof v === 'string') return Buffer.concat([Buffer.from([0xd9, Buffer.byteLength(v)]), Buffer.from(v)]);
  if (v instanceof Uint8Array) return Buffer.concat([Buffer.from([0xc4, v.length]), v]);
  if (Array.isArray(v)) return Buffer.concat([Buffer.from([0x90 | v.length]), ...v.map(pack)]);
  const entries = Object.entries(v);
  return Buffer.concat([Buffer.from([0x80 | entries.length]), ...entries.flatMap(([k, x]) => [pack(k), pack(x)])]);
}

/** Serve on `ip`:5810. `station` is the alliance station (0–2 red, 3–5 blue). */
export function serveNt(ip: string, station: () => number): { close(): void } {
  const server = Bun.serve({
    hostname: ip,
    port: 5810,
    fetch(req, srv) {
      if (srv.upgrade(req, { headers: { 'Sec-WebSocket-Protocol': NT4 } })) return;
      return new Response('NetworkTables', { status: 426 });
    },
    websocket: {
      message(ws, data) {
        if (typeof data !== 'string') return;
        const topics: [name: string, type: string, code: number, value: Value][] = [];
        if (data.includes('$clients'))
          topics.push([
            '$clients',
            'msgpack',
            5,
            pack([{ id: 'Elastic@1', conn: `${ip.replace(/2$/, '254')}:51820` }]),
          ]);
        if (data.includes('/FMSInfo/'))
          topics.push(
            ['/FMSInfo/EventName', 'string', 4, ''],
            ['/FMSInfo/MatchType', 'int', 2, 0],
            ['/FMSInfo/MatchNumber', 'int', 2, 0],
            ['/FMSInfo/ReplayNumber', 'int', 2, 0],
            ['/FMSInfo/GameSpecificMessage', 'string', 4, ''],
            ['/FMSInfo/IsRedAlliance', 'boolean', 0, station() < 3],
            ['/FMSInfo/StationNumber', 'int', 2, (station() % 3) + 1],
          );
        ws.sendText(
          JSON.stringify(
            topics.map(([name, type], id) => ({ method: 'announce', params: { name, id, type, properties: {} } })),
          ),
        );
        ws.sendBinary(Buffer.concat(topics.map(([, , code, value], id) => pack([id, 0, code, value]))));
      },
    },
  });
  return { close: () => void server.stop(true) };
}
