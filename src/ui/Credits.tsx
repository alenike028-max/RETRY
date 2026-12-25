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
