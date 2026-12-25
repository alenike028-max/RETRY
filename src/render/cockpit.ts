import { CanvasTexture, Mesh, MeshBasicNodeMaterial, PlaneGeometry, type Quaternion, SRGBColorSpace, Vector3 } from 'three/webgpu';
import { gearLabel, revFraction, speedKmh } from '../ui/format';

/** The models' moving parts turn about their own Y axis. On the wheel it points at the driver. */
export const PART_AXIS = new Vector3(0, 1, 0);
/** Wheel rotation at full lock, in radians. */
export const LOCK = 2.1;

export function steeringTurn(steer: number, out: Quaternion): Quaternion {
  return out.setFromAxisAngle(PART_AXIS, -steer * LOCK);
}

export interface DashValues {
  readonly gear: number;
  readonly speed: number;
  readonly rpm: number;
}

const LEDS = 12;

export function dashReadout({ gear, speed, rpm }: DashValues): { gear: string; speed: string; leds: number } {
  return { gear: gearLabel(gear), speed: String(speedKmh(speed)), leds: Math.round(revFraction(rpm) * LEDS) };
}

/** Where the display sits: centre, size, and lean away from the driver, in the vehicle frame. */
export interface DashPlace {
  readonly at: readonly [number, number, number];
  readonly width: number;
  readonly lean: number;
}

/** The screen in front of the driver, with gear, speed, and shift lights. */
export class DashDisplay {
  readonly mesh: Mesh;
  private readonly canvas = document.createElement('canvas');
  private readonly texture: CanvasTexture;
  private shown = '';

  constructor({ at, width, lean }: DashPlace) {
    this.canvas.width = 384;
    this.canvas.height = 256;
    this.texture = new CanvasTexture(this.canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.anisotropy = 4;
    const material = new MeshBasicNodeMaterial({ map: this.texture, fog: false });
    // Bright enough to read by day, below the level that glows.
    material.color.setScalar(1.35);
    this.mesh = new Mesh(new PlaneGeometry(width, width / 1.5), material);
    this.mesh.position.set(...at);
    this.mesh.rotation.set(-lean, Math.PI, 0, 'YXZ');
    this.update({ gear: 1, speed: 0, rpm: 0 });
  }

  update(values: DashValues): void {
    const { gear, speed, leds } = dashReadout(values);
    const key = `${gear}|${speed}|${leds}`;
    if (key === this.shown) return;
    this.shown = key;
    const c = this.canvas.getContext('2d');
    if (!c) return;
    c.fillStyle = '#07090a';
    c.fillRect(0, 0, 384, 256);
    for (let i = 0; i < LEDS; i++) {
      c.fillStyle = i >= leds ? '#1d2326' : i < 6 ? '#3fbf6a' : i < 10 ? '#e0a53a' : '#e0452f';
      c.fillRect(14 + i * 30, 14, 25, 20);
    }
    c.textBaseline = 'alphabetic';
    c.fillStyle = '#f0eee8';
    c.textAlign = 'center';
    c.font = '700 210px Bahnschrift, "Arial Narrow", sans-serif';
    c.fillText(gear, 100, 222);
    c.font = '600 104px Bahnschrift, "Arial Narrow", sans-serif';
    c.fillText(speed, 278, 160);
    c.fillStyle = '#9aa3a6';
    c.font = '400 42px Bahnschrift, "Arial Narrow", sans-serif';
    c.fillText('km/h', 278, 216);
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.texture.dispose();
  }
}
