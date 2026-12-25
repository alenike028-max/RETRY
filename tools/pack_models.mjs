/**
 * Compresses models without changing how they look: same triangles, same textures.
 *
 * node tools/pack_models.mjs public/models/*.glb
 *
 * Vertices are reordered for the GPU, rounded far below what is visible, and stored with EXT_meshopt_compression. They are
 * still floats once loaded, so the game's code sees no difference. Files that are already packed are left alone.
 */
import { Buffer } from 'node:buffer';
import console from 'node:console';
import { readFileSync, writeFileSync } from 'node:fs';
import { argv } from 'node:process';
import { pathToFileURL } from 'node:url';
import { MeshoptEncoder } from 'meshoptimizer';

const EXTENSION = 'EXT_meshopt_compression';
const FLOAT = 5126;
const U32 = 5125;
const U16 = 5123;
const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const ARRAY = { 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
/** Bits kept for each value. Positions stay within a tenth of a millimetre. */
const BITS = { POSITION: 16, NORMAL: 11, TANGENT: 11, TEXCOORD: 15, WEIGHTS: 12, COLOR: 12 };

export function readGlb(file) {
  const length = file.readUInt32LE(12);
  return { json: JSON.parse(file.toString('utf8', 20, 20 + length)), bin: file.subarray(28 + length) };
}

function writeGlb(json, bin) {
  const text = Buffer.from(JSON.stringify(json));
  const head = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 32)]);
  const chunk = (type, data) => {
    const start = Buffer.alloc(8);
    start.writeUInt32LE(data.length, 0);
    start.writeUInt32LE(type, 4);
    return [start, data];
  };
  const body = Buffer.concat([...chunk(0x4e4f534a, head), ...chunk(0x004e4942, bin)]);
  const start = Buffer.alloc(12);
  start.write('glTF', 0);
  start.writeUInt32LE(2, 4);
  start.writeUInt32LE(12 + body.length, 8);
  return Buffer.concat([start, body]);
}

/** Texture coordinate sets that a material reads. */
function usedSets(material) {
  const sets = new Set([0]);
  JSON.stringify(material ?? {}, (key, value) => {
    if (value && typeof value === 'object' && 'index' in value) sets.add(value.extensions?.KHR_texture_transform?.texCoord ?? value.texCoord ?? 0);
    return value;
  });
  return sets;
}

export async function pack(file) {
  await MeshoptEncoder.ready;
  const { json, bin } = readGlb(file);
  if (json.extensionsUsed?.includes(EXTENSION)) return file;

  const read = (index) => {
    const a = json.accessors[index];
    const view = json.bufferViews[a.bufferView];
    const Type = ARRAY[a.componentType];
    const width = SIZE[a.type];
    const step = (view.byteStride ?? width * Type.BYTES_PER_ELEMENT) / Type.BYTES_PER_ELEMENT;
    const start = (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const flat = new Type(new Uint8Array(bin.subarray(start, start + ((a.count - 1) * step + width) * Type.BYTES_PER_ELEMENT)).buffer);
    if (step === width) return flat;
    const out = new Type(a.count * width);
    for (let i = 0; i < a.count; i++) out.set(flat.subarray(i * step, i * step + width), i * width);
    return out;
  };

  // Drop coordinates that nothing reads, then see which data several meshes share.
  const primitives = json.meshes.flatMap((m) => m.primitives);
  const users = new Map();
  for (const p of primitives) {
    const sets = usedSets(json.materials?.[p.material]);
    p.attributes = Object.fromEntries(Object.entries(p.attributes).filter(([name]) => !name.startsWith('TEXCOORD_') || sets.has(Number(name.slice(9)))));
    for (const index of [...Object.values(p.attributes), p.indices]) users.set(index, (users.get(index) ?? 0) + 1);
  }

  const parts = [];
  let size = 0;
  let full = 0;
  const store = (data) => {
    const padding = (4 - (size % 4)) % 4;
    parts.push(Buffer.alloc(padding), data);
    size += padding + data.length;
    return size - data.length;
  };
  const views = [];
  const accessors = [];
  const compressed = (encoded, count, byteStride, mode, filter, target) => {
    const byteLength = count * byteStride;
    views.push({
      buffer: 1, byteOffset: full, byteLength, target, ...(target === 34962 && { byteStride }),
      extensions: { [EXTENSION]: { buffer: 0, byteOffset: store(encoded), byteLength: encoded.length, byteStride, count, mode, ...(filter && { filter }) } },
    });
    full += byteLength + ((4 - (byteLength % 4)) % 4);
    return views.length - 1;
  };
  const plain = new Map();
  /** Copies data that is not part of a mesh, such as animations. */
  const keep = (index) => {
    if (!plain.has(index)) {
      const rest = { ...json.accessors[index], byteOffset: undefined };
      const data = read(index);
      let view;
      // Long clips are worth packing. Single poses are not.
      if (rest.count > 10 && rest.componentType === FLOAT && rest.type !== 'MAT4') {
        const stride = SIZE[rest.type] * 4;
        const filtered = MeshoptEncoder.encodeFilterExp(data, rest.count, stride, 16, 'Separate');
        view = compressed(MeshoptEncoder.encodeVertexBuffer(filtered, rest.count, stride), rest.count, stride, 'ATTRIBUTES', 'EXPONENTIAL');
      } else view = views.push({ buffer: 0, byteOffset: store(Buffer.from(data.buffer)), byteLength: data.byteLength }) - 1;
      plain.set(index, accessors.push({ ...rest, bufferView: view }) - 1);
    }
    return plain.get(index);
  };

  const done = new Map();
  for (const p of primitives) {
    const names = Object.entries(p.attributes);
    const alone = [p.indices, ...Object.values(p.attributes)].every((i) => users.get(i) === 1);
    const count = json.accessors[p.attributes.POSITION].count;
    let remap = null;
    let kept = count;
    const triangles = new Uint32Array(read(p.indices));
    if (alone) [remap, kept] = MeshoptEncoder.reorderMesh(triangles, true, true);
    for (const [name, index] of names) {
      if (!done.has(index)) {
        const accessor = json.accessors[index];
        const width = SIZE[accessor.type];
        const from = read(index);
        const data = new from.constructor(kept * width);
        for (let i = 0; i < count; i++) {
          const to = remap ? remap[i] : i;
          // Vertices that no triangle uses have nowhere to go.
          if (to < kept) data.set(from.subarray(i * width, (i + 1) * width), to * width);
        }
        const stride = width * from.BYTES_PER_ELEMENT;
        const rest = { ...accessor, byteOffset: undefined };
        let view;
        if (accessor.componentType === FLOAT) {
          const kind = name.split('_')[0];
          const filtered = MeshoptEncoder.encodeFilterExp(data, kept, stride, BITS[kind] ?? 16, kind === 'POSITION' || kind === 'NORMAL' ? 'SharedVector' : 'Separate');
          view = compressed(MeshoptEncoder.encodeVertexBuffer(filtered, kept, stride), kept, stride, 'ATTRIBUTES', 'EXPONENTIAL', 34962);
        } else {
          view = compressed(MeshoptEncoder.encodeVertexBuffer(new Uint8Array(data.buffer), kept, stride), kept, stride, 'ATTRIBUTES', undefined, 34962);
        }
        done.set(index, accessors.push({ ...rest, count: kept, bufferView: view }) - 1);
      }
      p.attributes[name] = done.get(index);
    }
    if (!done.has(p.indices)) {
      const wide = kept > 65535;
      const list = wide ? triangles : new Uint16Array(triangles);
      const bytes = new Uint8Array(list.buffer);
      const stride = wide ? 4 : 2;
      const view = compressed(MeshoptEncoder.encodeIndexBuffer(bytes, list.length, stride), list.length, stride, 'TRIANGLES', undefined, 34963);
      done.set(p.indices, accessors.push({ type: 'SCALAR', componentType: wide ? U32 : U16, count: list.length, bufferView: view }) - 1);
    }
    p.indices = done.get(p.indices);
  }
  for (const skin of json.skins ?? []) if (skin.inverseBindMatrices !== undefined) skin.inverseBindMatrices = keep(skin.inverseBindMatrices);
  for (const a of json.animations ?? []) for (const s of a.samplers) [s.input, s.output] = [keep(s.input), keep(s.output)];
  for (const image of json.images ?? []) {
    const view = json.bufferViews[image.bufferView];
    const data = bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength);
    views.push({ buffer: 0, byteOffset: store(Buffer.from(data)), byteLength: data.length });
    image.bufferView = views.length - 1;
  }
  store(Buffer.alloc(0));
  const tail = Buffer.alloc((4 - (size % 4)) % 4);
  const out = Buffer.concat([...parts, tail]);
  json.accessors = accessors;
  json.bufferViews = views;
  json.buffers = [{ byteLength: out.length }, { byteLength: full, extensions: { [EXTENSION]: { fallback: true } } }];
  json.extensionsUsed = [...(json.extensionsUsed ?? []), EXTENSION];
  json.extensionsRequired = [...(json.extensionsRequired ?? []), EXTENSION];
  return writeGlb(json, out);
}

if (argv[1] && import.meta.url === pathToFileURL(argv[1]).href) {
  for (const path of argv.slice(2)) {
    const before = readFileSync(path);
    const after = await pack(before);
    if (after !== before) writeFileSync(path, after);
    console.log(path, before.length, '->', after.length);
  }
}
