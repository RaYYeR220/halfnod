'use client';

import { useEffect, useRef, useState } from 'react';
import { VOICE_UNAVAILABLE, listenLang, speechRecognition, transcript, voiceErrorText, type SpeechRecognitionLike } from './voice';

type VoiceState =
  | { kind: 'idle' }
  | { kind: 'listening'; heard: string }
  | { kind: 'sent'; text: string }
  | { kind: 'unsent'; text: string }
  | { kind: 'error'; message: string };

function buzz(pattern: number | number[]): void {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    // no vibration here
  }
}

/**
 * The goal by voice, kept apart from the switch: a bar under the big button. One tap starts listening
 * for a short sentence, a second tap stops; what is heard is shown large and goes to the computer as the
 * goal. The big button above stays a pure switch.
 */
export function VoiceBar(props: { send: (text: string) => boolean }) {
  const [supported, setSupported] = useState<boolean | null>(null);
  const [state, setState] = useState<VoiceState>({ kind: 'idle' });
  const rec = useRef<SpeechRecognitionLike | null>(null);
  const sendRef = useRef(props.send);
  sendRef.current = props.send;

  useEffect(() => {
    setSupported(speechRecognition(window) !== null);
    const onHidden = (): void => {
      if (document.visibilityState !== 'visible') rec.current?.abort();
    };
    document.addEventListener('visibilitychange', onHidden);
    return () => {
      document.removeEventListener('visibilitychange', onHidden);
      rec.current?.abort();
      rec.current = null;
    };
  }, []);

  const deliver = (text: string): void => {
    const sent = sendRef.current(text);
    buzz(sent ? 30 : [30, 60, 30]);
    setState(sent ? { kind: 'sent', text } : { kind: 'unsent', text });
  };

  const start = (): void => {
    const Ctor = speechRecognition(window);
    if (!Ctor) {
      setSupported(false);
      return;
    }
    const r = new Ctor();
    r.lang = listenLang(navigator);
    r.continuous = false;
    r.interimResults = true;
    r.maxAlternatives = 1;
    let done = false;
    let heard = '';
    let error = '';
    r.onresult = (e) => {
      if (rec.current !== r || done) return;
      const t = transcript(e.results);
      heard = [t.final, t.interim].filter(Boolean).join(' ');
      if (t.final) {
        done = true;
        deliver(t.final);
        r.stop();
        return;
      }
      setState({ kind: 'listening', heard });
    };
    r.onerror = (e) => {
      error = e.error;
    };
    r.onend = () => {
      if (rec.current !== r) return;
      rec.current = null;
      if (done) return;
      // Stopped before the browser settled on a final text: what was heard so far is the goal.
      if (heard) deliver(heard);
      else if (error && error !== 'aborted') setState({ kind: 'error', message: voiceErrorText(error) });
      else setState({ kind: 'error', message: voiceErrorText('no-speech') });
    };
    rec.current = r;
    setState({ kind: 'listening', heard: '' });
    try {
      r.start();
    } catch {
      rec.current = null;
      setState({ kind: 'error', message: voiceErrorText('') });
    }
  };

  const toggle = (): void => {
    if (rec.current) rec.current.stop();
    else start();
  };

  if (supported === false) {
    return (
      <section className="sw-voice" aria-label="Goal by voice">
        <p className="sw-voice-note">{VOICE_UNAVAILABLE}</p>
      </section>
    );
  }

  const listening = state.kind === 'listening';
  const line =
    state.kind === 'listening'
      ? state.heard || 'Listening…'
      : state.kind === 'sent'
        ? `Sent: ${state.text}`
        : state.kind === 'unsent'
          ? `Not connected, not sent: ${state.text}`
          : state.kind === 'error'
            ? state.message
            : '';

  return (
    <section className="sw-voice" data-state={state.kind} aria-label="Goal by voice">
      {line ? (
        <p className="sw-heard" aria-live={listening ? 'off' : 'polite'}>
          {line}
        </p>
      ) : null}
      <button type="button" className="sw-voice-button" aria-pressed={listening} onClick={toggle} disabled={supported === null}>
        <span className="sw-voice-dot" aria-hidden="true" />
        {listening ? 'Listening… tap to stop' : 'Say what you want'}
      </button>
    </section>
  );
}
