import { BufferAttribute, BufferGeometry } from 'three/webgpu';
import { expect, it } from 'vitest';
import { CROWD, prepare, STAFF } from '../src/render/spectators';

it('faces keep their own colour while clothes are dyed', () => {
  const spots = { crown: [0, 1.75, 0], chin: [0.05, 1.52, 0.1], chest: [0, 1.25, 0.1], raisedHand: [0.4, 2.0, 0], knee: [0.1, 0.5, 0] };
  const source = new BufferGeometry();
  source.setAttribute('position', new BufferAttribute(new Float32Array(Object.values(spots).flat()), 3));
  const body = prepare(source, CROWD, true).geometry.getAttribute('body');
  const parts = Object.fromEntries(Object.keys(spots).map((name, i) => [name, body.getX(i)]));
  expect(parts).toEqual({ crown: STAFF, chin: STAFF, chest: CROWD, raisedHand: CROWD, knee: CROWD });
});
