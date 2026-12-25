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
  {
    title: 'race driver', url: `${SKETCHFAB}/3d-models/race-driver-e4e97df9865d466c8359fbb23e757308`,
    author: 'BELAZ', profile: `${SKETCHFAB}/asset_for_games`, licence: 'CC BY 4.0', terms: `${LICENCES}/by/4.0/`,
  },
  {
    title: 'car mechanic', url: `${SKETCHFAB}/3d-models/car-mechanic-0728feefdd174869ac7d22017cb5a077`,
    author: 'BELAZ', profile: `${SKETCHFAB}/asset_for_games`, licence: 'CC BY 4.0', terms: `${LICENCES}/by/4.0/`,
  },
  {
    title: 'Angry Mob of Protesters posed (and animated)', url: `${SKETCHFAB}/3d-models/angry-mob-of-protesters-posed-and-animated-dca0708b0944428386c83b875d7e5547`,
    author: 'Jungle Jim', profile: `${SKETCHFAB}/jungle_jim`, licence: 'CC BY 4.0', terms: `${LICENCES}/by/4.0/`,
  },
  {
    title: 'Background People for Blender promo | Animated', url: `${SKETCHFAB}/3d-models/background-people-for-blender-promo-animated-ee74d352e49347658dd8675ffebf13eb`,
    author: 'Jungle Jim', profile: `${SKETCHFAB}/jungle_jim`, licence: 'CC BY 4.0', terms: `${LICENCES}/by/4.0/`,
  },
  {
    title: 'Nathan Animated 003 - Walking 3D Man', url: `${SKETCHFAB}/3d-models/nathan-animated-003-walking-3d-man-143a2b1ea5eb4385ae90a73657aca3bc`,
    author: 'Renderpeople', profile: `${SKETCHFAB}/renderpeople`, licence: 'CC BY 4.0', terms: `${LICENCES}/by/4.0/`,
  },
  {
    title: 'Sophia Animated 003 - Animated 3D Woman', url: `${SKETCHFAB}/3d-models/sophia-animated-003-animated-3d-woman-dc448c3be0e74f96a55fb475a13433cf`,
    author: 'Renderpeople', profile: `${SKETCHFAB}/renderpeople`, licence: 'CC BY 4.0', terms: `${LICENCES}/by/4.0/`,
  },
  {
    title: 'Pointing Construction Worker', url: `${SKETCHFAB}/3d-models/pointing-construction-worker-823c6c3f35574543b5efa715ce469b5c`,
    author: 'restore50', profile: `${SKETCHFAB}/restore50`, licence: 'CC BY 4.0', terms: `${LICENCES}/by/4.0/`,
  },
  {
    title: 'Realistic Animated Elk 3D Model', url: `${SKETCHFAB}/3d-models/realistic-animated-elk-3d-model-787834f9caa2474d9f1814b807c072d7`,
    author: 'WildMesh 3D', profile: `${SKETCHFAB}/WildMesh_3D`, licence: 'CC BY 4.0', terms: `${LICENCES}/by/4.0/`,
  },
  {
    title: 'Realistic Animated Doe 3D Model', url: `${SKETCHFAB}/3d-models/realistic-animated-doe-3d-model-b6172618aa304473a4cf7b9246c0a218`,
    author: 'WildMesh 3D', profile: `${SKETCHFAB}/WildMesh_3D`, licence: 'CC BY 4.0', terms: `${LICENCES}/by/4.0/`,
  },
  {
    title: 'BOAR - Realistic 3D Model (DEMO FREE)', url: `${SKETCHFAB}/3d-models/boar-realistic-3d-model-demo-free-a432fd38a899498e9a2abcc4d3027d87`,
    author: 'WildMesh 3D', profile: `${SKETCHFAB}/WildMesh_3D`, licence: 'CC BY-NC 4.0', terms: `${LICENCES}/by-nc/4.0/`,
  },
  {
    title: 'Camel', url: `${SKETCHFAB}/3d-models/camel-99af7daa5baf450ea7b809937937e6d5`,
    author: 'eb78', profile: `${SKETCHFAB}/E.A.Cornell`, licence: 'CC BY 4.0', terms: `${LICENCES}/by/4.0/`,
  },
  {
    title: 'ULTIMATE ANIMAL PACK |100 ANIMALS | 50% OFF', url: `${SKETCHFAB}/3d-models/ultimate-animal-pack-100-animals-50-off-aaa579e037ee47c5b89df5d5f7a7e35a`,
    author: 'WildMesh 3D', profile: `${SKETCHFAB}/WildMesh_3D`, licence: 'CC BY-NC 4.0', terms: `${LICENCES}/by-nc/4.0/`,
  },
  {
    title: 'Rocks Set Stone Collection Scan', url: `${SKETCHFAB}/3d-models/rocks-set-stone-collection-scan-b45a40fd145c4b9ba7bc5351d344db17`,
    author: "Per's Scan Collection", profile: `${SKETCHFAB}/perz_scans`, licence: 'CC BY 4.0', terms: `${LICENCES}/by/4.0/`,
  },
  {
    title: 'GuardRail and Terminal', url: `${SKETCHFAB}/3d-models/guardrail-and-terminal-693dee3dc6a1495f90ab0ba1f8237cb4`,
    author: 'xplanepilot', profile: `${SKETCHFAB}/xplanepilot`, licence: 'CC BY 4.0', terms: `${LICENCES}/by/4.0/`,
  },
  {
    title: 'Stone Bridge_3arch', url: `${SKETCHFAB}/3d-models/stone-bridge-3arch-58691a67ba774f2bbccff7ce8f85d1d8`,
    author: 'xplanepilot', profile: `${SKETCHFAB}/xplanepilot`, licence: 'CC BY 4.0', terms: `${LICENCES}/by/4.0/`,
  },
  {
    title: 'Wooden Log Cabin', url: `${SKETCHFAB}/3d-models/wooden-log-cabin-21bf3df011b147598cdb43fea839cef7`,
    author: 'donnichols', profile: `${SKETCHFAB}/donnichols`, licence: 'CC BY 4.0', terms: `${LICENCES}/by/4.0/`,
  },
  {
    title: 'Russian Izba - Low-Poly 3D Game Asset', url: `${SKETCHFAB}/3d-models/russian-izba-low-poly-3d-game-asset-b9b78aa1cf1c495b8f223feecebd661c`,
    author: 'SergeyLubivui', profile: `${SKETCHFAB}/sergei_8888`, licence: 'CC BY 4.0', terms: `${LICENCES}/by/4.0/`,
  },
  {
    title: 'Old Wooden Barn (House 4)', url: `${SKETCHFAB}/3d-models/old-wooden-barn-house-4-3366ee69c2dd4908a99f386e07faa1d6`,
    author: 'Blenderust', profile: `${SKETCHFAB}/narighillya`, licence: 'CC BY 4.0', terms: `${LICENCES}/by/4.0/`,
  },
  {
    title: 'Hay Bales', url: `${SKETCHFAB}/3d-models/hay-bales-6b775049e57e4d9da87977905493ebfb`,
    author: 'FrodoUndead', profile: `${SKETCHFAB}/FrodoUndead`, licence: 'CC BY 4.0', terms: `${LICENCES}/by/4.0/`,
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
      <p className="quiet">
        {text.coversNote} <Out href="https://www.clevelandart.org/open-access">Cleveland Museum of Art</Out>, CC0.
      </p>
      <p className="quiet">
        {text.voiceNote} <Out href="https://huggingface.co/hexgrad/Kokoro-82M">Kokoro-82M</Out> (hexgrad), Apache 2.0.
      </p>
      <p className="quiet">{text.trademarks}</p>
    </>
  );
}
