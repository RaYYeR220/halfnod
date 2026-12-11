/**
 * Dictation for the goal on the phone page: the Web Speech API's recognition, as Chrome
 * (webkitSpeechRecognition) and Safari ship it. The page asks for one short utterance; the person can
 * also stop it with a second tap.
 */

export interface SpeechAlternative {
  transcript: string;
}

export interface SpeechResult {
  readonly isFinal: boolean;
  readonly length: number;
  [index: number]: SpeechAlternative;
}

export interface SpeechResultList {
  readonly length: number;
  [index: number]: SpeechResult;
}

export interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: { resultIndex: number; results: SpeechResultList }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

export type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

export const VOICE_UNAVAILABLE = 'Voice isn’t available in this browser — type the goal on the computer';

/** The recognition constructor of this browser, or null when it has none. */
export function speechRecognition(win: unknown): SpeechRecognitionCtor | null {
  if (!win || typeof win !== 'object') return null;
  const w = win as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
  const C = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  return typeof C === 'function' ? (C as SpeechRecognitionCtor) : null;
}

/** What was heard so far: the final part and the part still being recognised. */
export function transcript(results: SpeechResultList): { final: string; interim: string } {
  let final = '';
  let interim = '';
  for (let i = 0; i < results.length; i++) {
    const r = results[i];
    const text = r?.[0]?.transcript ?? '';
    if (r?.isFinal) final += text;
    else interim += text;
  }
  const tidy = (s: string) => s.replace(/\s+/g, ' ').trim();
  return { final: tidy(final), interim: tidy(interim) };
}

/** A recognition error code as a sentence for the person. */
export function voiceErrorText(code: string): string {
  switch (code) {
    case 'no-speech':
      return 'Didn’t hear anything. Tap to try again.';
    case 'not-allowed':
    case 'service-not-allowed':
      return 'The microphone is blocked for this page. Allow it in the browser settings, or type the goal on the computer.';
    case 'audio-capture':
      return 'No microphone found. Type the goal on the computer.';
    case 'network':
      return 'Voice needs the internet and could not reach it. Try again.';
    case 'aborted':
      return '';
    default:
      return 'Voice stopped. Tap to try again.';
  }
}

/** The language to listen for: the browser's own, or English. */
export function listenLang(nav: { language?: string } | undefined): string {
  const lang = nav?.language?.trim();
  return lang ? lang : 'en-US';
}
