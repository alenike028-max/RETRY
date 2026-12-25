import type { Language } from '../ui/i18n';

/** Reads pace notes aloud with the voices installed on the device. */
export class CoDriverVoice {
  enabled = true;
  volume = 1;
  /** Seconds from asking for a line to its last word, learnt from the lines so far. */
  private usual = 1.8;
  private freeAt = 0;

  /** Seconds a line asked for now needs, including the one still being read. */
  get talk(): number {
    return this.enabled ? this.usual + Math.max(0, this.freeAt - performance.now() / 1000) : 0;
  }

  say(text: string, language: Language): void {
    if (!this.enabled || typeof speechSynthesis === 'undefined') return;
    // A late note is worse than a missing one, so drop the backlog.
    if (speechSynthesis.pending) speechSynthesis.cancel();
    const line = new SpeechSynthesisUtterance(text);
    line.lang = language === 'it' ? 'it-IT' : 'en-GB';
    const voices = speechSynthesis.getVoices().filter((v) => v.lang.startsWith(language));
    // Voices from the internet can start a second late.
    line.voice = voices.find((v) => v.localService) ?? voices[0] ?? null;
    line.rate = 1.4;
    line.volume = this.volume;
    const asked = performance.now() / 1000;
    const waited = !speechSynthesis.speaking;
    this.freeAt = Math.max(asked, this.freeAt) + this.usual;
    line.onend = () => {
      const now = performance.now() / 1000;
      this.freeAt = now;
      // Single words, such as the countdown, say nothing about pace notes.
      if (waited && text.includes(' ')) this.usual += (Math.min(now - asked, 4) - this.usual) * 0.3;
    };
    speechSynthesis.speak(line);
  }

  get speaking(): boolean {
    return typeof speechSynthesis !== 'undefined' && speechSynthesis.speaking;
  }

  stop(): void {
    this.freeAt = 0;
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
  }
}
