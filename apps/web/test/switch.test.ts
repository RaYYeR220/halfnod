import { describe, expect, it } from 'vitest';
import { exportDocument, quantile, sampleOf, summarize } from '../src/app/switch/latency/samples';
import { NO_PAIRING, switchStatus } from '../src/app/switch/status';
import { VOICE_UNAVAILABLE, listenLang, speechRecognition, transcript, voiceErrorText, type SpeechResultList } from '../src/app/switch/voice';
import type { HostPress } from '../src/lib/rtc';

describe('phone status line', () => {
  it('says what to do without a pairing, and when the pairing ended', () => {
    expect(switchStatus(null).text).toBe(NO_PAIRING);
    expect(switchStatus({ state: 'ended', oneWayMs: null, error: null }).text).toBe(NO_PAIRING);
  });

  it('shows the delay next to Connected without announcing it', () => {
    expect(switchStatus({ state: 'connected', oneWayMs: 18, error: null })).toEqual({ text: 'Connected', detail: '18 ms', live: true });
    expect(switchStatus({ state: 'connected', oneWayMs: null, error: null }).detail).toBeNull();
  });

  it('reconnects quietly, noting why when it can', () => {
    expect(switchStatus({ state: 'reconnecting', oneWayMs: null, error: null }).text).toBe('Reconnecting…');
    expect(switchStatus({ state: 'paused', oneWayMs: null, error: null }).text).toBe('Reconnecting…');
    expect(switchStatus({ state: 'connecting', oneWayMs: null, error: 'full' }).detail).toBe('pairing service busy, retrying');
    expect(switchStatus({ state: 'connecting', oneWayMs: null, error: 'unsupported' }).text).toMatch(/cannot connect/);
  });
});

describe('latency samples', () => {
  const press = (lagMs: number, rttMs: number | null): HostPress => ({
    tPress: 10_000,
    tPhone: 14_000,
    arrival: 10_000 + lagMs,
    lagMs,
    seq: 1,
    synced: rttMs !== null,
    clamped: false,
    offsetMs: rttMs === null ? null : 4000,
    rttMs,
  });

  it('uses nearest-rank quantiles', () => {
    expect(quantile([], 0.5)).toBeNull();
    expect(quantile([5], 0.9)).toBe(5);
    expect(quantile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.9)).toBe(9);
    expect(quantile([10, 1, 9, 2, 8, 3, 7, 4, 6, 5], 0.5)).toBe(5);
  });

  it('summarizes lag, round trip and reaction', () => {
    const samples = Array.from({ length: 10 }, (_, i) => sampleOf(press(10 + i, 20 + i), i + 1, i < 9 ? 9_700 : null));
    samples.push(sampleOf(press(400, null), 11, 10_100));
    samples.push(sampleOf(press(12, 22), 12, 5_000));
    expect(samples[10].reactionMs).toBeNull();
    expect(samples[11].reactionMs).toBeNull();
    const s = summarize(samples.slice(0, 11));
    expect(s.n).toBe(11);
    expect(s.lagMs).toEqual({ median: 15, p90: 19 });
    expect(s.rttMs).toEqual({ median: 24, p90: 28 });
    expect(s.reactionMs).toEqual({ median: 300, p90: 300 });
    expect(s.unsynced).toBe(1);
    const doc = exportDocument(samples, new Date('2026-12-11T12:00:00Z'), 'test');
    expect(doc).toMatchObject({ kind: 'halfnod-phone-latency', version: 1, recordedAt: '2026-12-11T12:00:00.000Z' });
    expect(JSON.stringify(doc)).not.toMatch(/room/);
  });
});

describe('goal by voice', () => {
  it('finds the recognition constructor under either name, or says voice is unavailable', () => {
    class Rec {}
    expect(speechRecognition({ SpeechRecognition: Rec })).toBe(Rec);
    expect(speechRecognition({ webkitSpeechRecognition: Rec })).toBe(Rec);
    expect(speechRecognition({})).toBeNull();
    expect(speechRecognition(undefined)).toBeNull();
    expect(VOICE_UNAVAILABLE).toMatch(/type the goal on the computer/);
  });

  it('joins final and interim parts of what was heard', () => {
    const list = (...rs: [string, boolean][]): SpeechResultList => {
      const out = rs.map(([t, isFinal]) => Object.assign([{ transcript: t }], { isFinal }));
      return Object.assign(out, { length: out.length }) as unknown as SpeechResultList;
    };
    expect(transcript(list(['reserve a table', true], [' in Paris', false]))).toEqual({ final: 'reserve a table', interim: 'in Paris' });
    expect(transcript(list())).toEqual({ final: '', interim: '' });
  });

  it('listens in the browser language and explains errors plainly', () => {
    expect(listenLang({ language: 'de-CH' })).toBe('de-CH');
    expect(listenLang({ language: '' })).toBe('en-US');
    expect(listenLang(undefined)).toBe('en-US');
    expect(voiceErrorText('not-allowed')).toMatch(/microphone is blocked/);
    expect(voiceErrorText('no-speech')).toMatch(/try again/);
    expect(voiceErrorText('aborted')).toBe('');
  });
});
