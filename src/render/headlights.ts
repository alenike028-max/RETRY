import { Group, SpotLight } from 'three/webgpu';

/**
 * The two beams of the player's car. They stay in the scene at no power when off,
 * because adding or removing a light makes three.js rebuild every material, which stops the game for a second.
 */
export class Headlights {
  readonly root = new Group();
  private readonly beams = [1, -1].map((side) => {
    const beam = new SpotLight('#eaf1ff', 0, 130, 0.42, 0.55, 1.5);
    beam.position.set(side * 0.6, 0.25, 2.1);
    beam.target.position.set(side * 0.9, -0.9, 22);
    this.root.add(beam, beam.target);
    return beam;
  });

  get power(): number[] {
    return this.beams.map((b) => b.intensity);
  }

  /** `working` is the left and the right beam. The extra lamps throw the same beams farther and wider. */
  set(power: number, working: readonly boolean[], extra = false): void {
    this.beams.forEach((beam, i) => {
      beam.intensity = working[i] === false ? 0 : power;
      [beam.distance, beam.angle] = extra ? [260, 0.5] : [130, 0.42];
    });
  }
}
