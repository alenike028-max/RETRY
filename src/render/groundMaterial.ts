import { abs, attribute, cameraViewMatrix, color, float, fract, mix, normalWorldGeometry, positionWorld, smoothstep, texture, vec2, vec3, vec4 } from 'three/tsl';
import { type DataTexture, MeshStandardNodeMaterial } from 'three/webgpu';
import { ENV } from './environment';

/**
 * One material for terrain and road, so verges blend without a seam.
 * Attributes: `road` = signed distance across, distance along, and half width;
 * `splat` = asphalt, gravel, mud, snow weights; `sand` = sand weight.
 */
export function createGroundMaterial(noise: DataTexture, detailMap: DataTexture): MeshStandardNodeMaterial {
  const road = attribute<'vec3'>('road', 'vec3');
  const splat = attribute<'vec4'>('splat', 'vec4');
  const sandy = attribute<'float'>('sand', 'float');
  const across = abs(road.x);
  const at = positionWorld.xz;
  const { wet, snow: snowfall } = ENV;

  const vast = texture(noise, at.mul(1 / 610));
  const broad = texture(noise, at.mul(1 / 90));
  const patch = texture(noise, at.mul(1 / 17));
  const detail = texture(noise, at.mul(1 / 5));
  const grain = texture(noise, at.mul(1 / 2.3)).b;
  const near = texture(detailMap, at.mul(1 / 3.1));
  const wide = texture(detailMap, at.mul(1 / 11).add(0.37));

  // Off-road ground.
  const steep = smoothstep(0.66, 0.86, normalWorldGeometry.y.add(patch.r.sub(0.5).mul(0.14)));
  const meadow = mix(ENV.meadowA, ENV.meadowB, smoothstep(0.3, 0.75, broad.r));
  const grass = mix(meadow, ENV.soil, smoothstep(0.6, 0.8, patch.a).mul(0.7)).mul(detail.g.mul(0.7).add(0.62));
  const rock = ENV.rock.mul(vast.r.add(broad.g).mul(0.5).add(0.45)).mul(broad.a.mul(0.5).add(0.7)).mul(near.b.mul(0.5).add(0.72));
  const altitudeSnow = smoothstep(150, 205, positionWorld.y.add(vast.a.mul(90)));
  const snowy = snowfall.mul(1.4).add(altitudeSnow).clamp(0, 1);
  const lying = smoothstep(0.35, 0.6, snowy.add(patch.r.sub(0.5).mul(0.5))).mul(steep.mul(0.7).add(0.3));
  const snow = mix(color('#c6d4e2'), color('#f3f6f8'), detail.r);
  const wild = mix(mix(rock, grass, steep), snow, lying);

  // Two lighter or darker bands follow the usual wheel paths.
  const ruts = smoothstep(0.1, 0.7, abs(across.sub(1.1)).add(patch.g.sub(0.5).mul(0.7))).oneMinus();
  const half = road.z;

  // Asphalt: aggregate, patched repairs, sealed and open cracks, worn paint.
  const aggregate = near.g.mul(0.3).add(grain.mul(0.25)).add(0.72);
  const repair = smoothstep(0.66, 0.68, wide.a);
  const cracks = wide.r.max(near.r.mul(smoothstep(0.5, 0.75, wide.a))).mul(smoothstep(0.2, 0.55, patch.a.add(0.12)));
  const tar = mix(color('#4b4c4f'), color('#333437'), repair).mul(aggregate).mul(patch.r.mul(0.4).add(0.8)).mul(ruts.mul(-0.12).add(1));
  const edgeLine = smoothstep(0.06, 0.09, abs(across.sub(half.sub(0.35)))).oneMinus();
  const centreLine = smoothstep(0.05, 0.08, across).oneMinus().mul(smoothstep(0.47, 0.48, abs(fract(road.y.div(9)).sub(0.5)).mul(2)).oneMinus());
  const paint = edgeLine.add(centreLine).clamp(0, 1).mul(smoothstep(0.2, 0.5, detail.g.add(grain.mul(0.3))));
  const asphalt = mix(mix(tar, color('#cfcdc4'), paint.mul(0.85)), color('#0c0c0d'), cracks.mul(0.85));

  const gravel = mix(color('#85745c'), color('#b0a188'), detail.r).mul(near.b.mul(0.75).add(0.52)).mul(ruts.mul(-0.22).add(1));
  const puddle = smoothstep(0.42, 0.62, patch.r.add(ruts.mul(0.3)));
  const mud = mix(color('#69502f'), color('#2f2215'), puddle).mul(near.b.mul(0.5).add(0.68));
  const packed = mix(color('#c6d0da'), color('#8d9cab'), ruts.mul(0.85)).mul(near.b.mul(0.25).add(0.82));
  const dune = mix(color('#c08a4e'), color('#d9a868'), detail.r).mul(near.b.mul(0.25).add(0.82)).mul(ruts.mul(-0.16).add(1));
  const dry = asphalt.mul(splat.x).add(gravel.mul(splat.y)).add(mud.mul(splat.z)).add(packed.mul(splat.w)).add(dune.mul(sandy));

  // Fresh snow covers the road too, pressed darker by traffic.
  const covered = snowfall.mul(smoothstep(0, 0.5, snowfall.add(patch.r.sub(0.5).mul(0.3))));
  const surface = mix(dry, packed, covered);

  // Water gathers in ruts and low patches when it rains, and in mud always.
  const low = wide.a.mul(0.6).add(ruts.mul(0.28)).add(patch.g.mul(0.2));
  const standing = smoothstep(0.52, 0.66, low.mul(wet.mul(0.75).add(0.25))).mul(wet).mul(splat.w.add(covered).oneMinus().clamp(0, 1)).mul(sandy.mul(-0.8).add(1));
  const muddyWater = puddle.mul(splat.z).mul(wet.mul(0.4).add(0.6));
  const pool = standing.max(muddyWater).mul(covered.oneMinus());

  const ragged = patch.g.sub(0.5).mul(1.5).add(detail.g.sub(0.5)).mul(splat.x.mul(-0.85).add(1));
  const onRoad = smoothstep(-0.25, 0.25, across.add(ragged).sub(half.add(0.1))).oneMinus();

  // Small-scale relief from finite differences of the height maps.
  const e = 1 / 1024;
  const slope = (scale: number) => {
    const at0 = at.mul(1 / scale);
    const h = texture(detailMap, at0);
    return vec2(texture(detailMap, at0.add(vec2(e * 2, 0))).b.sub(h.b), texture(detailMap, at0.add(vec2(0, e * 2))).b.sub(h.b));
  };
  const relief = slope(3.1).add(slope(11).mul(0.8));
  const crackEdge = vec2(
    texture(detailMap, at.mul(1 / 11).add(0.37).add(vec2(e, 0))).r.sub(wide.r),
    texture(detailMap, at.mul(1 / 11).add(0.37).add(vec2(0, e))).r.sub(wide.r),
  ).mul(splat.x).mul(-0.9);
  const loose = splat.y.mul(1.3).add(splat.z.mul(1.2)).add(splat.w.mul(0.5)).add(sandy.mul(0.6)).add(splat.x.mul(0.18));
  const strength = mix(float(1.2).mul(lying.mul(-0.6).add(1)), loose, onRoad).mul(pool.mul(onRoad).mul(-0.96).add(1));
  const bump = relief.mul(strength).add(crackEdge.mul(onRoad).mul(pool.oneMinus()));
  const normal = normalWorldGeometry.sub(vec3(bump.x, 0, bump.y)).normalize();

  const material = new MeshStandardNodeMaterial({ metalness: 0 });
  const soaked = wet.mul(lying.oneMinus()).mul(covered.oneMinus());
  const base = mix(wild, surface, onRoad);
  material.colorNode = base.mul(soaked.mul(-0.42).add(1)).mul(pool.mul(onRoad).mul(-0.45).add(1));
  const dampRoad = mix(float(0.88), float(0.36), soaked.mul(splat.x.mul(0.6).add(0.4)));
  const roadRough = mix(dampRoad.sub(splat.w.mul(0.25)), float(0.035), pool);
  material.roughnessNode = mix(float(0.96).sub(lying.mul(0.25)).sub(soaked.mul(0.25)), roadRough, onRoad);
  material.normalNode = cameraViewMatrix.mul(vec4(normal, 0)).xyz.normalize();
  return material;
}
