import { crc32, deflateSync } from "node:zlib";
function chunk(type, data) {
  const name = Buffer.from(type);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const sum = Buffer.alloc(4);
  sum.writeUInt32BE(crc32(Buffer.concat([name, data])) >>> 0);
  return Buffer.concat([length, name, data, sum]);
}
function encodePng(width, height, rgba) {
  const row = width * 4;
  const raw = Buffer.alloc((row + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (row + 1)] = 0;
    rgba.copy(raw, y * (row + 1) + 1, y * row, (y + 1) * row);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
function bmpToPng(input) {
  if (input.length < 26 || input[0] !== 66 || input[1] !== 77) throw new Error("bmp");
  const pixelOffset = input.readUInt32LE(10);
  const header = input.readUInt32LE(14);
  let width;
  let height;
  let bits;
  let compression = 0;
  if (header === 12) {
    width = input.readUInt16LE(18);
    height = input.readInt16LE(20);
    bits = input.readUInt16LE(24);
  } else if (header >= 40 && input.length >= 54) {
    width = input.readInt32LE(18);
    height = input.readInt32LE(22);
    bits = input.readUInt16LE(28);
    compression = input.readUInt32LE(30);
  } else throw new Error("bmp");
  const topDown = height < 0;
  height = Math.abs(height);
  if (width < 1 || height < 1 || width > 1e4 || height > 1e4 || bits !== 24 && bits !== 32) throw new Error("bmp");
  if (compression === 3) {
    if (bits !== 32 || input.length < 66) throw new Error("bmp");
    const red = input.readUInt32LE(54), green = input.readUInt32LE(58), blue = input.readUInt32LE(62);
    if (red !== 16711680 || green !== 65280 || blue !== 255) throw new Error("bmp");
  } else if (compression !== 0) throw new Error("bmp");
  if (header > 124 || pixelOffset < 14 + header + (compression === 3 && header === 40 ? 12 : 0)) throw new Error("bmp");
  const stride = Math.ceil(width * (bits / 8) / 4) * 4;
  if (stride > 4e4 || pixelOffset + stride * height > input.length) throw new Error("bmp");
  const rgba = Buffer.alloc(width * height * 4);
  let zeroAlpha = bits === 32;
  for (let y = 0; y < height; y++) {
    const source = pixelOffset + (topDown ? y : height - 1 - y) * stride;
    for (let x = 0; x < width; x++) {
      const index = source + x * (bits / 8);
      const pixel = (y * width + x) * 4;
      rgba[pixel] = input[index + 2];
      rgba[pixel + 1] = input[index + 1];
      rgba[pixel + 2] = input[index];
      const alpha = bits === 32 ? input[index + 3] : 255;
      rgba[pixel + 3] = alpha;
      if (alpha !== 0) zeroAlpha = false;
    }
  }
  if (zeroAlpha) for (let pixel = 3; pixel < rgba.length; pixel += 4) rgba[pixel] = 255;
  return encodePng(width, height, rgba);
}
function dosStamp() {
  const now = new Date();
  const year = Math.min(2107, Math.max(1980, now.getFullYear()));
  return {
    time: now.getHours() << 11 | now.getMinutes() << 5 | Math.floor(now.getSeconds() / 2),
    date: year - 1980 << 9 | now.getMonth() + 1 << 5 | now.getDate()
  };
}
function zipStore(files) {
  const stamp = dosStamp();
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const file of files) {
    if (!file.name || file.name.includes("\\") || file.name.startsWith("/") || file.name.split("/").includes("..")) throw new Error("\u56FE\u7247\u9644\u4EF6\u65E0\u6548\u3002");
    const name = Buffer.from(file.name);
    const sum = crc32(file.data) >>> 0;
    const size = file.data.length;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(67324752, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(2048, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(stamp.time, 10);
    local.writeUInt16LE(stamp.date, 12);
    local.writeUInt32LE(sum, 14);
    local.writeUInt32LE(size, 18);
    local.writeUInt32LE(size, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(33639248, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(2048, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(stamp.time, 12);
    central.writeUInt16LE(stamp.date, 14);
    central.writeUInt32LE(sum, 16);
    central.writeUInt32LE(size, 20);
    central.writeUInt32LE(size, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    const localChunk = Buffer.concat([local, name, file.data]);
    locals.push(localChunk);
    centrals.push(Buffer.concat([central, name]));
    offset += localChunk.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(101010256, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}
export {
  bmpToPng,
  zipStore
};

export function stripImageMetadata(data, type) {
  const keep = [];
  const invalid = () => { throw new Error("feedback.imageInvalid"); };
  if (type === "image/png" || type === "image/webp") {
    const png = type === "image/png";
    let pos = png ? 8 : 12;
    keep.push(data.subarray(0, pos));
    while (pos + (png ? 12 : 8) <= data.length) {
      const tag = data.toString("latin1", pos + (png ? 4 : 0), pos + (png ? 8 : 4));
      const length = png ? data.readUInt32BE(pos) : data.readUInt32LE(pos + 4);
      const end = pos + length + (png ? 12 : 8 + length % 2);
      if (end > data.length) invalid();
      if (!["tEXt", "zTXt", "iTXt", "eXIf", "tIME", "EXIF", "XMP "].includes(tag)) {
        keep.push(data.subarray(pos, end));
      }
      if (png && tag === "IEND") return Buffer.concat(keep);
      pos = end;
    }
    if (png || pos !== data.length) invalid();
    const webp = Buffer.concat(keep);
    webp.writeUInt32LE(webp.length - 8, 4);
    if (webp.toString("latin1", 12, 16) === "VP8X") webp[20] &= ~0x0c;
    return webp;
  }
  if (type === "image/jpeg") {
    keep.push(data.subarray(0, 2));
    for (let pos = 2; pos + 4 <= data.length;) {
      if (data[pos] !== 0xff) invalid();
      if (data[pos + 1] === 0xff) { pos++; continue; }
      const tag = data[pos + 1];
      const end = pos + 2 + data.readUInt16BE(pos + 2);
      if (end > data.length || end < pos + 4) invalid();
      if (tag === 0xda) {
        const last = data.lastIndexOf(Buffer.from([0xff, 0xd9]));
        if (last < end) invalid();
        return Buffer.concat([...keep, data.subarray(pos, last + 2)]);
      }
      if (tag !== 0xfe && (tag < 0xe1 || tag > 0xef || tag === 0xee)) keep.push(data.subarray(pos, end));
      pos = end;
    }
    invalid();
  }
  const palette = packed => packed & 128 ? 6 << (packed & 7) : 0;
  let pos = 13 + palette(data[10]);
  keep.push(data.subarray(0, pos));
  while (pos < data.length) {
    const start = pos, tag = data[pos++];
    if (tag === 0x3b) return Buffer.concat([...keep, data.subarray(start, pos)]);
    let discard = false;
    if (tag === 0x2c) pos += 10 + palette(data[pos + 8]);
    else if (tag === 0x21) {
      const extension = data[pos++];
      discard = extension !== 0xf9 && !(extension === 0xff && data.toString("latin1", pos + 1, pos + 12) === "NETSCAPE2.0");
    } else invalid();
    while (pos < data.length && data[pos]) pos += data[pos] + 1;
    if (++pos > data.length) invalid();
    if (!discard) keep.push(data.subarray(start, pos));
  }
  invalid();
}
