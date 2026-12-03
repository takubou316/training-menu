// H.264の映像（WebCodecsのVideoEncoderが出したもの）を、ふつうのmp4ファイルにまとめる（依存ライブラリなし）。
// iPhoneのSafariで繰り返し再生しやすいよう、moovを先頭に置き（すぐ再生が始まる）、1フレームずつ長さを持たせる
// （画面が止まっている間は1フレームを長く表示するので、ファイルが小さくなる）。
// samples: [{ data: Buffer（長さ付きNAL = avc形式）, durationMs, key }]、avcC: Buffer（decoderConfig.description）

const u8 = (n) => Buffer.from([n & 0xff]);
const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16BE(n); return b; };
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return b; };
const str = (s) => Buffer.from(s, 'latin1');
const box = (type, ...parts) => {
  const body = Buffer.concat(parts.flat(Infinity));
  return Buffer.concat([u32(body.length + 8), str(type), body]);
};
const fullBox = (type, version, flags, ...parts) => box(type, u8(version), Buffer.from([(flags >> 16) & 0xff, (flags >> 8) & 0xff, flags & 0xff]), ...parts);
const MATRIX = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000].map(u32);

export function buildMp4({ width, height, avcC, samples }) {
  const timescale = 1000;
  const duration = samples.reduce((s, x) => s + x.durationMs, 0);

  // 長さが同じフレームが続く所はまとめる（stts）
  const stts = [];
  for (const s of samples) {
    const last = stts[stts.length - 1];
    if (last && last.delta === s.durationMs) last.count++;
    else stts.push({ count: 1, delta: s.durationMs });
  }
  const keys = samples.map((s, i) => (s.key ? i + 1 : 0)).filter(Boolean);

  const build = (mdatOffset) => {
    const stbl = box('stbl',
      fullBox('stsd', 0, 0, u32(1), box('avc1',
        Buffer.alloc(6), u16(1), // reserved, data_reference_index
        Buffer.alloc(16), u16(width), u16(height),
        u32(0x00480000), u32(0x00480000), u32(0), u16(1),
        Buffer.alloc(32), u16(0x18), u16(0xffff),
        box('avcC', avcC))),
      fullBox('stts', 0, 0, u32(stts.length), stts.map((e) => [u32(e.count), u32(e.delta)])),
      fullBox('stss', 0, 0, u32(keys.length), keys.map(u32)),
      fullBox('stsc', 0, 0, u32(1), u32(1), u32(samples.length), u32(1)),
      fullBox('stsz', 0, 0, u32(0), u32(samples.length), samples.map((s) => u32(s.data.length))),
      fullBox('stco', 0, 0, u32(1), u32(mdatOffset)));
    const trak = box('trak',
      fullBox('tkhd', 0, 3, u32(0), u32(0), u32(1), u32(0), u32(duration), Buffer.alloc(8), u16(0), u16(0), u16(0), u16(0), MATRIX, u32(width << 16), u32(height << 16)),
      box('mdia',
        fullBox('mdhd', 0, 0, u32(0), u32(0), u32(timescale), u32(duration), u16(0x55c4), u16(0)),
        fullBox('hdlr', 0, 0, u32(0), str('vide'), Buffer.alloc(12), str('VideoHandler\0')),
        box('minf',
          fullBox('vmhd', 0, 1, Buffer.alloc(8)),
          box('dinf', fullBox('dref', 0, 0, u32(1), fullBox('url ', 0, 1))),
          stbl)));
    const moov = box('moov',
      fullBox('mvhd', 0, 0, u32(0), u32(0), u32(timescale), u32(duration), u32(0x00010000), u16(0x0100), Buffer.alloc(10), MATRIX, Buffer.alloc(24), u32(2)),
      trak);
    const ftyp = box('ftyp', str('isom'), u32(0x200), str('isom'), str('iso2'), str('avc1'), str('mp41'));
    return { ftyp, moov };
  };

  // moovの大きさはmdatの位置に依らないので、一度作って位置を決めてから作り直す
  const first = build(0);
  const mdatData = Buffer.concat(samples.map((s) => s.data));
  const mdatOffset = first.ftyp.length + first.moov.length + 8;
  const { ftyp, moov } = build(mdatOffset);
  return Buffer.concat([ftyp, moov, u32(mdatData.length + 8), str('mdat'), mdatData]);
}
