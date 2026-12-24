const it = {
  title: 'Prova di guida',
  loading: 'Preparo il circuito…',
  start: 'Guida',
  resume: 'Riprendi',
  paused: 'Pausa',
  startHint: 'Invio per partire',
  error: 'Il gioco non è partito',
  errorHint: 'Serve un browser desktop aggiornato con WebGPU o WebGL 2 e accelerazione hardware attiva.',
  padReady: 'Controller collegato',
  hintBar: 'H comandi',
  surfaces: { asphalt: 'Asfalto', gravel: 'Ghiaia', mud: 'Fango', snow: 'Neve', grass: 'Fuori strada' },
  modes: { arcade: 'Arcade', simcade: 'Simcade' },
  automatic: 'Automatico',
  manual: 'Manuale',
  views: { chase: 'Inseguimento', hood: 'Cofano' },
  controls: {
    heading: 'Comandi',
    keyboard: 'Tastiera',
    pad: 'Controller',
    steer: 'Sterzo',
    throttle: 'Acceleratore',
    brake: 'Freno e retromarcia',
    handbrake: 'Freno a mano',
    shift: 'Scala / sali di marcia',
    gearbox: 'Cambio automatico o manuale',
    mode: 'Arcade o Simcade',
    camera: 'Telecamera',
    reset: 'Torna in strada',
    sectors: 'Vai ad asfalto, ghiaia, fango, neve',
    pause: 'Pausa',
    language: 'English',
    help: 'Mostra o nascondi i comandi',
    space: 'Spazio',
    leftStick: 'Levetta sinistra',
  },
};

export type Strings = typeof it;
export type Language = 'it' | 'en';

const en: Strings = {
  title: 'Test drive',
  loading: 'Preparing the circuit…',
  start: 'Drive',
  resume: 'Resume',
  paused: 'Paused',
  startHint: 'Enter to start',
  error: 'The game did not start',
  errorHint: 'You need an up-to-date desktop browser with WebGPU or WebGL 2 and hardware acceleration turned on.',
  padReady: 'Controller connected',
  hintBar: 'H controls',
  surfaces: { asphalt: 'Asphalt', gravel: 'Gravel', mud: 'Mud', snow: 'Snow', grass: 'Off road' },
  modes: { arcade: 'Arcade', simcade: 'Simcade' },
  automatic: 'Automatic',
  manual: 'Manual',
  views: { chase: 'Chase', hood: 'Hood' },
  controls: {
    heading: 'Controls',
    keyboard: 'Keyboard',
    pad: 'Controller',
    steer: 'Steer',
    throttle: 'Throttle',
    brake: 'Brake and reverse',
    handbrake: 'Handbrake',
    shift: 'Shift down / up',
    gearbox: 'Automatic or manual gearbox',
    mode: 'Arcade or Simcade',
    camera: 'Camera',
    reset: 'Back to the road',
    sectors: 'Go to asphalt, gravel, mud, snow',
    pause: 'Pause',
    language: 'Italiano',
    help: 'Show or hide controls',
    space: 'Space',
    leftStick: 'Left stick',
  },
};

export const STRINGS: Readonly<Record<Language, Strings>> = { it, en };

export function detectLanguage(browserLanguage: string): Language {
  return browserLanguage.toLowerCase().startsWith('it') ? 'it' : 'en';
}
