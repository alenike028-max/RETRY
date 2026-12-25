export interface Tags {
  readonly title: string;
  readonly artist: string;
  readonly cover: Blob | null;
}

type Bytes = Uint8Array<ArrayBuffer>;
type Found = { title?: string; artist?: string; cover?: Blob };

/** Larger tags than this are treated as damaged. */
const MAX_TAG = 48e6;

const latin = (b: Bytes): string => new TextDecoder('latin1').decode(b);
const utf8 = (b: Bytes): string => new TextDecoder().decode(b);
const uint = (b: Bytes, at: number, size = 4): number => b.subarray(at, at + size).reduce((n, v) => n * 256 + v, 0);
const syncsafe = (b: Bytes, at: number): number => b.subarray(at, at + 4).reduce((n, v) => n * 128 + (v & 127), 0);
const read = async (file: Blob, from: number, size: number): Promise<Bytes> => new Uint8Array(await file.slice(from, from + Math.min(size, MAX_TAG)).arrayBuffer());
const image = (data: Bytes, type = ''): Blob => new Blob([data], { type });

/** Title, artist, and cover of an MP3, FLAC, or M4A file. Falls back to the file name. */
export async function readTags(file: File): Promise<Tags> {
  let found: Found = {};
  try {
    const head = await read(file, 0, 12);
    if (latin(head.subarray(0, 3)) === 'ID3') found = await readId3(file, head);
    else if (latin(head.subarray(0, 4)) === 'fLaC') found = await readFlac(file);
    else if (latin(head.subarray(4, 8)) === 'ftyp') found = await readMp4(file);
  } catch {
    // Damaged tags are common. The file name is good enough.
  }
  const named = fromName(file.name);
  return { title: found.title || named.title, artist: found.artist || (found.title ? '' : named.artist), cover: found.cover ?? null };
}

function fromName(name: string): { title: string; artist: string } {
  const bare = name.replace(/\.[^.]+$/, '').replace(/^\d{1,3}\s*[-.]\s+/, '');
  const [artist, ...rest] = bare.split(' - ');
  return rest.length > 0 && artist ? { title: rest.join(' - ').trim(), artist: artist.trim() } : { title: bare.trim(), artist: '' };
}

async function readId3(file: Blob, head: Bytes): Promise<Found> {
  const version = head[3] ?? 0;
  const flags = head[5] ?? 0;
  let tag = await read(file, 10, syncsafe(head, 6));
  if (flags & 0x80 && version < 4) tag = resync(tag);
  const short = version === 2;
  let at = 0;
  if (flags & 0x40 && !short) at = version === 4 ? syncsafe(tag, 0) : uint(tag, 0) + 4;
  const found: Found = {};
  while (at + 10 < tag.length && tag[at]) {
    const id = latin(tag.subarray(at, at + (short ? 3 : 4)));
    const size = short ? uint(tag, at + 3, 3) : version === 4 ? syncsafe(tag, at + 4) : uint(tag, at + 4);
    const start = at + (short ? 6 : 10);
    const format = short ? 0 : (tag[at + 9] ?? 0);
    at = start + size;
    if (at > tag.length) break;
    let body = tag.subarray(start, at);
    if (version === 4) {
      if (format & 1) body = body.subarray(4);
      if (format & 2) body = resync(body);
    }
    if (id === 'TIT2' || id === 'TT2') found.title = id3Text(body);
    else if (id === 'TPE1' || id === 'TP1') found.artist = id3Text(body);
    else if (id === 'APIC' || id === 'PIC') found.cover ??= id3Picture(body, short);
  }
  return found;
}

/** Removes the zero bytes that some writers insert after every 255. */
function resync(b: Bytes): Bytes {
  return b.filter((v, i) => v !== 0 || b[i - 1] !== 255);
}

function id3Text(body: Bytes): string {
  const encoding = body[0] ?? 0;
  const text = body.subarray(1);
  const little = text[0] === 255 && text[1] === 254;
  const decoded =
    encoding === 0 ? latin(text) : encoding === 3 ? utf8(text) : new TextDecoder(encoding === 1 && little ? 'utf-16le' : 'utf-16be').decode(text);
  // Version 2.4 separates several values with zeros.
  return decoded.split('\0').filter(Boolean).join(', ').trim();
}

function id3Picture(body: Bytes, short: boolean): Blob {
  const wide = body[0] === 1 || body[0] === 2;
  const mimeEnd = short ? 4 : body.indexOf(0, 1);
  const mime = short ? '' : latin(body.subarray(1, mimeEnd));
  // Skip the picture type, then the description and its terminator.
  let at = mimeEnd + (short ? 1 : 2);
  if (wide) {
    while (at < body.length && (body[at] || body[at + 1])) at += 2;
    at += 2;
  } else at = body.indexOf(0, at) + 1;
  return image(body.slice(at), mime);
}

async function readFlac(file: Blob): Promise<Found> {
  const found: Found = {};
  for (let at = 4; at < file.size; ) {
    const head = await read(file, at, 4);
    const size = uint(head, 1, 3);
    const type = (head[0] ?? 0) & 127;
    if (type === 4) Object.assign(found, vorbisComments(await read(file, at + 4, size)));
    else if (type === 6 && !found.cover) {
      const b = await read(file, at + 4, size);
      const mimeEnd = 8 + uint(b, 4);
      const data = mimeEnd + 4 + uint(b, mimeEnd) + 16;
      found.cover = image(b.slice(data + 4, data + 4 + uint(b, data)), latin(b.subarray(8, mimeEnd)));
    }
    if ((head[0] ?? 0) & 128) break;
    at += 4 + size;
  }
  return found;
}

function vorbisComments(b: Bytes): Found {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const found: Found = {};
  let at = 4 + view.getUint32(0, true);
  const count = view.getUint32(at, true);
  at += 4;
  for (let i = 0; i < count; i++) {
    const size = view.getUint32(at, true);
    const [, key = '', value = ''] = /^([^=]*)=(.*)$/s.exec(utf8(b.subarray(at + 4, at + 4 + size))) ?? [];
    if (key.toUpperCase() === 'TITLE') found.title = value;
    else if (key.toUpperCase() === 'ARTIST') found.artist = value;
    at += 4 + size;
  }
  return found;
}

async function readMp4(file: Blob): Promise<Found> {
  for (let at = 0; at + 8 <= file.size; ) {
    const head = await read(file, at, 16);
    const wide = uint(head, 0) === 1;
    const size = wide ? uint(head, 8, 8) : uint(head, 0);
    if (latin(head.subarray(4, 8)) === 'moov') return movieTags(await read(file, at + 8, size - 8));
    if (size < 8) break;
    at += size;
  }
  return {};
}

function movieTags(moov: Bytes): Found {
  // The `meta` atom has four extra bytes before its children.
  const list = atom(atom(atom(moov, 'udta'), 'meta').subarray(4), 'ilst');
  const value = (id: string): Bytes => atom(atom(list, id), 'data').slice(8);
  const cover = value('covr');
  return { title: utf8(value('©nam')), artist: utf8(value('©ART')), ...(cover.length > 0 && { cover: image(cover) }) };
}

/** Contents of the first child atom with this name, or nothing. */
function atom(parent: Bytes, id: string): Bytes {
  for (let at = 0; at + 8 <= parent.length; ) {
    const size = uint(parent, at);
    if (latin(parent.subarray(at + 4, at + 8)) === id) return parent.subarray(at + 8, at + size);
    if (size < 8) break;
    at += size;
  }
  return parent.subarray(0, 0);
}
