import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import '../../src/pages/page.css';
import './options.css';
import { exportDocument, exportFileName, LOG_KEY } from '../../src/shared/log';
import { DEFAULT_API_BASE, DEFAULT_SETTINGS, INTERVAL_RANGE, normalizeApiBase, type Profile, type Settings } from '../../src/shared/settings';
import { loadSettings, readLog, saveSettings, toBackground } from '../../src/shared/store';
import { CalibrationCheck } from '../../src/pages/calibration-check';
import { PhonePanel } from '../../src/pages/phone-panel';

function codesText(codes: string[]): string {
  return codes.join(', ');
}

function parseCodes(text: string): string[] {
  return text
    .split(/[,\s]+/)
    .map((c) => c.trim())
    .filter(Boolean);
}

function KeyField(props: { label: string; codes: string[]; onChange: (codes: string[]) => void; hint: string }) {
  const [text, setText] = useState(codesText(props.codes));
  const [recording, setRecording] = useState(false);
  useEffect(() => setText(codesText(props.codes)), [props.codes.join(',')]);
  useEffect(() => {
    if (!recording) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setRecording(false);
      if (e.code === 'Escape') return;
      props.onChange([...new Set([...props.codes, e.code])]);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [recording]);
  return (
    <div class="field">
      <label>
        <span>{props.label}</span>
        <input type="text" value={text} onInput={(e) => setText(e.currentTarget.value)} onBlur={() => props.onChange(parseCodes(text))} />
      </label>
      <p class="muted">{props.hint}</p>
      <div class="row">
        <button type="button" onClick={() => setRecording(true)} aria-pressed={recording}>
          {recording ? 'Press the key now (Esc cancels)' : 'Add a key by pressing it'}
        </button>
      </div>
    </div>
  );
}

function Options() {
  const [s, setS] = useState<Settings>(DEFAULT_SETTINGS);
  const [saved, setSaved] = useState('');
  const [api, setApi] = useState(DEFAULT_API_BASE);
  const [exclusions, setExclusions] = useState('');
  const [logCount, setLogCount] = useState(0);
  const [confirmClear, setConfirmClear] = useState(false);

  const refreshLog = async () => setLogCount((await readLog()).length);
  /** The newest events may still sit in the background worker; ask it to write them first. */
  const freshLog = async () => {
    await toBackground({ type: 'log-flush' });
    return readLog();
  };

  useEffect(() => {
    void (async () => {
      const loaded = await loadSettings();
      setS(loaded);
      setApi(loaded.apiBase);
      setExclusions(loaded.exclusions.join('\n'));
      setLogCount((await freshLog()).length);
    })();
    const onChange = (changes: Record<string, unknown>, area: string) => {
      if (area === 'local' && LOG_KEY in changes) void refreshLog();
    };
    browser.storage.onChanged.addListener(onChange);
    return () => browser.storage.onChanged.removeListener(onChange);
  }, []);

  const update = async (patch: Partial<Settings>) => {
    const next = await saveSettings(patch);
    setS(next);
    setSaved('Saved.');
    setTimeout(() => setSaved(''), 2000);
  };

  const saveApi = async () => {
    const base = normalizeApiBase(api);
    setApi(base);
    if (base !== DEFAULT_API_BASE) {
      const origin = `${new URL(base).origin}/*`;
      const granted = await browser.permissions.request({ origins: [origin] }).catch(() => false);
      if (!granted && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(new URL(base).origin)) {
        setSaved('Access to that address was not granted; predictions stay local.');
      }
    }
    await update({ apiBase: base });
  };

  const exportLog = async () => {
    const doc = exportDocument(await freshLog());
    const url = URL.createObjectURL(new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = exportFileName();
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  const clear = async () => {
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    await toBackground({ type: 'log-clear' });
    setConfirmClear(false);
    await refreshLog();
  };

  const profile = (key: keyof Profile, value: string) => update({ profile: { ...s.profile, [key]: value } });

  return (
    <main class="options">
      <h1>Halfnod options</h1>
      <p class="status" role="status" aria-live="polite">
        {saved}
      </p>

      <fieldset>
        <legend>Scanning</legend>
        <label class="field">
          <span>
            Time per item: {(s.intervalMs / 1000).toFixed(2)} s
          </span>
          <input
            type="range"
            min={INTERVAL_RANGE.min}
            max={INTERVAL_RANGE.max}
            step={INTERVAL_RANGE.step}
            value={Math.min(INTERVAL_RANGE.max, Math.max(INTERVAL_RANGE.min, s.intervalMs))}
            onChange={(e) => update({ intervalMs: Number(e.currentTarget.value) })}
          />
        </label>
        <div class="field">
          <span>Mode</span>
          <label class="choice">
            <input type="radio" name="mode" checked={s.mode === 'halfnod'} onChange={() => update({ mode: 'halfnod' })} />
            Halfnod: predicted next steps first, then the page
          </label>
          <label class="choice">
            <input type="radio" name="mode" checked={s.mode === 'rowcol'} onChange={() => update({ mode: 'rowcol' })} />
            Row-column: the standard scan, for comparison
          </label>
        </div>
        <div class="field">
          <span>Halfnod menu</span>
          <label class="choice">
            <input type="radio" name="ui" checked={s.ui === 'tree'} onChange={() => update({ ui: 'tree' })} />
            Page scan, with a value card on top when Halfnod is confident
          </label>
          <label class="choice">
            <input type="radio" name="ui" checked={s.ui === 'deck'} onChange={() => update({ ui: 'deck' })} />
            Three-card deck, then the page (for comparison sessions)
          </label>
        </div>
        <div class="field">
          <span>Switches</span>
          <label class="choice">
            <input type="radio" name="switches" checked={s.switches === 1} onChange={() => update({ switches: 1 })} />
            One switch: the highlight moves by itself
          </label>
          <label class="choice">
            <input type="radio" name="switches" checked={s.switches === 2} onChange={() => update({ switches: 2 })} />
            Two switches: one moves the highlight, one selects
          </label>
        </div>
        <label class="field">
          <span>Hold to go back after (ms)</span>
          <input type="number" min={500} max={5000} step={100} value={s.longPressMs} onChange={(e) => update({ longPressMs: Number(e.currentTarget.value) })} />
        </label>
        <label class="field">
          <span>Pause after this many full rounds without a press (0 = never)</span>
          <input type="number" min={0} max={20} value={s.loopsBeforePause} onChange={(e) => update({ loopsBeforePause: Number(e.currentTarget.value) })} />
        </label>
      </fieldset>

      <fieldset>
        <legend>Timing check</legend>
        <CalibrationCheck settings={s} onSaved={setS} />
      </fieldset>

      <fieldset id="phone">
        <legend>Phone switch</legend>
        <p class="muted">Use your phone as a big wireless switch. Presses count from the moment you tap, so a slow network does not pick the wrong item.</p>
        <PhonePanel />
      </fieldset>

      <fieldset>
        <legend>Keys</legend>
        <KeyField
          label="Select switch"
          hint="Key codes such as Space or Enter. Most switch interfaces send one of these."
          codes={s.pressKeys}
          onChange={(pressKeys) => update({ pressKeys })}
        />
        <KeyField label="Move switch (two-switch mode)" hint="Usually Tab." codes={s.nextKeys} onChange={(nextKeys) => update({ nextKeys })} />
      </fieldset>

      <fieldset>
        <legend>Predictions and privacy</legend>
        <label class="choice">
          <input type="checkbox" checked={s.ai} onChange={(e) => update({ ai: e.currentTarget.checked })} />
          Ask the ranking service to refine predictions
        </label>
        <p class="muted">
          Only short element names, your goal and your previous steps are sent. Pages with a password field and the sites below are
          never sent.
        </p>
        <label class="field">
          <span>Ranking service address</span>
          <input type="url" value={api} onInput={(e) => setApi(e.currentTarget.value)} />
        </label>
        <div class="row field">
          <button type="button" onClick={saveApi}>
            Save address
          </button>
          <button type="button" onClick={() => setApi(DEFAULT_API_BASE)}>
            Use the default
          </button>
        </div>
        <label class="field">
          <span>Never send these sites (one per line)</span>
          <textarea
            value={exclusions}
            onInput={(e) => setExclusions(e.currentTarget.value)}
            onBlur={() => update({ exclusions: exclusions.split(/\n+/) })}
            placeholder="mybank.com"
          />
        </label>
        <label class="choice">
          <input type="checkbox" checked={s.frames} onChange={(e) => update({ frames: e.currentTarget.checked })} />
          Also scan embedded frames from the same site
        </label>
      </fieldset>

      <fieldset>
        <legend>Your details</legend>
        <p class="muted">Offered as one-press choices in matching fields. They stay on this computer.</p>
        <label class="field">
          <span>Name</span>
          <input type="text" autocomplete="name" value={s.profile.name} onChange={(e) => profile('name', e.currentTarget.value)} />
        </label>
        <label class="field">
          <span>Email</span>
          <input type="email" autocomplete="email" value={s.profile.email} onChange={(e) => profile('email', e.currentTarget.value)} />
        </label>
        <label class="field">
          <span>Phone</span>
          <input type="tel" autocomplete="tel" value={s.profile.phone} onChange={(e) => profile('phone', e.currentTarget.value)} />
        </label>
        <label class="field">
          <span>Address</span>
          <input type="text" autocomplete="street-address" value={s.profile.address} onChange={(e) => profile('address', e.currentTarget.value)} />
        </label>
      </fieldset>

      <fieldset>
        <legend>Session log</legend>
        <p>
          {logCount} events recorded. Start and finish a task from the Goal menu to measure it. Text typed into pages and goals are
          never recorded, only where a goal came from.
        </p>
        <div class="row">
          <button type="button" class="primary" onClick={exportLog} disabled={logCount === 0}>
            Export as JSON
          </button>
          <button type="button" onClick={clear} disabled={logCount === 0}>
            {confirmClear ? 'Press again to clear' : 'Clear the log'}
          </button>
        </div>
      </fieldset>
    </main>
  );
}

render(<Options />, document.getElementById('app') as HTMLElement);
