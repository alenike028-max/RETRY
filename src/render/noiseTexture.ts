import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat } from 'three/webgpu';
import { fbm, seededRandom } from '../world/noise';

const SIZE = 256;

/** Tiling noise. R: broad patches, G: medium detail, B: fine grain, A: a second broad layer. */
export function createNoiseTexture(): DataTexture {
  const random = seededRandom(77);
  const data = new Uint8Array(SIZE * SIZE * 4);
  const level = (v: number): number => Math.max(0, Math.min(255, 127.5 + 190 * v));
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const u = x / SIZE;
      const v = y / SIZE;
      const i = (y * SIZE + x) * 4;
      data[i] = level(fbm(u * 6, v * 6, 4, 6));
      data[i + 1] = level(fbm(u * 28, v * 28, 3, 28));
      data[i + 2] = random() * 255;
      data[i + 3] = level(fbm(u * 5 + 0.5, v * 5 + 0.5, 4, 5));
    }
  }
  const texture = new DataTexture(data, SIZE, SIZE, RGBAFormat);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}
