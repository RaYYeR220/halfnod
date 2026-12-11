import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import '../../src/pages/page.css';
import './popup.css';
import type { ContentStatus } from '../../src/shared/messages';
import { DEFAULT_SETTINGS, type Settings } from '../../src/shared/settings';
import { loadSettings, saveSettings, toBackground, toTab } from '../../src/shared/store';
import { PhonePanel } from '../../src/pages/phone-panel';

function Popup() {
  const [tabId, setTabId] = useState<number | null>(null);
  const [status, setStatus] = useState<ContentStatus | null | undefined>(undefined);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void (async () => {
      setSettings(await loadSettings());
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      if (tab?.id === undefined) {
        setStatus(null);
        return;
      }
      setTabId(tab.id);
      setStatus(await toTab(tab.id, { type: 'status' }));
    })();
  }, []);

  const toggle = async () => {
    if (tabId === null) return;
    setBusy(true);
    await toBackground({ type: 'toggle', tabId });
    setStatus(await toTab(tabId, { type: 'status' }));
    setBusy(false);
  };

  const update = async (patch: Partial<Settings>) => setSettings(await saveSettings(patch));

  const unavailable = status === null;
  return (
    <main class="popup">
      <h1>Halfnod</h1>
      <p class="status" role="status">
        {status === undefined ? 'Checking this tab…' : unavailable ? 'Halfnod cannot run on this page.' : status.active ? 'On in this tab.' : 'Off in this tab.'}
      </p>
      <button class="primary big" type="button" disabled={unavailable || status === undefined || busy} onClick={toggle}>
        {status?.active ? 'Turn off' : 'Turn on'}
      </button>
      <p class="muted">Shortcut: Alt+Shift+H. Press Space to select, hold it to go back.</p>

      <fieldset>
        <legend>Scanning</legend>
        <label class="choice">
          <input type="radio" name="mode" checked={settings.mode === 'halfnod'} onChange={() => update({ mode: 'halfnod' })} />
          Halfnod (predicted)
        </label>
        <label class="choice">
          <input type="radio" name="mode" checked={settings.mode === 'rowcol'} onChange={() => update({ mode: 'rowcol' })} />
          Row-column (standard)
        </label>
      </fieldset>

      <fieldset>
        <legend>Switches</legend>
        <label class="choice">
          <input type="radio" name="switches" checked={settings.switches === 1} onChange={() => update({ switches: 1 })} />
          One switch (auto-scan)
        </label>
        <label class="choice">
          <input type="radio" name="switches" checked={settings.switches === 2} onChange={() => update({ switches: 2 })} />
          Two switches (Tab moves, Space selects)
        </label>
      </fieldset>

      <fieldset>
        <legend>Phone switch</legend>
        <PhonePanel />
      </fieldset>

      <button type="button" onClick={() => browser.runtime.openOptionsPage()}>
        All options
      </button>
    </main>
  );
}

render(<Popup />, document.getElementById('app') as HTMLElement);
