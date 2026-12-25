import { type AnimationClip, type Group, type Texture, CanvasTexture, SRGBColorSpace } from 'three/webgpu';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export interface Model {
  readonly scene: Group;
  readonly animations: readonly AnimationClip[];
}

const BASE = `${import.meta.env.BASE_URL}models/`;
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const cache = new Map<string, Promise<Model | null>>();

/** Address of a file, which changes with its content so that browsers can keep it. */
const address = (file: string): string => `${BASE}${file}?v=${MODEL_HASHES[file] ?? ''}`;

/** Loads a model once. Resolves to null when it is not installed, so callers can use a stand-in. */
export function loadModel(file: string): Promise<Model | null> {
  let model = cache.get(file);
  if (!model) {
    model = fetch(address(file))
      // Dev servers answer missing files with the home page.
      .then((r) => (r.ok && !r.headers.get('content-type')?.includes('text/html') ? r.arrayBuffer() : null))
      .then((data) => (data ? loader.parseAsync(data, BASE) : null))
      .catch((cause: unknown) => {
        console.warn(`Model ${file} could not be loaded`, cause);
        return null;
      });
    cache.set(file, model);
  }
  return model;
}

/** Side views of the trees next to each other, for drawing distant woods. */
export async function loadTreeAtlas(): Promise<Texture> {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size * 3;
  canvas.height = size;
  const context = canvas.getContext('2d');
  await Promise.all(
    ['tree_a', 'tree_b', 'spruce'].map(async (name, i) => {
      const image = new Image();
      image.src = address(`${name}.webp`);
      await image.decode();
      context?.drawImage(image, i * size, 0, size, size);
    }),
  );
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
