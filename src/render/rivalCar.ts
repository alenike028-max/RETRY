import { Group, Mesh } from 'three/webgpu';
import type { Model } from './assets';
import { buildCar } from './builtCar';

/** Another competitor's car. Without a model it uses the one built in code. */
export function createRivalCar(model: Model | null): Group {
  const root = new Group();
  const body = model ? model.scene.clone(true) : buildCar();
  body.traverse((o) => {
    if (o instanceof Mesh) o.castShadow = o.receiveShadow = true;
  });
  root.add(body);
  return root;
}
