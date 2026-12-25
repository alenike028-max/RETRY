import { STATIONS } from '../music/stations';
import { useText } from './context';

const AUTHOR = 'Alessandro Fina';
const SKETCHFAB = 'https://sketchfab.com';
const LICENCES = 'https://creativecommons.org/licenses';

/** Third-party models. Their licences require these credits. Keep in step with `docs/ASSETS.md`. */
const MODELS = [
  {
    title: 'WRC Hyundai i20 2017', url: `${SKETCHFAB}/3d-models/wrc-hyundai-i20-2017-wwwvecarzcom-7cd9d2fd1c8c45b0af71fecc54375685`,
    author: 'vecarz', profile: `${SKETCHFAB}/heynic`, licence: 'CC BY-NC-SA 4.0', terms: `${LICENCES}/by-nc-sa/4.0/`,
  },
  {
    title: 'Toyota GR Yaris Rally WRC', url: `${SKETCHFAB}/3d-models/toyota-gr-yaris-rally-wrc-wwwvecarzcom-1c2ce5ff548f4ab49d72183d1e0f2afe`,
    author: 'vecarz', profile: `${SKETCHFAB}/heynic`, licence: 'CC BY 4.0', terms: `${LICENCES}/by/4.0/`,
  },
  {
    title: 'Rally driver character', url: `${SKETCHFAB}/3d-models/rally-driver-character-a0fb3a4b28b8450e993a7a5913dbf70f`,
    author: '3dUVpro', profile: `${SKETCHFAB}/3dUVpro`, licence: 'CC BY 4.0', terms: `${LICENCES}/by/4.0/`,
  },
  {
    title: 'Low Poly Tree Scene Free', url: `${SKETCHFAB}/3d-models/low-poly-tree-scene-free-89daa5e21f0d4f08a59dba0d566e88bd`,
    author: 'Nicholas-3D', profile: `${SKETCHFAB}/Nicholas01`, licence: 'CC BY 4.0', terms: `${LICENCES}/by/4.0/`,
  },
  {
    title: 'FREE Lancia Delta HF Integrale evo 2', url: `${SKETCHFAB}/3d-models/free-lancia-delta-hf-integrale-evo-2-85614131e0dc4613a948472aaa935fc7`,
    author: 'TARANTULA', profile: `${SKETCHFAB}/begemot.988888`, licence: 'CC BY 4.0', terms: `${LICENCES}/by/4.0/`,
  },
  {
    title: '2025 Audi A3 Sportback - Pegasus 3 Rally Car', url: `${SKETCHFAB}/3d-models/2025-audi-a3-sportback-pegasus-3-rally-car-c011c3de96d0439eafc27351db386dbb`,
    author: 'Ddiaz Design', profile: `${SKETCHFAB}/ddiaz-design`, licence: 'CC BY-NC-SA 4.0', terms: `${LICENCES}/by-nc-sa/4.0/`,
  },
  {
    title: 'Generic passenger car pack', url: `${SKETCHFAB}/3d-models/generic-passenger-car-pack-20f9af9b8a404d5cb022ac6fe87f21f5`,
    author: 'Comrade1280', profile: `${SKETCHFAB}/comrade1280`, licence: 'CC BY 4.0', terms: `${LICENCES}/by/4.0/`,
  },
  {
    title: 'Display Tent', url: `${SKETCHFAB}/3d-models/display-tent-3a4443d29ae34efcbf6a4e97993a216e`,
    author: 'Dimension Dazzle', profile: `${SKETCHFAB}/Dimension_Dazzle`, licence: 'CC BY 4.0', terms: `${LICENCES}/by/4.0/`,
  },
  {
    title: "LCT 3000 '95 - Low poly model", url: `${SKETCHFAB}/3d-models/lct-3000-95-low-poly-model-663a0953c038434a918cb85725c88ffa`,
    author: 'Daniel Zhabotinsky', profile: `${SKETCHFAB}/DanielZhabotinsky`, licence: 'CC BY 4.0', terms: `${LICENCES}/by/4.0/`,
  },
  {
    title: 'Truck Trailer FREE', url: `${SKETCHFAB}/3d-models/truck-trailer-free-575958a53e3d4e9f8bcfb1ee2cef67bf`,
    author: 'NLM', profile: `${SKETCHFAB}/NLM-Group`, licence: 'CC BY 4.0', terms: `${LICENCES}/by/4.0/`,
  },
  {
    title: 'Tool Chest', url: `${SKETCHFAB}/3d-models/tool-chest-7bdb028ee24e473c9c44f0aefdf1641e`,
    author: 'Fredrik Johansen', profile: `${SKETCHFAB}/kird3rf`, licence: 'CC BY 4.0', terms: `${LICENCES}/by/4.0/`,
  },
  {
    title: 'Diesel generator', url: `${SKETCHFAB}/3d-models/diesel-generator-7a0b72c7d01944a8aafab59d44eb120e`,
    author: 'epilogueronin', profile: `${SKETCHFAB}/epilogueronin`, licence: 'CC BY 4.0', terms: `${LICENCES}/by/4.0/`,
  },
  {
    title: 'Old, dirty, stacked tires, PBR textures [free]', url: `${SKETCHFAB}/3d-models/old-dirty-stacked-tires-pbr-textures-free-f9d64bd1fdde49fe8571f83f59114663`,
    author: 'ZiemniaQ', profile: `${SKETCHFAB}/ZiemniaQ`, licence: 'CC BY 4.0', terms: `${LICENCES}/by/4.0/`,
  },
  {
    title: 'Street Asset Pack', url: `${SKETCHFAB}/3d-models/street-asset-pack-f3eb47d02e2e4ab290e66752fa354b48`,
    author: 'vmatthew', profile: `${SKETCHFAB}/vmatthew`, licence: 'CC BY 4.0', terms: `${LICENCES}/by/4.0/`,
  },
] as const;

function Out({ href, children }: { href: string; children: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}

/** Albums on the radio, one entry per artist and licence. */
const MUSIC = [...new Map(STATIONS.flatMap((s) => s.tracks).map((t) => [`${t.artist} ${t.stream?.licence}`, t])).values()];

export function Credits() {
  const text = useText();
  return (
    <>
      <p className="author">
        <span className="quiet">{text.gameBy}</span>
        <strong>{AUTHOR}</strong>
      </p>
      <h2>{text.models}</h2>
      <ul className="credits">
        {MODELS.map((m) => (
          <li key={m.title}>
            <Out href={m.url}>{m.title}</Out>
            <span className="quiet">
              <Out href={m.profile}>{m.author}</Out>, <Out href={m.terms}>{m.licence}</Out>
            </span>
          </li>
        ))}
      </ul>
      <p className="quiet">{text.modelChanges}</p>
      <h2>{text.radioMusic}</h2>
      <ul className="credits">
        {MUSIC.map(({ artist, stream }) => (
          <li key={artist + stream?.licence}>
            <Out href={stream?.page ?? ''}>{artist}</Out>
            <span className="quiet">
              <Out href={stream?.terms ?? ''}>{stream?.licence ?? ''}</Out>, Internet Archive
            </span>
          </li>
        ))}
      </ul>
      <p className="quiet">{text.trademarks}</p>
    </>
  );
}
