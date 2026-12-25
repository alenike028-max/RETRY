import { describe, expect, it } from 'vitest';
import { readTags } from '../src/music/tags';

const ascii = (s: string): number[] => [...s].map((c) => c.charCodeAt(0));
const be = (n: number, size = 4): number[] => Array.from({ length: size }, (_, i) => (n >>> (8 * (size - 1 - i))) & 255);
const le = (n: number): number[] => be(n).reverse();
const syncsafe = (n: number): number[] => [21, 14, 7, 0].map((s) => (n >> s) & 127);
const file = (bytes: number[], name: string): File => new File([new Uint8Array(bytes)], name);
const PICTURE = [255, 216, 255, 0, 9, 9];

function id3(version: number, frames: number[], flags = 0): number[] {
  return [...ascii('ID3'), version, 0, flags, ...syncsafe(frames.length), ...frames, 255, 251, 0, 0];
}
const frame3 = (id: string, body: number[]): number[] => [...ascii(id), ...be(body.length), 0, 0, ...body];

async function bytesOf(blob: Blob | null): Promise<number[]> {
  return blob ? [...new Uint8Array(await blob.arrayBuffer())] : [];
}

describe('MP3 tags', () => {
  it('reads title, artist, and cover from ID3v2.3', async () => {
    const utf16 = [1, 255, 254, ...[...'Però'].flatMap((c) => [c.charCodeAt(0) & 255, c.charCodeAt(0) >> 8])];
    const cover = [0, ...ascii('image/jpeg'), 0, 3, ...ascii('front'), 0, ...PICTURE];
    const tags = await readTags(file(id3(3, [...frame3('TIT2', utf16), ...frame3('TPE1', [0, ...ascii('Band'), 0]), ...frame3('APIC', cover)]), 'x.mp3'));
    expect(tags).toMatchObject({ title: 'Però', artist: 'Band' });
    expect(await bytesOf(tags.cover)).toEqual(PICTURE);
    expect(tags.cover?.type).toBe('image/jpeg');
  });

  it('reads long ID3v2.4 frames, whose sizes use seven bits per byte', async () => {
    const title = 'a'.repeat(200);
    const frames = [...ascii('TIT2'), ...syncsafe(201), 0, 0, 3, ...ascii(title), ...ascii('TPE1'), ...syncsafe(4), 0, 0, 3, ...ascii('Duo')];
    expect(await readTags(file(id3(4, frames), 'x.mp3'))).toMatchObject({ title, artist: 'Duo' });
  });

  it('reads the short frames of ID3v2.2', async () => {
    const pic = [0, ...ascii('PNG'), 3, 0, ...PICTURE];
    const frames = [...ascii('TT2'), ...be(4, 3), 0, ...ascii('Old'), ...ascii('PIC'), ...be(pic.length, 3), ...pic];
    const tags = await readTags(file(id3(2, frames), 'x.mp3'));
    expect(tags.title).toBe('Old');
    expect(await bytesOf(tags.cover)).toEqual(PICTURE);
  });

  it('undoes unsynchronisation in covers', async () => {
    // Frame sizes count the bytes before the extra zeros go in.
    const frame = frame3('APIC', [0, ...ascii('image/jpeg'), 0, 3, 0, 255, 224, 7]);
    const stuffed = frame.flatMap((v) => (v === 255 ? [255, 0] : [v]));
    const tags = await readTags(file(id3(3, stuffed, 0x80), 'x.mp3'));
    expect(await bytesOf(tags.cover)).toEqual([255, 224, 7]);
  });
});

describe('other formats', () => {
  it('reads FLAC comments and picture', async () => {
    const entry = (s: string): number[] => [...le(s.length), ...ascii(s)];
    const comments = [...entry('lib'), ...le(2), ...entry('title=Flat'), ...entry('ARTIST=Trio')];
    const picture = [...be(3), ...be(9), ...ascii('image/png'), ...be(0), ...be(1), ...be(1), ...be(24), ...be(0), ...be(PICTURE.length), ...PICTURE];
    const bytes = [...ascii('fLaC'), 4, ...be(comments.length, 3), ...comments, 0x86, ...be(picture.length, 3), ...picture];
    const tags = await readTags(file(bytes, 'x.flac'));
    expect(tags).toMatchObject({ title: 'Flat', artist: 'Trio' });
    expect(await bytesOf(tags.cover)).toEqual(PICTURE);
  });

  it('finds M4A tags stored after the audio', async () => {
    const atom = (id: string, body: number[]): number[] => [...be(body.length + 8), ...ascii(id), ...body];
    const data = (body: number[]): number[] => atom('data', [...be(1), ...be(0), ...body]);
    const ilst = atom('ilst', [...atom('©nam', data(ascii('Mp four'))), ...atom('©ART', data(ascii('Solo'))), ...atom('covr', data(PICTURE))]);
    const moov = atom('moov', [...atom('mvhd', be(0)), ...atom('udta', atom('meta', [...be(0), ...ilst]))]);
    const tags = await readTags(file([...atom('ftyp', ascii('M4A ')), ...atom('mdat', be(7)), ...moov], 'x.m4a'));
    expect(tags).toMatchObject({ title: 'Mp four', artist: 'Solo' });
    expect(await bytesOf(tags.cover)).toEqual(PICTURE);
  });
});

describe('files without usable tags', () => {
  it('uses the file name', async () => {
    expect(await readTags(file([1, 2, 3], '03 - Some Band - A Song.ogg'))).toEqual({ title: 'A Song', artist: 'Some Band', cover: null });
    expect(await readTags(file([], '99 Problems.mp3'))).toEqual({ title: '99 Problems', artist: '', cover: null });
  });

  it('survives damaged tags', async () => {
    const broken = [...ascii('ID3'), 3, 0, 0, ...syncsafe(5000), ...ascii('TIT2'), ...be(4_000_000_000), 0, 0, 1];
    expect((await readTags(file(broken, 'Fine.mp3'))).title).toBe('Fine');
    expect((await readTags(file([...ascii('fLaC'), 4, 255, 255, 255, 1], 'Fine.flac'))).title).toBe('Fine');
    expect((await readTags(file([...be(4), ...ascii('ftyp'), ...be(0)], 'Fine.m4a'))).title).toBe('Fine');
  });
});
