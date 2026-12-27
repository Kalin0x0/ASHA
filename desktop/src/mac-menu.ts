import { Menu, type MenuItemConstructorOptions } from 'electron';
import type { Language, Strings } from './strings';

const en = {
  about: 'About ASHA',
  hide: 'Hide ASHA',
  hideOthers: 'Hide Others',
  showAll: 'Show All',
  edit: 'Edit',
  undo: 'Undo',
  redo: 'Redo',
  cut: 'Cut',
  copy: 'Copy',
  paste: 'Paste',
  selectAll: 'Select All',
  view: 'View',
  back: 'Back',
  reload: 'Reload',
  actualSize: 'Actual Size',
  zoomIn: 'Zoom In',
  zoomOut: 'Zoom Out',
  fullScreen: 'Toggle Full Screen',
  window: 'Window',
  minimize: 'Minimize',
  zoom: 'Zoom',
  front: 'Bring All to Front',
};

const de: typeof en = {
  about: 'Über ASHA',
  hide: 'ASHA ausblenden',
  hideOthers: 'Andere ausblenden',
  showAll: 'Alle einblenden',
  edit: 'Bearbeiten',
  undo: 'Widerrufen',
  redo: 'Wiederholen',
  cut: 'Ausschneiden',
  copy: 'Kopieren',
  paste: 'Einsetzen',
  selectAll: 'Alles auswählen',
  view: 'Darstellung',
  back: 'Zurück',
  reload: 'Neu laden',
  actualSize: 'Originalgröße',
  zoomIn: 'Vergrößern',
  zoomOut: 'Verkleinern',
  fullScreen: 'Vollbild ein/aus',
  window: 'Fenster',
  minimize: 'Im Dock ablegen',
  zoom: 'Zoomen',
  front: 'Alle nach vorne bringen',
};

const fa: typeof en = {
  about: 'دربارهٔ آشا',
  hide: 'پنهان کردن آشا',
  hideOthers: 'پنهان کردن بقیه',
  showAll: 'نمایش همه',
  edit: 'ویرایش',
  undo: 'واگرد',
  redo: 'انجام دوباره',
  cut: 'برش',
  copy: 'کپی',
  paste: 'چسباندن',
  selectAll: 'انتخاب همه',
  view: 'نما',
  back: 'بازگشت',
  reload: 'بارگذاری دوباره',
  actualSize: 'اندازهٔ اصلی',
  zoomIn: 'بزرگ‌نمایی',
  zoomOut: 'کوچک‌نمایی',
  fullScreen: 'تمام‌صفحه',
  window: 'پنجره',
  minimize: 'کوچک کردن پنجره',
  zoom: 'تغییر اندازهٔ پنجره',
  front: 'آوردن همه به جلو',
};

const ALL: Record<Language, typeof en> = { en, de, fa };

/**
 * The bar at the top of the screen. macOS takes copy, paste and the rest from
 * here: without these entries ⌘C and ⌘V would do nothing in any window. A page
 * that handles a shortcut itself, as a desktop does, comes first.
 */
export function macMenu(
  language: Language,
  strings: Strings,
  desktops: MenuItemConstructorOptions[],
  openSettings: () => void,
): Menu {
  const t = ALL[language];
  return Menu.buildFromTemplate([
    {
      label: 'ASHA',
      submenu: [
        { role: 'about', label: t.about },
        { type: 'separator' },
        { label: `${strings.settings}…`, accelerator: 'Cmd+,', click: openSettings },
        { type: 'separator' },
        { role: 'hide', label: t.hide },
        { role: 'hideOthers', label: t.hideOthers },
        { role: 'unhide', label: t.showAll },
        { type: 'separator' },
        { role: 'quit', label: strings.quit },
      ],
    },
    {
      label: t.edit,
      submenu: [
        { role: 'undo', label: t.undo },
        { role: 'redo', label: t.redo },
        { type: 'separator' },
        { role: 'cut', label: t.cut },
        { role: 'copy', label: t.copy },
        { role: 'paste', label: t.paste },
        { role: 'selectAll', label: t.selectAll },
      ],
    },
    {
      label: t.view,
      submenu: [
        {
          label: t.back,
          accelerator: 'Cmd+[',
          click: (_item, win) => {
            if (win && 'webContents' in win) (win as Electron.BrowserWindow).webContents.navigationHistory.goBack();
          },
        },
        { role: 'reload', label: t.reload },
        { type: 'separator' },
        { role: 'resetZoom', label: t.actualSize },
        { role: 'zoomIn', label: t.zoomIn },
        { role: 'zoomOut', label: t.zoomOut },
        { type: 'separator' },
        { role: 'togglefullscreen', label: t.fullScreen },
      ],
    },
    { label: strings.desktops, submenu: desktops },
    {
      role: 'windowMenu',
      label: t.window,
      submenu: [
        { role: 'minimize', label: t.minimize },
        { role: 'zoom', label: t.zoom },
        { role: 'close', label: strings.close },
        { type: 'separator' },
        { role: 'front', label: t.front },
      ],
    },
  ]);
}
