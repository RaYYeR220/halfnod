import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { GOAL_MAX_CHARS, cleanGoalText } from 'web/rtc';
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
  const [goal, setGoal] = useState('');
  const [goalNote, setGoalNote] = useState('');

  useEffect(() => {
    void (async () => {
      setSettings(await loadSettings());
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      if (tab?.id === undefined) {
        setStatus(null);
        return;
      }
      setTabId(tab.id);
      const st = await toTab(tab.id, { type: 'status' });
      setStatus(st);
      setGoal(st?.goal ?? '');
    })();
  }, []);

  /** A helper or caregiver enters the goal for the person; the page ranks with it at once. */
  const applyGoal = async (e: Event) => {
    e.preventDefault();
    const text = cleanGoalText(goal);
    if (tabId === null || text === null) return;
    setBusy(true);
    await toBackground({ type: 'goal', text, src: 'popup', tabId });
    setStatus(await toTab(tabId, { type: 'status' }));
    setGoal(text);
    setGoalNote('Goal set for this tab.');
    setBusy(false);
  };

  const clearGoal = async () => {
    if (tabId === null) return;
    setBusy(true);
    await toBackground({ type: 'goal', text: null, src: 'popup', tabId });
    setStatus(await toTab(tabId, { type: 'status' }));
    setGoal('');
    setGoalNote('Goal cleared.');
    setBusy(false);
  };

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

      <form class="goal-form" onSubmit={applyGoal}>
        <label class="field">
          <span>Goal for this tab</span>
          <input
            type="text"
            value={goal}
            maxLength={GOAL_MAX_CHARS}
            placeholder="reserve a table in Paris for 2"
            disabled={unavailable || status === undefined}
            onInput={(e) => setGoal(e.currentTarget.value)}
          />
        </label>
        <div class="row">
          <button type="submit" class="primary" disabled={unavailable || status === undefined || busy || cleanGoalText(goal) === null}>
            Use
          </button>
          {status?.goal ? (
            <button type="button" onClick={clearGoal} disabled={busy}>
              Clear goal
            </button>
          ) : null}
        </div>
        <p class="muted goal-note" role="status">
          {goalNote || 'For a helper: what the person wants to do here. Only where it came from is logged, never the text.'}
        </p>
      </form>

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
