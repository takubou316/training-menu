// H.264の映像（WebCodecsのVideoEncoderが出したもの）を、ふつうのmp4ファイルにまとめる（依存ライブラリなし）。
// iPhoneのSafariで繰り返し再生しやすいよう、moovを先頭に置き（すぐ再生が始まる）、1フレームずつ長さを持たせる
// （画面が止まっている間は1フレームを長く表示するので、ファイルが小さくなる）。
// samples: [{ data: Buffer（長さ付きNAL = avc形式）, durationMs, key }]、avcC: Buffer（decoderConfig.description）
// audio（任意、紹介動画 tools/promo-video で使う）: { sampleRate, channels, asc: Buffer（AACのdecoderConfig.description）, frames: [Buffer], frameSamples: 1024 }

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

export function buildMp4({ width, height, avcC, samples, audio }) {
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
  const videoBytes = samples.reduce((n, s) => n + s.data.length, 0);
  const audioMs = audio ? Math.round((audio.frames.length * audio.frameSamples * 1000) / audio.sampleRate) : 0;
  const movieDuration = Math.max(duration, audioMs);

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
    const tracks = [trak];
    if (audio) tracks.push(audioTrak(audio, mdatOffset + videoBytes));
    const moov = box('moov',
      fullBox('mvhd', 0, 0, u32(0), u32(0), u32(timescale), u32(movieDuration), u32(0x00010000), u16(0x0100), Buffer.alloc(10), MATRIX, Buffer.alloc(24), u32(tracks.length + 1)),
      tracks);
    const ftyp = box('ftyp', str('isom'), u32(0x200), str('isom'), str('iso2'), str('avc1'), str('mp41'));
    return { ftyp, moov };
  };

  // moovの大きさはmdatの位置に依らないので、一度作って位置を決めてから作り直す
  const first = build(0);
  const mdatData = Buffer.concat([...samples.map((s) => s.data), ...(audio ? audio.frames : [])]);
  const mdatOffset = first.ftyp.length + first.moov.length + 8;
  const { ftyp, moov } = build(mdatOffset);
  return Buffer.concat([ftyp, moov, u32(mdatData.length + 8), str('mdat'), mdatData]);
}

// 音（AAC）のトラック。1フレーム=1024サンプルで、全部を1つのかたまり（chunk）として映像の後ろに置く
function audioTrak({ sampleRate, channels, asc, frames, frameSamples = 1024 }, offset) {
  const durMs = Math.round((frames.length * frameSamples * 1000) / sampleRate);
  const desc = (tag, body) => Buffer.concat([u8(tag), u8(body.length), body]);
  const esds = fullBox('esds', 0, 0, desc(0x03, Buffer.concat([u16(2), u8(0),
    desc(0x04, Buffer.concat([u8(0x40), u8(0x15), Buffer.alloc(3), u32(192000), u32(128000), desc(0x05, asc)])),
    desc(0x06, u8(0x02))])));
  const stbl = box('stbl',
    fullBox('stsd', 0, 0, u32(1), box('mp4a', Buffer.alloc(6), u16(1), Buffer.alloc(8), u16(channels), u16(16), u16(0), u16(0), u32(sampleRate << 16), esds)),
    fullBox('stts', 0, 0, u32(1), u32(frames.length), u32(frameSamples)),
    fullBox('stsc', 0, 0, u32(1), u32(1), u32(frames.length), u32(1)),
    fullBox('stsz', 0, 0, u32(0), u32(frames.length), frames.map((f) => u32(f.length))),
    fullBox('stco', 0, 0, u32(1), u32(offset)));
  return box('trak',
    fullBox('tkhd', 0, 3, u32(0), u32(0), u32(2), u32(0), u32(durMs), Buffer.alloc(8), u16(0), u16(1), u16(0x0100), u16(0), MATRIX, u32(0), u32(0)),
    box('mdia',
      fullBox('mdhd', 0, 0, u32(0), u32(0), u32(sampleRate), u32(frames.length * frameSamples), u16(0x55c4), u16(0)),
      fullBox('hdlr', 0, 0, u32(0), str('soun'), Buffer.alloc(12), str('SoundHandler\0')),
      box('minf',
        fullBox('smhd', 0, 0, u16(0), u16(0)),
        box('dinf', fullBox('dref', 0, 0, u32(1), fullBox('url ', 0, 1))),
        stbl)));
}
