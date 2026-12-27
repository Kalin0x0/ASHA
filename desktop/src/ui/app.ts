import type { LocalBridge, LocalSetting } from '../local';
import type { Strings } from '../strings';

declare global {
  interface Window {
    ashaLocal: LocalBridge;
  }
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const app = window.ashaLocal;

void (async () => {
  const state = await app.state();
  const { strings } = state;
  const view = window.location.hash.slice(1) || 'setup';

  document.documentElement.lang = state.language;
  document.documentElement.dir = state.language === 'fa' ? 'rtl' : 'ltr';
  document.body.dataset.view = view;
  for (const el of document.querySelectorAll<HTMLElement>('[data-text]')) {
    el.textContent = strings[el.dataset.text as keyof Strings];
  }
  document.title = view === 'settings' ? strings.settings : 'ASHA';

  const address = $<HTMLInputElement>('address');
  const connect = $<HTMLButtonElement>('connect');
  const note = $('note');

  $('setup').hidden = view !== 'setup';
  $('offline').hidden = view !== 'offline';
  $('settings').hidden = view !== 'settings';
  $('server').hidden = view === 'offline';

  // The scheme is a detail nobody types.
  address.value = state.server?.replace(/^https:\/\//, '') ?? '';
  if (state.managed) {
    address.readOnly = true;
    connect.hidden = true;
    note.textContent = strings.addressManaged;
  }

  $('server').addEventListener('submit', (e) => {
    e.preventDefault();
    if (state.managed) return;
    void (async () => {
      connect.disabled = true;
      note.className = '';
      address.removeAttribute('aria-invalid');
      note.textContent = strings.connecting;
      const problem = await app.connect(address.value).catch(() => 'unreachable' as const);
      connect.disabled = false;
      note.textContent = problem ? strings[problem] : '';
      if (problem) {
        note.className = 'error';
        address.setAttribute('aria-invalid', 'true');
        address.focus();
      }
    })();
  });

  $('retry').addEventListener('click', () => app.retry());
  $('change').addEventListener('click', () => app.openSettings());
  $('change').hidden = state.managed;

  for (const box of document.querySelectorAll<HTMLInputElement>('[data-setting]')) {
    const key = box.dataset.setting as LocalSetting;
    box.checked = state.settings[key];
    box.addEventListener('change', () => void app.set(key, box.checked));
  }

  const check = $<HTMLButtonElement>('check');
  const update = $('update');
  let ready = false;
  const showReady = () => {
    ready = true;
    update.textContent = strings.updateReady;
    check.textContent = strings.restartNow;
  };
  $('version').textContent = state.version;
  if (state.updateReady) showReady();
  check.addEventListener('click', () => {
    if (ready) return app.restart();
    void (async () => {
      check.disabled = true;
      update.textContent = strings.checking;
      const result = await app.checkForUpdates().catch(() => 'updateFailed' as const);
      check.disabled = false;
      if (result === 'updateReady') showReady();
      else update.textContent = strings[result];
    })();
  });

  document.querySelector('main')!.hidden = false;
  if (view === 'setup') address.focus();
  // The way back is usually there again before anybody presses the button.
  if (view === 'offline') setTimeout(() => app.retry(), 10_000);
  window.addEventListener('online', () => {
    if (view === 'offline') app.retry();
  });
})();
