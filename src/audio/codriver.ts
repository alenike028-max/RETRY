import type { Language } from '../ui/i18n';

/** Reads pace notes aloud with the voices installed on the device. */
export class CoDriverVoice {
  enabled = true;
  volume = 1;

  say(text: string, language: Language): void {
    if (!this.enabled || typeof speechSynthesis === 'undefined') return;
    // A late note is worse than a missing one, so drop the backlog.
    if (speechSynthesis.pending) speechSynthesis.cancel();
    const line = new SpeechSynthesisUtterance(text);
    line.lang = language === 'it' ? 'it-IT' : 'en-GB';
    line.voice = speechSynthesis.getVoices().find((v) => v.lang.startsWith(language)) ?? null;
    line.rate = 1.25;
    line.volume = this.volume;
    speechSynthesis.speak(line);
  }

  get speaking(): boolean {
    return typeof speechSynthesis !== 'undefined' && speechSynthesis.speaking;
  }

  stop(): void {
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
  }
}
