import type { SurfaceId } from '../physics/surfaces';
import type { WeatherId } from './weather';

export type FeatureKind = 'bridge' | 'ford' | 'jump' | 'crest' | 'narrow' | 'animals' | 'tunnel' | 'village' | 'leap' | 'torrent';
export type Biome = 'forest' | 'alpine' | 'nordic' | 'desert' | 'moor';

export interface StageSpec {
  readonly id: string;
  readonly name: string;
  readonly location: string;
  /** Timed distance in metres. Ignored for the endless route. */
  readonly length: number;
  readonly endless?: boolean;
  readonly seed: number;
  readonly biome: Biome;
  /** Road surface from a given fraction of the stage onwards. */
  readonly surfaces: readonly (readonly [from: number, surface: SurfaceId])[];
  /** Placed evenly along the stage, in this order. */
  readonly features: readonly FeatureKind[];
  /** 0..1, how twisty the road is. */
  readonly twist: number;
  /** Multiplier for slopes. */
  readonly hills: number;
  readonly halfWidth: number;
  readonly weather: WeatherId;
  /** Snow lies here all year round. */
  readonly frozen?: boolean;
  /** No accidents on the road. */
  readonly calm?: boolean;
  /** One road with a lane for each of two cars, walls along its edges, and stands on both sides. */
  readonly arena?: boolean;
}

/** The weather a stage really gets: rain turns to snow where it is frozen. */
export function weatherOn(spec: StageSpec, weather: WeatherId): WeatherId {
  return spec.frozen && weather === 'rain' ? 'snow' : weather;
}

export const STAGES: readonly StageSpec[] = [
  {
    id: 'mulini', name: 'Valle dei Mulini', location: 'Appennino, Italia', length: 3000, seed: 11, biome: 'forest',
    surfaces: [[0, 'gravel'], [0.62, 'asphalt']], features: ['crest', 'bridge', 'animals', 'ford', 'narrow', 'jump'],
    twist: 0.5, hills: 0.8, halfWidth: 4, weather: 'sun',
  },
  {
    id: 'lupo', name: 'Passo del Lupo', location: 'Dolomiti, Italia', length: 5000, seed: 27, biome: 'alpine',
    surfaces: [[0, 'asphalt']], features: ['narrow', 'crest', 'bridge', 'animals', 'narrow', 'crest', 'bridge'],
    twist: 1, hills: 1.25, halfWidth: 3.9, weather: 'sunset',
  },
  {
    id: 'bianco', name: 'Lago Bianco', location: 'Lapponia, Finlandia', length: 4000, seed: 42, biome: 'nordic',
    surfaces: [[0, 'snow']], features: ['crest', 'animals', 'jump', 'bridge', 'narrow', 'crest'],
    twist: 0.45, hills: 0.6, halfWidth: 4.2, weather: 'snow', frozen: true,
  },
  {
    id: 'dune', name: 'Dune Rosse', location: 'Merzouga, Marocco', length: 3400, seed: 58, biome: 'desert',
    surfaces: [[0, 'sand'], [0.55, 'gravel'], [0.8, 'sand']], features: ['jump', 'crest', 'animals', 'ford', 'jump', 'crest'],
    twist: 0.35, hills: 0.9, halfWidth: 4.6, weather: 'wind',
  },
  {
    id: 'nero', name: 'Bosco Nero', location: 'Galles, Regno Unito', length: 3200, seed: 73, biome: 'moor',
    surfaces: [[0, 'gravel'], [0.3, 'mud']], features: ['ford', 'narrow', 'animals', 'ford', 'crest', 'bridge'],
    twist: 0.7, hills: 0.8, halfWidth: 3.8, weather: 'rain',
  },
  {
    id: 'foresta', name: 'Mille Dossi', location: 'Jyväskylä, Finlandia', length: 6200, seed: 95, biome: 'nordic',
    surfaces: [[0, 'gravel']], features: ['jump', 'crest', 'jump', 'animals', 'bridge', 'jump', 'crest', 'ford', 'jump', 'narrow'],
    twist: 0.3, hills: 0.7, halfWidth: 4.4, weather: 'sun',
  },
  {
    id: 'lanterne', name: 'Notte delle Lanterne', location: 'Langhe, Italia', length: 4600, seed: 131, biome: 'forest',
    surfaces: [[0, 'asphalt'], [0.45, 'gravel']], features: ['crest', 'narrow', 'jump', 'bridge', 'crest', 'narrow'],
    twist: 0.65, hills: 0.9, halfWidth: 4.1, weather: 'night',
  },
  {
    id: 'borgo', name: 'Borgo dei Falchi', location: 'Liguria, Italia', length: 5400, seed: 167, biome: 'forest',
    surfaces: [[0, 'asphalt'], [0.26, 'gravel'], [0.74, 'asphalt']],
    features: ['village', 'leap', 'tunnel', 'torrent', 'bridge', 'leap', 'tunnel', 'village'],
    twist: 0.55, hills: 0.9, halfWidth: 4.1, weather: 'sunset',
  },
];

/** Never ends. The seed, first surface, and weather are drawn for each run. */
export const OPEN_WORLD: StageSpec = {
  id: 'open', name: 'Mondo aperto', location: 'Percorso infinito', length: 0, endless: true, seed: 1, biome: 'forest',
  surfaces: [], features: ['bridge', 'crest', 'village', 'jump', 'tunnel', 'animals', 'ford', 'leap', 'narrow', 'torrent'],
  twist: 0.6, hills: 0.9, halfWidth: 4.1, weather: 'sun',
};
