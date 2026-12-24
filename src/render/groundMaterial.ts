import {
  abs,
  attribute,
  cameraViewMatrix,
  color,
  float,
  fract,
  mix,
  normalWorldGeometry,
  positionWorld,
  smoothstep,
  texture,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { type DataTexture, MeshStandardNodeMaterial } from 'three/webgpu';
import { ROAD_HALF_WIDTH } from '../world/track';

/**
 * One material for terrain and road, so verges blend without a seam.
 * Attributes: `road` = signed distance across and distance along the road,
 * `splat` = asphalt, gravel, mud, snow weights, `cover` = snow lying off the road.
 */
export function createGroundMaterial(noise: DataTexture): MeshStandardNodeMaterial {
  const road = attribute<'vec2'>('road', 'vec2');
  const splat = attribute<'vec4'>('splat', 'vec4');
  const cover = attribute<'float'>('cover', 'float');
  const across = abs(road.x);
  const at = positionWorld.xz;

  const vast = texture(noise, at.mul(1 / 610));
  const broad = texture(noise, at.mul(1 / 90));
  const patch = texture(noise, at.mul(1 / 17));
  const detail = texture(noise, at.mul(1 / 5));
  const grain = texture(noise, at.mul(1 / 2.3)).b;

  // Off-road ground.
  const steep = smoothstep(0.72, 0.88, normalWorldGeometry.y.add(patch.r.sub(0.5).mul(0.12)));
  const meadow = mix(color('#3d4f22'), color('#76793a'), smoothstep(0.3, 0.75, broad.r));
  const grass = mix(meadow, color('#5b4a30'), smoothstep(0.62, 0.8, patch.a).mul(0.6)).mul(detail.g.mul(0.7).add(0.62));
  const rock = mix(color('#4b4a46'), color('#827d74'), vast.r.add(broad.g).mul(0.5)).mul(broad.a.mul(0.5).add(0.7));
  const altitudeSnow = smoothstep(150, 205, positionWorld.y.add(vast.a.mul(90)));
  const snowy = cover.add(altitudeSnow).clamp(0, 1);
  const patchySnow = smoothstep(0.35, 0.6, snowy.add(patch.r.sub(0.5).mul(0.7))).mul(steep.mul(0.75).add(0.25));
  const snow = mix(color('#c9d6e3'), color('#f3f6f8'), detail.r);
  const wild = mix(mix(rock, grass, steep), snow, patchySnow);

  // Road surfaces. Two lighter or darker bands follow the usual wheel paths.
  const ruts = smoothstep(0.65, 0.1, abs(across.sub(1.25)).add(patch.g.sub(0.5).mul(0.7)));
  const speckle = grain.mul(0.35).add(0.82);
  const tar = color('#46474a').mul(speckle).mul(patch.r.mul(0.35).add(0.82));
  const edgeLine = smoothstep(0.09, 0.06, abs(across.sub(3.75)));
  const centreLine = smoothstep(0.08, 0.05, across).mul(smoothstep(0.48, 0.47, abs(fract(road.y.div(9)).sub(0.5)).mul(2)));
  const paint = edgeLine.add(centreLine).clamp(0, 1).mul(smoothstep(0.2, 0.5, detail.g.add(grain.mul(0.3))));
  const asphalt = mix(tar, color('#d9d8d0'), paint.mul(0.85));
  const gravel = mix(color('#8d7d66'), color('#b3a58d'), detail.r).mul(grain.mul(0.6).add(0.68)).mul(ruts.mul(-0.2).add(1));
  const wet = smoothstep(0.45, 0.65, patch.r.add(ruts.mul(0.25)));
  const mud = mix(color('#6a5238'), color('#33261a'), wet).mul(detail.g.mul(0.6).add(0.7));
  const packed = mix(color('#c2ccd6'), color('#8797a6'), ruts.mul(0.85)).mul(detail.g.mul(0.2).add(0.88));
  const surface = asphalt.mul(splat.x).add(gravel.mul(splat.y)).add(mud.mul(splat.z)).add(packed.mul(splat.w));

  const ragged = patch.g.sub(0.5).mul(1.5).add(detail.g.sub(0.5)).mul(splat.x.mul(-0.85).add(1));
  const onRoad = smoothstep(0.25, -0.25, across.add(ragged).sub(ROAD_HALF_WIDTH + 0.1));

  // Small-scale relief from finite differences of the noise.
  const e = 1 / 256;
  const uvFine = at.mul(1 / 5);
  const relief = vec2(
    texture(noise, uvFine.add(vec2(e * 2, 0))).g.sub(detail.g),
    texture(noise, uvFine.add(vec2(0, e * 2))).g.sub(detail.g),
  );
  const loose = splat.y.mul(1.2).add(splat.z.mul(1.6)).add(splat.w.mul(0.5)).add(splat.x.mul(0.12));
  const strength = mix(float(1.3).mul(patchySnow.mul(-0.7).add(1)), loose, onRoad);
  const normal = normalWorldGeometry.sub(vec3(relief.x, 0, relief.y).mul(strength)).normalize();

  const material = new MeshStandardNodeMaterial({ metalness: 0 });
  material.colorNode = mix(wild, surface, onRoad);
  material.roughnessNode = mix(
    float(0.96).sub(patchySnow.mul(0.25)),
    float(0.86).sub(wet.mul(splat.z).mul(0.5)).sub(splat.w.mul(0.25)),
    onRoad,
  );
  material.normalNode = cameraViewMatrix.mul(vec4(normal, 0)).xyz.normalize();
  return material;
}
