import type { Locale } from '@/i18n/locales';

export type ChangeType = 'added' | 'fixed' | 'changed';

/** A user-visible note: a plain string (English) or per-locale variants. */
export type LocalizedText = string | Partial<Record<Locale, string>>;

export interface ChangeItem {
  type: ChangeType;
  text: LocalizedText;
}

export interface Release {
  /** Semantic-ish product version, e.g. "1.0.9". */
  version: string;
  /** Release date, ISO `YYYY-MM-DD`. */
  date: string;
  /** Optional short headline for the release. */
  title?: LocalizedText;
  /** Change notes, in display order. */
  changes: ChangeItem[];
}

/** Resolve a {@link LocalizedText} for a locale, falling back to English. */
export function localize(text: LocalizedText, locale: string): string {
  if (typeof text === 'string') return text;
  return text[locale as Locale] ?? text.en ?? Object.values(text)[0] ?? '';
}

/**
 * Release history — NEWEST FIRST.
 *
 * Versioning convention (do not break): the product version starts at 1.0.9 and
 * is bumped with **every merged update** — 1.0.9 → 1.1.0 → 1.1.1 → 1.1.2 → …
 * For each merge, add a new entry at the TOP of this array with the next version
 * and its added / fixed / changed notes. `CURRENT_VERSION` is derived from the
 * head, so the whole UI (sidebar badge, Updates page) tracks it automatically.
 */
export const CHANGELOG: Release[] = [
  {
    version: '1.9.2',
    date: '2027-01-01',
    title: {
      en: 'The Mac app opens right away',
      de: 'Die Mac-App öffnet sich sofort',
      fa: 'برنامهٔ مک بی‌دردسر باز می‌شود',
    },
    changes: [
      {
        type: 'changed',
        text: {
          en: 'ASHA for macOS is now signed and checked by Apple. It opens like any other app, without the detour through Privacy & Security.',
          de: 'ASHA für macOS ist jetzt signiert und von Apple geprüft. Die App öffnet sich wie jede andere, ohne den Umweg über „Datenschutz & Sicherheit“.',
          fa: 'برنامهٔ آشا برای مک حالا امضا دارد و اپل آن را بررسی کرده است. مثل هر برنامهٔ دیگری باز می‌شود و دیگر لازم نیست در تنظیمات مک اجازه بدهید.',
        },
      },
      {
        type: 'added',
        text: {
          en: 'The Mac app updates itself from now on, when it is in the Applications folder. Download this version once more by hand.',
          de: 'Die Mac-App aktualisiert sich ab jetzt selbst, wenn sie im Ordner „Programme“ liegt. Diese Version lädst du noch einmal von Hand.',
          fa: 'از این پس اگر برنامهٔ مک در پوشهٔ Applications باشد، خودش به‌روز می‌شود. همین نسخه را یک بار دیگر دستی دانلود کنید.',
        },
      },
    ],
  },
  {
    version: '1.9.1',
    date: '2026-12-31',
    title: {
      en: 'Resume works for servers',
      de: '„Fortsetzen“ klappt auch bei Servern',
      fa: 'ازسرگیری برای سرورها درست شد',
    },
    changes: [
      {
        type: 'fixed',
        text: {
          en: 'Resume still opened a desktop on a server in the ASHA window when its name in the portal differs from the name of the host. It now goes back to Windows Remote Desktop. The dock and the taskbar show such a desktop as running, and a click there resumes it.',
          de: '„Fortsetzen“ öffnete einen Desktop auf einem Server weiterhin im ASHA-Fenster, wenn er im Portal anders heißt als der Rechner. Jetzt kommt er wieder in Windows-Remotedesktop. Dock und Taskleiste zeigen einen solchen Desktop als laufend an, und ein Klick dort setzt ihn fort.',
          fa: 'اگر نام دسکتاپ در پورتال با نام خود سرور فرق داشت، «ازسرگیری» همچنان آن را در پنجرهٔ آشا باز می‌کرد. حالا دوباره در ریموت دسکتاپ ویندوز باز می‌شود. داک و نوار وظیفه هم چنین دسکتاپی را در حال اجرا نشان می‌دهند و با یک کلیک ادامه پیدا می‌کند.',
        },
      },
    ],
  },
  {
    version: '1.9.0',
    date: '2026-12-31',
    title: {
      en: 'Change monitors while you work',
      de: 'Monitore während der Arbeit wechseln',
      fa: 'تغییر نمایشگرها هنگام کار',
    },
    changes: [
      {
        type: 'fixed',
        text: {
          en: 'Resume brings a desktop back the way you opened it. If it ran in Windows Remote Desktop, it opens there again on the same monitors. If it ran in the ASHA window, it stays there.',
          de: '„Fortsetzen“ öffnet einen Desktop wieder so, wie du ihn gestartet hast. Lief er in Windows-Remotedesktop, kommt er dort auf denselben Monitoren zurück. Lief er im ASHA-Fenster, bleibt er dort.',
          fa: 'دکمهٔ «ازسرگیری» دسکتاپ را همان‌طور که بازش کرده بودید برمی‌گرداند. اگر در ریموت دسکتاپ ویندوز باز بود، دوباره همان‌جا و روی همان نمایشگرها باز می‌شود. اگر در پنجرهٔ آشا بود، همان‌جا می‌ماند.',
        },
      },
      {
        type: 'added',
        text: {
          en: 'Add or free a monitor while a desktop is running. The Monitors button next to the bar at the top of the screen opens a map of your monitors, and the desktop follows without signing in again. This needs version 1.9.0 of the app for Windows.',
          de: 'Du kannst Monitore dazunehmen oder frei machen, während ein Desktop läuft. Der Knopf „Monitore“ neben der Leiste am oberen Bildschirmrand zeigt eine Karte deiner Monitore, und der Desktop passt sich ohne neue Anmeldung an. Dafür brauchst du Version 1.9.0 der Windows-App.',
          fa: 'می‌توانید وقتی دسکتاپ باز است، نمایشگری را اضافه یا آزاد کنید. دکمهٔ «نمایشگرها» کنار نوار بالای صفحه نقشهٔ نمایشگرهای شما را باز می‌کند و دسکتاپ بدون ورود دوباره با انتخاب شما هماهنگ می‌شود. برای این کار نسخهٔ ۱٫۹٫۰ برنامهٔ ویندوز لازم است.',
        },
      },
    ],
  },
  {
    version: '1.8.0',
    date: '2026-12-31',
    title: {
      en: 'Pick the monitors a desktop fills',
      de: 'Monitore für den Desktop auswählen',
      fa: 'انتخاب نمایشگر برای دسکتاپ',
    },
    changes: [
      {
        type: 'fixed',
        text: {
          en: 'With several monitors, Windows Remote Desktop in the ASHA app showed a shifted part of the desktop on the main monitor only. It fills every monitor now.',
          de: 'Mit mehreren Monitoren zeigte Windows-Remotedesktop in der ASHA-App nur einen verschobenen Ausschnitt auf dem Hauptmonitor. Jetzt füllt der Desktop alle Monitore.',
          fa: 'با چند نمایشگر، ریموت دسکتاپ ویندوز در برنامهٔ آشا فقط بخشی جابه‌جاشده از دسکتاپ را روی نمایشگر اصلی نشان می‌داد. حالا دسکتاپ همهٔ نمایشگرها را پر می‌کند.',
        },
      },
      {
        type: 'added',
        text: {
          en: 'The launch dialog shows your monitors as they stand on your desk. Click one to keep it free, for example to use two of three. ASHA remembers the choice for each desktop. This needs version 1.8.0 of the app for Windows.',
          de: 'Der Startdialog zeigt deine Monitore so, wie sie auf dem Tisch stehen. Klicke einen an, um ihn frei zu lassen, zum Beispiel um zwei von drei zu nutzen. ASHA merkt sich die Auswahl für jeden Desktop. Dafür brauchst du Version 1.8.0 der Windows-App.',
          fa: 'پنجرهٔ اجرا نمایشگرهای شما را همان‌طور که روی میز چیده شده‌اند نشان می‌دهد. روی هر کدام کلیک کنید آزاد می‌ماند؛ مثلاً می‌توانید از سه نمایشگر فقط دو تا را به کار ببرید. آشا این انتخاب را برای هر دسکتاپ به خاطر می‌سپارد. برای این کار نسخهٔ ۱٫۸٫۰ برنامهٔ ویندوز لازم است.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'A desktop over several monitors comes back to the same monitors after a dropped connection. When one of them is unplugged, it moves into a window.',
          de: 'Nach einem Verbindungsabbruch kommt ein Desktop über mehrere Monitore auf dieselben Monitore zurück. Wird einer davon abgesteckt, wechselt er in ein Fenster.',
          fa: 'دسکتاپی که روی چند نمایشگر باز است، بعد از قطع اتصال دوباره روی همان نمایشگرها برمی‌گردد. اگر یکی از آن‌ها جدا شود، دسکتاپ به یک پنجره می‌رود.',
        },
      },
    ],
  },
  {
    version: '1.7.1',
    date: '2026-12-31',
    title: {
      en: 'Profile photos can be uploaded',
      de: 'Profilbild lässt sich hochladen',
      fa: 'عکس نمایه بارگذاری می‌شود',
    },
    changes: [
      {
        type: 'fixed',
        text: {
          en: 'Choosing a profile photo ended with “Could not read that image”, whichever photo you picked. It is read, cropped to a square and saved now.',
          de: 'Beim Profilbild kam bei jedem Foto „Bild konnte nicht gelesen werden“. Jetzt wird es eingelesen, quadratisch zugeschnitten und gespeichert.',
          fa: 'هنگام انتخاب عکس نمایه، هر عکسی که انتخاب می‌کردید خوانده نمی‌شد. حالا عکس خوانده می‌شود، به شکل مربع برش می‌خورد و ذخیره می‌شود.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'The header of the admin pages shows your photo as well. It only ever showed your initials.',
          de: 'Auch die Kopfzeile im Adminbereich zeigt dein Bild. Bisher standen dort immer nur die Initialen.',
          fa: 'نوار بالای صفحه‌های مدیریت هم عکس شما را نشان می‌دهد. قبلاً آنجا فقط حروف اول نام دیده می‌شد.',
        },
      },
    ],
  },
  {
    version: '1.7.0',
    date: '2026-12-28',
    title: {
      en: 'Accounts from Active Directory',
      de: 'Konten aus Active Directory',
      fa: 'حساب از روی اکتیو دایرکتوری',
    },
    changes: [
      {
        type: 'added',
        text: {
          en: 'For administrators: name an access group in the directory under Access › Authentication. Whoever joins that group gets an ASHA account within a minute, and only its members can sign in through the directory.',
          de: 'Für Administratoren: Trag unter Zugriff › Authentifizierung eine Zugangsgruppe aus dem Verzeichnis ein. Wer in diese Gruppe kommt, hat innerhalb einer Minute ein ASHA-Konto, und nur ihre Mitglieder können sich über das Verzeichnis anmelden.',
          fa: 'برای مدیران: در بخش دسترسی › احراز هویت یک گروه دسترسی از دایرکتوری وارد کنید. هر کس عضو آن گروه شود ظرف یک دقیقه حساب آشا می‌گیرد و فقط اعضای آن می‌توانند از طریق دایرکتوری وارد شوند.',
        },
      },
      {
        type: 'added',
        text: {
          en: 'Accounts that already exist can be linked to their person in the directory. They keep their password, groups and desktops, and open with the Windows password as well.',
          de: 'Konten, die es schon gibt, lassen sich mit ihrer Person im Verzeichnis verknüpfen. Passwort, Gruppen und Desktops bleiben, und das Windows-Passwort funktioniert zusätzlich.',
          fa: 'حساب‌های موجود را می‌توانید به شخص خودشان در دایرکتوری پیوند دهید. رمز، گروه‌ها و دسکتاپ‌ها می‌مانند و رمز ویندوز هم کار می‌کند.',
        },
      },
      {
        type: 'added',
        text: {
          en: 'The settings of an identity provider can be edited. Until now it had to be deleted and added again.',
          de: 'Die Einstellungen eines Identitätsproviders lassen sich bearbeiten. Bisher musste man ihn löschen und neu anlegen.',
          fa: 'تنظیمات ارائه‌دهندهٔ هویت را می‌توانید ویرایش کنید. تا حالا باید آن را حذف و دوباره اضافه می‌کردید.',
        },
      },
    ],
  },
  {
    version: '1.6.1',
    date: '2026-12-28',
    title: {
      en: 'Signing in with Remote Desktop',
      de: 'Anmelden mit Remotedesktop',
      fa: 'ورود با ریموت دسکتاپ',
    },
    changes: [
      {
        type: 'fixed',
        text: {
          en: 'In the Windows app, some desktops refused the direct Remote Desktop connection with “authentication is not enabled”. They open now: Windows asks for your user name and password first.',
          de: 'In der Windows-App lehnten manche Desktops die direkte Remotedesktop-Verbindung ab, mit der Meldung „Authentifizierung nicht aktiviert“. Sie öffnen sich jetzt: Windows fragt vorher nach Benutzername und Passwort.',
          fa: 'در برنامهٔ ویندوز، بعضی دسکتاپ‌ها اتصال مستقیم ریموت دسکتاپ را با پیام «احراز هویت فعال نیست» رد می‌کردند. حالا باز می‌شوند: ویندوز اول نام کاربری و رمز عبور شما را می‌پرسد.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'Remote Desktop clients turned down the right password because ASHA filled in the user name without its domain. ASHA now fills it in only together with the domain. Otherwise enter it as DOMAIN\\name.',
          de: 'Remotedesktop-Clients wiesen das richtige Passwort ab, weil ASHA den Benutzernamen ohne Domäne eingetragen hat. ASHA trägt ihn jetzt nur noch mit Domäne ein. Fehlt er, gib ihn als DOMÄNE\\Name ein.',
          fa: 'کلاینت‌های ریموت دسکتاپ رمز درست را هم رد می‌کردند، چون آشا نام کاربری را بدون دامنه پر می‌کرد. حالا آشا نام را فقط همراه دامنه پر می‌کند. اگر خالی بود، آن را به شکل ⁦DOMAIN\\name⁩ وارد کنید.',
        },
      },
      {
        type: 'changed',
        text: {
          en: 'For administrators: the user name of a server can be stored as DOMAIN\\name. The viewer and Remote Desktop clients both sign in with it.',
          de: 'Für Administratoren: Der Benutzername eines Servers kann als DOMÄNE\\Name hinterlegt werden. Viewer und Remotedesktop-Clients melden sich beide damit an.',
          fa: 'برای مدیران: نام کاربری سرور را می‌توانید به شکل ⁦DOMAIN\\name⁩ ذخیره کنید. هم نمایشگر و هم کلاینت‌های ریموت دسکتاپ با آن وارد می‌شوند.',
        },
      },
    ],
  },
  {
    version: '1.6.0',
    date: '2026-12-28',
    title: {
      en: 'Remote Desktop from anywhere',
      de: 'Remotedesktop von überall',
      fa: 'ریموت دسکتاپ از هر جا',
    },
    changes: [
      {
        type: 'fixed',
        text: {
          en: 'A file downloaded with “RDP Client” now also works outside the network of the desktop. Your Remote Desktop client connects through ASHA instead of dialling a local address, without a VPN. Your administrator has to allow it once.',
          de: 'Eine über „RDP-Client“ heruntergeladene Datei funktioniert jetzt auch außerhalb des Netzwerks, in dem der Desktop steht. Dein Remotedesktop-Client verbindet sich über ASHA statt mit einer lokalen Adresse, ganz ohne VPN. Dein Administrator muss das einmal erlauben.',
          fa: 'فایلی که با «کلاینت RDP» دانلود می‌کنید، حالا بیرون از شبکهٔ دسکتاپ هم کار می‌کند. کلاینت ریموت دسکتاپ شما به‌جای نشانی محلی، از مسیر آشا و بدون VPN متصل می‌شود. مدیر شما باید یک بار آن را مجاز کند.',
        },
      },
      {
        type: 'changed',
        text: {
          en: 'The file belongs to the session it was downloaded for. Once that session has ended or you have signed out, download a new one.',
          de: 'Die Datei gehört zu der Sitzung, für die du sie heruntergeladen hast. Ist die Sitzung beendet oder hast du dich abgemeldet, lade eine neue herunter.',
          fa: 'هر فایل مال همان نشستی است که برایش دانلود شده. وقتی نشست تمام شد یا از حساب خود خارج شدید، فایل تازه‌ای دانلود کنید.',
        },
      },
      {
        type: 'changed',
        text: {
          en: 'For administrators: the setting “Windows app: direct Remote Desktop” is now called “Remote Desktop through ASHA” and covers downloaded files too. ASHA cannot observe, record or restrict these connections.',
          de: 'Für Administratoren: Die Einstellung „Windows-App: direkter Remotedesktop“ heißt jetzt „Remotedesktop über ASHA“ und gilt auch für heruntergeladene Dateien. Solche Verbindungen kann ASHA nicht beobachten, aufzeichnen oder einschränken.',
          fa: 'برای مدیران: تنظیم «برنامهٔ ویندوز: ریموت دسکتاپ مستقیم» حالا «ریموت دسکتاپ از مسیر آشا» نام دارد و فایل‌های دانلودشده را هم در بر می‌گیرد. آشا نمی‌تواند این اتصال‌ها را مشاهده، ضبط یا محدود کند.',
        },
      },
    ],
  },
  {
    version: '1.5.1',
    date: '2026-12-28',
    title: {
      en: 'Both apps on every device',
      de: 'Beide Apps auf jedem Gerät',
      fa: 'هر دو برنامه روی همهٔ دستگاه‌ها',
    },
    changes: [
      {
        type: 'added',
        text: {
          en: 'The new entry “Download apps” offers the Windows app and the Mac app side by side, whatever device you are on. You can also copy the link and open it on the other computer. You find it in the Start menu, in the ASHA menu, and in the account menu of the administration.',
          de: 'Der neue Punkt „Apps herunterladen“ bietet die Windows-App und die Mac-App nebeneinander an, egal an welchem Gerät du sitzt. Du kannst auch den Link kopieren und am anderen Computer öffnen. Du findest ihn im Startmenü, im ASHA-Menü und im Kontomenü der Verwaltung.',
          fa: 'گزینهٔ تازهٔ «دانلود برنامه‌ها» برنامهٔ ویندوز و برنامهٔ مک را کنار هم نشان می‌دهد، با هر دستگاهی که وارد شده باشید. می‌توانید لینک را کپی کنید و روی رایانهٔ دیگر باز کنید. این گزینه در منوی شروع، منوی آشا و منوی حساب در بخش مدیریت است.',
        },
      },
      {
        type: 'added',
        text: {
          en: 'Next to each download stands what the app needs and what to choose when Windows or macOS warns on the first start.',
          de: 'Neben jedem Download steht, was die App braucht und was du wählst, wenn Windows oder macOS beim ersten Start warnt.',
          fa: 'کنار هر دانلود نوشته شده که برنامه به چه چیزی نیاز دارد و اگر ویندوز یا مک در اولین اجرا هشدار داد، کدام گزینه را انتخاب کنید.',
        },
      },
    ],
  },
  {
    version: '1.5.0',
    date: '2026-12-28',
    title: {
      en: 'ASHA for the Mac',
      de: 'ASHA als Mac-App',
      fa: 'آشا برای مک',
    },
    changes: [
      {
        type: 'added',
        text: {
          en: 'ASHA is now also an app for the Mac, with Apple silicon or Intel. Every desktop opens in a window of its own, and you start your desktops from the Dock or the menu bar. The install button in the portal has the download.',
          de: 'ASHA gibt es jetzt auch als App für den Mac, mit Apple-Chip oder Intel. Jeder Desktop öffnet sich in einem eigenen Fenster, und du startest deine Desktops aus dem Dock oder der Menüleiste. Den Download findest du im Portal über den Installieren-Knopf.',
          fa: 'آشا حالا برنامهٔ مک هم دارد، هم برای تراشه‌های اپل و هم برای اینتل. هر دسکتاپ در پنجرهٔ جداگانهٔ خود باز می‌شود و می‌توانید دسکتاپ‌ها را از داک یا نوار منو اجرا کنید. دکمهٔ نصب در پورتال، لینک دانلود را دارد.',
        },
      },
      {
        type: 'added',
        text: {
          en: 'In the Mac app ⌘ works as Ctrl on your desktop, also for shortcuts a browser keeps for itself, such as ⌘W and ⌘T.',
          de: 'In der Mac-App wirkt ⌘ auf deinem Desktop als Strg, auch bei Kurzbefehlen, die ein Browser für sich behält, zum Beispiel ⌘W und ⌘T.',
          fa: 'در برنامهٔ مک، کلید ⌘ روی دسکتاپ شما کار Ctrl را انجام می‌دهد؛ حتی در میان‌برهایی مثل ⌘W و ⌘T که مرورگر برای خودش نگه می‌دارد.',
        },
      },
    ],
  },
  {
    version: '1.4.1',
    date: '2026-12-27',
    title: {
      en: 'Back at your desktop sooner',
      de: 'Schneller zurück am Desktop',
      fa: 'بازگشت سریع‌تر به دسکتاپ',
    },
    changes: [
      {
        type: 'fixed',
        text: {
          en: 'After a break your desktop appears on the first attempt again. ASHA now renews an expired sign-in before it connects.',
          de: 'Nach einer Pause erscheint dein Desktop wieder beim ersten Versuch. ASHA erneuert eine abgelaufene Anmeldung jetzt schon vor dem Verbinden.',
          fa: 'پس از وقفه، دسکتاپ شما دوباره با همان تلاش اول باز می‌شود. آشا حالا ورودِ منقضی‌شده را پیش از اتصال تمدید می‌کند.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'An open desktop no longer keeps asking for administration lists your account may not see. That leaves more room on slow connections.',
          de: 'Ein geöffneter Desktop fragt nicht mehr ständig Verwaltungslisten ab, die dein Konto nicht sehen darf. Das entlastet langsame Leitungen.',
          fa: 'دسکتاپِ باز دیگر پیوسته فهرست‌های مدیریتی را که حساب شما به آن‌ها دسترسی ندارد درخواست نمی‌کند. این کار بار اینترنت‌های کند را کم می‌کند.',
        },
      },
    ],
  },
  {
    version: '1.4.0',
    date: '2026-12-27',
    title: {
      en: 'ASHA for Windows',
      de: 'ASHA als Windows-App',
      fa: 'آشا برای ویندوز',
    },
    changes: [
      {
        type: 'added',
        text: {
          en: 'ASHA is now also an app for Windows. Every desktop opens in a window of its own, and you start your desktops from the taskbar or the notification area. The install button in the portal has the download.',
          de: 'ASHA gibt es jetzt auch als App für Windows. Jeder Desktop öffnet sich in einem eigenen Fenster, und du startest deine Desktops aus der Taskleiste oder dem Infobereich. Den Download findest du im Portal über den Installieren-Knopf.',
          fa: 'آشا حالا برنامهٔ ویندوز هم دارد. هر دسکتاپ در پنجرهٔ جداگانهٔ خود باز می‌شود و می‌توانید دسکتاپ‌ها را از نوار وظیفه یا ناحیهٔ اعلان اجرا کنید. دکمهٔ نصب در پورتال، لینک دانلود را دارد.',
        },
      },
      {
        type: 'added',
        text: {
          en: "In the app, Windows desktops can also open in Windows' own Remote Desktop client, with your drives, printers, smart cards and all monitors. An admin has to allow it first under Settings → General.",
          de: 'In der App lassen sich Windows-Desktops auch mit der Remotedesktopverbindung von Windows öffnen: mit deinen Laufwerken, Druckern, Smartcards und allen Bildschirmen. Vorher muss die Administration das unter Einstellungen → Allgemein erlauben.',
          fa: 'در این برنامه، دسکتاپ‌های ویندوز با ریموت دسکتاپ خود ویندوز هم باز می‌شوند: همراه با درایوها، چاپگرها، کارت‌های هوشمند و همهٔ نمایشگرهای شما. مدیر سیستم باید پیش از آن، این امکان را در تنظیمات ← عمومی فعال کند.',
        },
      },
    ],
  },
  {
    version: '1.3.36',
    date: '2026-12-25',
    title: {de:'Sitzungen, Navigation und mobile Verwaltung',en:'Sessions, navigation and mobile administration',fa:'نشست‌ها، ناوبری و مدیریت در موبایل'},
    changes: [
      {type:'fixed',text:{de:'Anmeldung und Zurück-Navigation berücksichtigen deine Rechte und Filter. Sitzungen lassen sich über die API pausieren und fortsetzen.',en:'Sign-in and back navigation respect your access and filters. Session controls now pause and resume through the API.',fa:'ورود و بازگشت بر اساس مجوز و فیلترهای شما عمل می‌کنند. توقف و ادامه نشست به سرویس متصل شد.'}},
      {type:'added',text:{de:'Verlauf, aktive Freigaben, Gast-Chat und Casting haben eigene Einstiege. Berichte lassen sich einzeln aktualisieren.',en:'History, active shares, guest chat and casting have dedicated views. Refresh reports individually.',fa:'تاریخچه، اشتراک‌های فعال، گفتگوی مهمان و پخش نماهای جداگانه دارند. گزارش‌ها را جداگانه تازه کنید.'}},
      {type:'changed',text:{de:'Mobile Tabellen, verständliche Fehler und Vorschauen vor Änderungen erleichtern die Verwaltung. Updates zeigen den bestätigten Stand.',en:'Mobile tables, error messages and previews help you review changes. Updates show the confirmed status.',fa:'جدول‌های موبایل، پیام خطا و پیش‌نمایش، مدیریت را آسان‌تر می‌کنند. وضعیت تأییدشده به‌روزرسانی نمایش داده می‌شود.'}},
    ],
  },
  {
    version: '1.3.35',
    date: '2026-12-25',
    title: {
      en: 'The dock keeps to your favorites',
      de: 'Das Dock hält sich an deine Favoriten',
      fa: 'داک فقط موارد دلخواه و دسکتاپ‌های در حال اجرا را نشان می‌دهد',
    },
    changes: [
      {
        type: 'fixed',
        text: {
          en: 'A favorite you remove now leaves the dock. Before, it only moved further back, because the dock filled up with every other workspace.',
          de: 'Ein Favorit, den du entfernst, verschwindet jetzt aus dem Dock. Vorher rutschte er nur nach hinten, weil das Dock mit allen anderen Workspaces aufgefüllt wurde.',
          fa: 'با حذف یک مورد از فهرست دلخواه، آن مورد از داک نیز حذف می‌شود. قبلاً به انتهای داک منتقل می‌شد.',
        },
      },
      {
        type: 'changed',
        text: {
          en: 'The dock shows your favorites and the desktops you have running. Until you pick a first favorite it shows every workspace. The Launchpad always has all of them.',
          de: 'Das Dock zeigt deine Favoriten und deine laufenden Desktops. Solange du noch nie einen Favoriten gewählt hast, zeigt es alle Workspaces. Im Launchpad findest du immer alle.',
          fa: 'داک موارد دلخواه و دسکتاپ‌های در حال اجرا را نشان می‌دهد. پیش از انتخاب اولین مورد دلخواه، همهٔ فضاهای کاری در داک نمایش داده می‌شوند. همهٔ فضاها همیشه در لانچ‌پد در دسترس هستند.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'A favorite you remove no longer comes back when ASHA is open in a second tab.',
          de: 'Ein entfernter Favorit kommt nicht mehr zurück, wenn ASHA in einem zweiten Tab offen ist.',
          fa: 'اگر ASHA در زبانهٔ دیگری باز باشد، مورد حذف‌شده دیگر به فهرست دلخواه باز نمی‌گردد.',
        },
      },
    ],
  },
  {
    version: '1.3.34',
    date: '2026-12-24',
    title: {
      en: 'You stay signed in',
      de: 'Du bleibst angemeldet',
      fa: 'وارد حساب خود می‌مانید',
    },
    changes: [
      {
        type: 'fixed',
        text: {
          en: 'A lost line, a VPN switch or reloading the page no longer signs you out of the dashboard. ASHA tries again and only asks you to sign in when your sign-in has really ended.',
          de: 'Ein Verbindungsabriss, ein VPN-Wechsel oder das Neuladen der Seite meldet dich nicht mehr vom Dashboard ab. ASHA versucht es noch einmal und fragt nur dann nach der Anmeldung, wenn sie wirklich beendet ist.',
          fa: 'قطع اتصال، تغییر وی‌پی‌ان یا بارگذاری دوبارهٔ صفحه باعث خروج از داشبورد نمی‌شود. برنامه دوباره تلاش می‌کند و تنها پس از پایان اعتبار ورود، ورود مجدد می‌خواهد.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'A desktop you are working on is no longer ended as inactive after two hours.',
          de: 'Ein Desktop, an dem du gerade arbeitest, wird nicht mehr nach zwei Stunden als inaktiv beendet.',
          fa: 'دسکتاپی که با آن کار می‌کنید دیگر پس از دو ساعت به دلیل عدم فعالیت بسته نمی‌شود.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'Several ASHA tabs share one sign-in: when one of them renews it, the others carry on with it.',
          de: 'Mehrere ASHA-Tabs teilen sich eine Anmeldung: Erneuert ein Tab sie, arbeiten die anderen damit weiter.',
          fa: 'زبانه‌های ASHA از یک ورود مشترک استفاده می‌کنند. با تمدید اعتبار در یک زبانه، سایر زبانه‌ها هم به کار خود ادامه می‌دهند.',
        },
      },
    ],
  },
  {
    version: '1.3.33',
    date: '2026-12-24',
    title: {
      en: 'The desktop types what your keyboard types',
      de: 'Der Desktop schreibt, was deine Tastatur schreibt',
    },
    changes: [
      {
        type: 'fixed',
        text: {
          en: 'Windows desktops now type the characters your own keyboard types, even when a different keyboard language is active in the desktop. Before, Y and Z were swapped, symbols were wrong, or letters came out in another script.',
          de: 'Windows-Desktops schreiben jetzt die Zeichen, die deine eigene Tastatur schreibt, auch wenn im Desktop eine andere Tastatursprache aktiv ist. Vorher waren Y und Z vertauscht, Sonderzeichen falsch oder die Buchstaben kamen in einer anderen Schrift an.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'Shortcuts such as Ctrl+C and Ctrl+V also work while your keyboard is set to Persian, Arabic or Cyrillic.',
          de: 'Kürzel wie Strg+C und Strg+V funktionieren auch, während deine Tastatur auf Persisch, Arabisch oder Kyrillisch steht.',
        },
      },
      {
        type: 'changed',
        text: {
          en: 'If you switch the language inside the desktop instead, open the control panel and set "Keyboard" to "The desktop\'s own layout". Your choice is remembered.',
          de: 'Schaltest du die Sprache lieber im Desktop selbst um, stelle in der Steuerung unter „Tastatur“ auf „Belegung des Desktops“. Deine Wahl bleibt gespeichert.',
        },
      },
    ],
  },
  {
    version: '1.3.32',
    date: '2026-12-23',
    title: {
      en: 'Desktops come back by themselves',
      de: 'Desktops kommen von selbst zurück',
    },
    changes: [
      {
        type: 'fixed',
        text: {
          en: 'When your connection drops, for example because you switch from Wi-Fi to mobile data or turn a VPN on or off, the desktop reconnects by itself, usually within a few seconds. Before, it could keep showing "Connected" with a frozen picture.',
          de: 'Bricht deine Verbindung ab, zum Beispiel beim Wechsel vom WLAN ins Mobilfunknetz oder beim Ein- und Ausschalten eines VPN, verbindet sich der Desktop von selbst neu, meist nach wenigen Sekunden. Vorher blieb er manchmal mit eingefrorenem Bild auf „Connected“ stehen.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'This also works when the desktop has been open for more than an hour or your computer was asleep. Before, you had to open it again from your workspaces.',
          de: 'Das klappt auch, wenn der Desktop schon länger als eine Stunde offen ist oder dein Rechner im Ruhezustand war. Vorher musstest du ihn aus deinen Workspaces neu öffnen.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'Administrators can join a desktop to help even when it has been open for more than an hour.',
          de: 'Administratoren können sich zum Helfen auch dann aufschalten, wenn ein Desktop schon länger als eine Stunde offen ist.',
        },
      },
    ],
  },
  {
    version: '1.3.31',
    date: '2026-12-23',
    title: {
      en: 'Full screen in landscape and bigger buttons on a phone',
      de: 'Vollbild im Querformat und größere Knöpfe am Handy',
    },
    changes: [
      {
        type: 'added',
        text: {
          en: 'Turn the phone sideways and the desktop fills the whole screen; turn it back and the toolbar returns. If your phone does not rotate by itself, the new button in the toolbar does the same. On an iPhone the toolbar folds away instead, because the browser has no full screen.',
          de: 'Dreh das Handy quer, und der Desktop füllt den ganzen Bildschirm. Drehst du zurück, ist die Leiste wieder da. Dreht sich dein Handy nicht von selbst, hilft der neue Knopf in der Leiste. Am iPhone klappt stattdessen die Leiste weg, weil der Browser dort kein Vollbild kennt.',
        },
      },
      {
        type: 'changed',
        text: {
          en: 'Buttons and menus in the viewer are large enough for a finger, also in landscape and with "Desktop site" switched on in the browser.',
          de: 'Knöpfe und Menüs im Viewer sind groß genug für den Finger, auch im Querformat und wenn im Browser „Desktopwebsite“ eingeschaltet ist.',
        },
      },
      {
        type: 'changed',
        text: {
          en: 'The key bar above the phone keyboard now has two rows in portrait, so the arrows, Delete and Ctrl+Alt+Del are visible without swiping.',
          de: 'Die Tastenleiste über der Handy-Tastatur hat hochkant jetzt zwei Reihen. Pfeile, Entf und Strg+Alt+Entf sind ohne Wischen zu sehen.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'With ASHA set to Persian, desktops stayed black on a phone.',
          de: 'War ASHA auf Persisch eingestellt, blieben Desktops am Handy schwarz.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'The phone keyboard no longer opens by itself when you open a desktop.',
          de: 'Die Handy-Tastatur geht nicht mehr von selbst auf, wenn du einen Desktop öffnest.',
        },
      },
    ],
  },
  {
    version: '1.3.30',
    date: '2026-12-23',
    title: {
      en: 'Desktops are easier to use on a phone',
      de: 'Desktops lassen sich am Handy leichter bedienen',
    },
    changes: [
      {
        type: 'fixed',
        text: {
          en: 'Ctrl, Alt, Shift and Win from the key bar now apply to the next key only, including letters typed on the phone keyboard. Before, Ctrl stayed pressed and every following letter became a shortcut.',
          de: 'Strg, Alt, Umschalt und Win aus der Tastenleiste gelten jetzt nur für die nächste Taste, auch für Buchstaben der Handy-Tastatur. Vorher blieb Strg gedrückt und jeder weitere Buchstabe wurde zum Tastenkürzel.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'A double tap opens a file or folder even when the second tap lands slightly beside the first.',
          de: 'Doppeltippen öffnet Dateien und Ordner auch dann, wenn der zweite Tipp etwas neben dem ersten landet.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'With the phone keyboard open, the desktop keeps its size and scrolls to the spot you last tapped instead of shrinking. It also stays visible when the phone is held sideways. Closing the keyboard with the Back button closes the key bar too.',
          de: 'Bei offener Handy-Tastatur behält der Desktop seine Größe und rückt die zuletzt angetippte Stelle ins Bild, statt kleiner zu werden. Er bleibt auch im Querformat sichtbar. Schließt du die Tastatur mit der Zurück-Taste, verschwindet auch die Tastenleiste.',
        },
      },
      {
        type: 'changed',
        text: {
          en: 'Hold your finger down and then move it to drag. The right-click menu now opens when you lift the finger without moving it.',
          de: 'Finger gedrückt halten und dann bewegen zieht jetzt. Das Rechtsklick-Menü öffnet sich, wenn du den Finger ohne Bewegung wieder anhebst.',
        },
      },
    ],
  },
  {
    version: '1.3.29',
    date: '2026-12-23',
    title: {
      en: 'Keyboard test panel removed',
      de: 'Tastatur-Testanzeige entfernt',
    },
    changes: [
      {
        type: 'changed',
        text: {
          en: 'The keyboard test panel that could be switched on in the desktop viewer to track down the phone keyboard problem is gone, now that the problem is fixed. Nothing changes in normal use.',
          de: 'Die Tastatur-Testanzeige, die sich im Desktop-Viewer zur Suche nach dem Handy-Tastaturfehler einschalten ließ, ist entfernt, weil der Fehler behoben ist. Im normalen Betrieb ändert sich nichts.',
        },
      },
    ],
  },
  {
    version: '1.3.28',
    date: '2026-12-23',
    title: {
      en: 'Phone keyboard types each character once',
      de: 'Handy-Tastatur tippt jedes Zeichen einmal',
    },
    changes: [
      {
        type: 'fixed',
        text: {
          en: 'On a phone, every letter, digit and space typed with the on-screen keyboard arrived twice in the desktop: hallo became hhaalllloo. Each character now arrives once. Keyboards that suggest words while you type no longer repeat the word either.',
          de: 'Auf dem Handy kam jeder Buchstabe, jede Ziffer und jedes Leerzeichen der Bildschirmtastatur doppelt im Desktop an: aus hallo wurde hhaalllloo. Jedes Zeichen kommt jetzt einmal an. Auch Tastaturen, die beim Tippen Wörter vorschlagen, wiederholen das Wort nicht mehr.',
        },
      },
    ],
  },
  {
    version: '1.3.27',
    date: '2026-12-22',
    title: {
      en: 'Number pad types each digit once',
      de: 'Ziffernblock tippt jede Ziffer einmal',
    },
    changes: [
      {
        type: 'fixed',
        text: {
          en: 'Digits typed on the number pad arrived twice in a Windows desktop: pressing 1 gave 11. The same happened to the comma, plus, minus, times and divide keys on the number pad. Each key now arrives once.',
          de: 'Ziffern vom Ziffernblock kamen im Windows-Desktop doppelt an: aus 1 wurde 11. Genauso bei Komma, Plus, Minus, Mal und Geteilt auf dem Ziffernblock. Jede Taste kommt jetzt einmal an.',
        },
      },
    ],
  },
  {
    version: '1.3.26',
    date: '2026-12-20',
    title: {
      en: 'Paste an image into the desktop',
      de: 'Ein Bild in den Desktop einfügen',
    },
    changes: [
      {
        type: 'added',
        text: {
          en: 'Copy an image on your computer and press Ctrl+V inside a Windows desktop to paste it straight in — a screenshot, a picture, a copied chart. The toolbar Paste button does the same. Copying an image on the desktop also places it on your computer\'s clipboard.',
          de: 'Ein Bild auf deinem Rechner kopieren und im Windows-Desktop mit Strg+V direkt einfügen — ein Screenshot, ein Bild, ein kopiertes Diagramm. Der Einfügen-Knopf in der Leiste macht dasselbe. Ein auf dem Desktop kopiertes Bild landet außerdem in der Zwischenablage deines Rechners.',
        },
      },
    ],
  },
  {
    version: '1.3.25',
    date: '2026-12-20',
    title: {
      en: 'CPU and memory for desktops on your own servers',
      de: 'CPU und Arbeitsspeicher für Desktops auf eigenen Servern',
    },
    changes: [
      {
        type: 'added',
        text: {
          en: 'The live session wall and the session page show CPU and memory for desktops on your own servers too. ASHA reads them from Proxmox once a server is linked to its VM under Infrastructure › Servers. The figures are for the whole VM.',
          de: 'Die Live-Sitzungswand und die Sitzungsseite zeigen CPU und Arbeitsspeicher jetzt auch für Desktops auf eigenen Servern. ASHA liest sie aus Proxmox, sobald ein Server unter Infrastruktur › Server mit seiner VM verknüpft ist. Die Werte gelten für die ganze VM.',
        },
      },
      {
        type: 'added',
        text: {
          en: 'VM providers have a Test button. A Proxmox provider can hold its CA certificate, so its self-signed certificate is checked instead of skipped.',
          de: 'VM-Provider haben einen Test-Knopf. Ein Proxmox-Provider kann sein CA-Zertifikat hinterlegen, damit das selbstsignierte Zertifikat geprüft statt übergangen wird.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'A desktop nothing measures shows a dash instead of 0 % and 0 GB, and a Windows desktop no longer says it has no focused window.',
          de: 'Ein Desktop, den nichts misst, zeigt einen Strich statt 0 % und 0 GB, und ein Windows-Desktop meldet nicht mehr „Kein Fenster im Vordergrund“.',
        },
      },
    ],
  },
  {
    version: '1.3.24',
    date: '2026-12-19',
    title: {
      en: 'Files between your computer and your desktop',
      de: 'Dateien zwischen Rechner und Desktop',
    },
    changes: [
      {
        type: 'added',
        text: {
          en: 'A Windows desktop has a drive called ASHA. Upload files from the control panel, or drop them onto the desktop, and they appear on that drive under This PC. A file copied into ASHA › Download on the desktop is saved on your computer.',
          de: 'Ein Windows-Desktop hat ein Laufwerk namens ASHA. Dateien über das Bedienfeld hochladen oder auf den Desktop ziehen, dann liegen sie in diesem Laufwerk unter „Dieser PC“. Eine Datei, die auf dem Desktop nach ASHA › Download kopiert wird, landet auf deinem Rechner.',
        },
      },
      {
        type: 'added',
        text: {
          en: 'Each workspace can switch uploads and downloads off. Every transfer, refused ones included, is in the audit log with file name, size and user.',
          de: 'Jeder Workspace kann Hochladen und Herunterladen abschalten. Jede Übertragung steht mit Dateiname, Größe und Nutzer im Audit-Log, auch abgelehnte.',
        },
      },
      {
        type: 'changed',
        text: {
          en: 'Each connection has its own drive, so people on the same Windows server never see each other\'s files. A drive is deleted two hours after the last connection to it. Uploads larger than 1 GB, or while the server is short on disk space, are refused.',
          de: 'Jede Verbindung hat ihr eigenes Laufwerk, deshalb sehen Nutzer auf demselben Windows-Server die Dateien der anderen nie. Ein Laufwerk wird zwei Stunden nach der letzten Verbindung gelöscht. Uploads über 1 GB oder bei knappem Speicherplatz auf dem Server werden abgelehnt.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'Container desktops no longer show an upload button and drop zone that reported files as queued but never transferred them.',
          de: 'Container-Desktops zeigen keinen Upload-Knopf und keine Ablagefläche mehr, die Dateien als eingereiht meldeten, aber nie übertrugen.',
        },
      },
    ],
  },
  {
    version: '1.3.23',
    date: '2026-12-19',
    title: {
      en: 'Remote desktops on a phone',
      de: 'Remote-Desktops auf dem Handy',
    },
    changes: [
      {
        type: 'fixed',
        text: {
          en: 'On a phone a Windows or Linux server opens at a full desktop size instead of the size of the phone screen, so windows and dialogs are no longer cut off at the edge in portrait or landscape. The whole desktop fits the screen; pinch to zoom in and drag with two fingers to move around.',
          de: 'Auf dem Handy öffnet ein Windows- oder Linux-Server in voller Desktop-Größe statt in der Größe des Handy-Bildschirms, deshalb werden Fenster und Dialoge hochkant wie quer nicht mehr am Rand abgeschnitten. Der ganze Desktop passt auf den Bildschirm; mit zwei Fingern zoomen und verschieben.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'A tab left open during an update reloads itself once when it runs into the old version, instead of failing with a loading error.',
          de: 'Ein Tab, der während eines Updates offen war, lädt sich einmal neu, wenn er auf die alte Version stößt, statt mit einem Ladefehler hängen zu bleiben.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'Adding a server with a name that already exists says so instead of showing a server error.',
          de: 'Ein Server mit einem schon vergebenen Namen meldet genau das, statt einen Serverfehler anzuzeigen.',
        },
      },
    ],
  },
  {
    version: '1.3.22',
    date: '2026-12-19',
    title: {
      en: 'Active Directory sign-in',
      de: 'Anmeldung mit Active Directory',
    },
    changes: [
      {
        type: 'added',
        text: {
          en: 'People in an LDAP directory or Active Directory sign in on the normal sign-in page with their directory name and password; DOMAIN\\name and name@domain work too. Asha creates the account at the first sign-in and keeps the mapped directory groups in step.',
          de: 'Konten aus einem LDAP-Verzeichnis oder Active Directory melden sich auf der normalen Anmeldeseite mit Verzeichnisname und Passwort an; DOMAIN\\name und name@domain gehen auch. Asha legt das Konto bei der ersten Anmeldung an und hält die zugeordneten Verzeichnisgruppen aktuell.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'A directory sign-in asks for the second factor, and for its setup when the organization requires two-factor, like any other password sign-in.',
          de: 'Eine Anmeldung über das Verzeichnis fragt nach dem zweiten Faktor und verlangt dessen Einrichtung, wenn die Organisation Zwei-Faktor vorschreibt, wie jede andere Passwort-Anmeldung.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'Adding an LDAP provider under Authentication works: the form sends the fields the server reads, takes the CA certificate of the directory, and the connection test reports a successful bind as success.',
          de: 'Ein LDAP-Anbieter lässt sich unter Authentifizierung anlegen: Das Formular schickt die Felder, die der Server liest, nimmt das CA-Zertifikat des Verzeichnisses an, und der Verbindungstest meldet einen erfolgreichen Bind als Erfolg.',
        },
      },
    ],
  },
  {
    version: '1.3.21',
    date: '2026-12-19',
    title: {
      en: 'Windows sign-in that holds',
      de: 'Windows-Anmeldung, die hält',
    },
    changes: [
      {
        type: 'fixed',
        text: {
          en: 'Signing in to a Windows server that asks for your own account no longer drops the desktop right after the password is accepted when the sign-in form was open for more than 90 seconds. Asha now opens a fresh connection for a form that has waited that long.',
          de: 'Die Anmeldung an einem Windows-Server, der nach dem eigenen Konto fragt, bricht nicht mehr direkt nach dem akzeptierten Passwort ab, wenn das Anmeldeformular länger als 90 Sekunden offen war. Asha baut für ein so lange wartendes Formular eine frische Verbindung auf.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'The Windows sign-in form takes keyboard input again: the desktop no longer pulls the focus away from the user name and password fields.',
          de: 'Das Windows-Anmeldeformular nimmt wieder Tastatureingaben an: Der Desktop zieht den Fokus nicht mehr aus den Feldern für Benutzername und Passwort.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'The hint under the user name field shows DOMAIN\\name correctly instead of breaking the line in the middle.',
          de: 'Der Hinweis unter dem Feld Benutzername zeigt DOMAIN\\name richtig an, statt die Zeile mittendrin umzubrechen.',
        },
      },
    ],
  },
  {
    version: '1.3.20',
    date: '2026-12-19',
    title: {
      en: 'Logo with wordmark',
      de: 'Logo mit Schriftzug',
    },
    changes: [
      {
        type: 'changed',
        text: {
          en: 'The logo now shows the emblem and the ASHA wordmark as one piece: in the sidebar, on the sign-in page, in the desktop menu bar and on the offline page. The wordmark is white in dark mode and aubergine in light mode. Link previews use the same logo.',
          de: 'Das Logo zeigt Emblem und ASHA-Schriftzug jetzt als ein Stück: in der Seitenleiste, auf der Anmeldeseite, in der Menüleiste des Desktop-Modus und auf der Offline-Seite. Der Schriftzug ist im dunklen Modus weiß, im hellen aubergine. Link-Vorschauen nutzen dasselbe Logo.',
        },
      },
    ],
  },
  {
    version: '1.3.19',
    date: '2026-12-18',
    title: {
      en: 'New logo',
      de: 'Neues Logo',
    },
    changes: [
      {
        type: 'changed',
        text: {
          en: 'Asha has a new logo: a violet cypress with golden circuit branches and roots. It replaces the old emblem in the sidebar, on the sign-in page, in the browser tab, on the installed app icon and in link previews.',
          de: 'Asha hat ein neues Logo: eine violette Zypresse mit goldenen Leiterbahn-Ästen und Wurzeln. Es ersetzt das alte Emblem in der Seitenleiste, auf der Anmeldeseite, im Browser-Tab, im Icon der installierten App und in Link-Vorschauen.',
        },
      },
    ],
  },
  {
    version: '1.3.18',
    date: '2026-12-18',
    title: {
      en: 'Full width on every screen',
      de: 'Volle Breite auf jedem Bildschirm',
    },
    changes: [
      {
        type: 'changed',
        text: {
          en: 'Asha now uses the full width of every screen. The workstation and the admin pages no longer sit in a centred column on wide and ultrawide monitors.',
          de: 'Asha nutzt jetzt die volle Breite jedes Bildschirms. Die Workstation und die Admin-Seiten stehen auf breiten und ultrabreiten Monitoren nicht mehr in einer mittigen Spalte.',
        },
      },
      {
        type: 'changed',
        text: {
          en: 'Workspace, agent, image, session and group cards and the admin tools add columns as the screen gets wider instead of growing larger.',
          de: 'Karten für Workspaces, Agents, Images, Sitzungen und Gruppen sowie die Admin-Werkzeuge bekommen auf breiteren Bildschirmen mehr Spalten, statt größer zu werden.',
        },
      },
    ],
  },
  {
    version: '1.3.17',
    date: '2026-12-17',
    title: {
      en: 'Clearer KPI tiles',
      de: 'Klarere KPI-Kacheln',
    },
    changes: [
      {
        type: 'fixed',
        text: {
          en: 'A KPI tile with no activity in the selected range, such as Failed launches at zero, now shows a grey line along the bottom instead of a coloured line halfway up that looked like a steady failure rate.',
          de: 'Eine KPI-Kachel ohne Aktivität im gewählten Zeitraum, etwa „Fehlgeschlagene Starts“ bei null, zeigt jetzt eine graue Linie am unteren Rand statt einer farbigen Linie auf halber Höhe, die wie eine dauerhafte Fehlerrate aussah.',
        },
      },
    ],
  },
  {
    version: '1.3.16',
    date: '2026-12-17',
    title: {
      en: 'A new look in royal violet',
      de: 'Neuer Look in Königsviolett',
    },
    changes: [
      {
        type: 'changed',
        text: {
          en: 'Asha has a new colour scheme. Royal violet carries buttons and brand surfaces, lavender marks the active page, keyboard focus and highlighted chart lines in dark mode, and the dark theme sits on aubergine black. The light theme is warm ivory. Champagne gold stays on the emblem and a few details.',
          de: 'Asha hat ein neues Farbschema. Königsviolett trägt Schaltflächen und Markenflächen, Lavendel markiert im dunklen Modus die aktive Seite, den Tastaturfokus und hervorgehobene Diagrammlinien, und das dunkle Theme liegt auf Auberginenschwarz. Das helle Theme ist warmes Elfenbein. Champagnergold bleibt dem Emblem und einigen Details vorbehalten.',
        },
      },
      {
        type: 'changed',
        text: {
          en: 'The active menu entry, table headers and table rows are easier to see, and the wallpaper behind the admin pages is dimmed so the data stands out.',
          de: 'Der aktive Menüeintrag, Tabellenköpfe und Tabellenzeilen sind besser zu erkennen, und das Hintergrundbild hinter den Admin-Seiten ist abgedunkelt, damit die Daten im Vordergrund stehen.',
        },
      },
      {
        type: 'changed',
        text: {
          en: 'Workspace cards always show their Launch button, also on touch screens.',
          de: 'Workspace-Karten zeigen ihre Starten-Schaltfläche jetzt immer, auch auf Touchscreens.',
        },
      },
      {
        type: 'added',
        text: {
          en: 'The monitoring page uses the full width of large screens and shows the free session slots on each agent. Resource trends name the measurements that are not reported yet, such as storage.',
          de: 'Die Monitoring-Seite nutzt auf großen Bildschirmen die volle Breite und zeigt die freien Sitzungsplätze je Agent. Der Ressourcenverlauf nennt die Messwerte, die noch nicht gemeldet werden, etwa den Speicher.',
        },
      },
    ],
  },
  {
    version: '1.3.15',
    date: '2026-12-17',
    title: {
      en: 'Monitoring filters and failure reasons',
      de: 'Monitoring-Filter und Fehlergründe',
    },
    changes: [
      {
        type: 'changed',
        text: {
          en: 'The monitoring page has a new layout: six compact figures with trend lines at the top, then launches per hour, resource trends, failure reasons, agent utilization, launch latency, protocols and recent events.',
          de: 'Die Monitoring-Seite hat ein neues Layout: oben sechs kompakte Kennzahlen mit Verlaufslinie, darunter Starts pro Stunde, Ressourcenverlauf, Fehlergründe, Agent-Auslastung, Startlatenz, Protokolle und die letzten Ereignisse.',
        },
      },
      {
        type: 'added',
        text: {
          en: 'You can narrow the monitoring page to one zone or one agent.',
          de: 'Die Monitoring-Seite lässt sich auf eine Zone oder einen Agent eingrenzen.',
        },
      },
      {
        type: 'added',
        text: {
          en: 'Failed launches are grouped by cause, such as a timeout, no available agent or a sign-in problem.',
          de: 'Fehlgeschlagene Starts werden nach Ursache gruppiert, etwa Zeitüberschreitung, kein verfügbarer Agent oder ein Anmeldeproblem.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'Failed launches are counted again once their session has been cleaned up. Before, the count stayed at zero.',
          de: 'Fehlgeschlagene Starts werden auch dann gezählt, wenn ihre Sitzung schon aufgeräumt wurde. Vorher blieb die Zahl bei null.',
        },
      },
    ],
  },
  {
    version: '1.3.14',
    date: '2026-12-16',
    title: {
      en: 'A monitoring dashboard',
      de: 'Ein Monitoring-Dashboard',
    },
    changes: [
      {
        type: 'changed',
        text: {
          en: 'The dashboard is now a monitoring view: active sessions, launches, agents online and failed launches at the top, with charts for session activity, CPU and memory, protocols, launch time and agent capacity below.',
          de: 'Das Dashboard ist jetzt eine Monitoring-Ansicht: oben aktive Sitzungen, Starts, Agents online und fehlgeschlagene Starts, darunter Diagramme zu Sitzungsaktivität, CPU und Arbeitsspeicher, Protokollen, Startdauer und Agent-Kapazität.',
        },
      },
      {
        type: 'added',
        text: {
          en: 'New charts for concurrent sessions, why sessions ended and the most used workspaces and servers, plus a list of recent events with their severity.',
          de: 'Neue Diagramme zu gleichzeitigen Sitzungen, zu den Gründen für Sitzungsenden und zu den meistgenutzten Workspaces und Servern, dazu eine Liste der letzten Ereignisse mit Schweregrad.',
        },
      },
      {
        type: 'added',
        text: {
          en: 'Every chart can show the last 24 hours, 7 days or 30 days, and the page refreshes itself every 30 seconds.',
          de: 'Alle Diagramme lassen sich auf die letzten 24 Stunden, 7 Tage oder 30 Tage umstellen, und die Seite aktualisiert sich alle 30 Sekunden selbst.',
        },
      },
      {
        type: 'added',
        text: {
          en: 'CPU, memory and GPU use across the agents is now recorded every five minutes and kept for 35 days, so resource trends have a history.',
          de: 'CPU-, Speicher- und GPU-Auslastung der Agents wird jetzt alle fünf Minuten erfasst und 35 Tage aufbewahrt, damit der Ressourcenverlauf eine Historie hat.',
        },
      },
    ],
  },
  {
    version: '1.3.13',
    date: '2026-12-16',
    title: {
      en: 'Two-step verification with backup codes',
      de: 'Bestätigung in zwei Schritten mit Backup-Codes',
    },
    changes: [
      {
        type: 'added',
        text: {
          en: 'Setting up an authenticator app now shows the QR code together with the key to type in by hand, and hands out ten one-time backup codes to copy or download.',
          de: 'Beim Einrichten einer Authenticator-App erscheinen QR-Code und Schlüssel zum Abtippen, dazu zehn einmalige Backup-Codes zum Kopieren oder Herunterladen.',
        },
      },
      {
        type: 'added',
        text: {
          en: 'A backup code can be used at sign-in instead of the app code when the phone is not at hand. New codes can be created from the profile.',
          de: 'Ist das Handy nicht zur Hand, lässt sich bei der Anmeldung ein Backup-Code statt des App-Codes verwenden. Neue Codes gibt es im Profil.',
        },
      },
      {
        type: 'added',
        text: {
          en: 'Administrators can require two-step verification for everyone (Settings → General). Accounts without it are walked through setup at their next sign-in.',
          de: 'Administratoren können die Bestätigung in zwei Schritten für alle verlangen (Einstellungen → Allgemein). Konten ohne sie werden bei der nächsten Anmeldung durch die Einrichtung geführt.',
        },
      },
      {
        type: 'changed',
        text: {
          en: 'Two-step verification can no longer be switched off from the profile. An administrator resets it from the user list, for example after a lost phone.',
          de: 'Die Bestätigung in zwei Schritten lässt sich nicht mehr im Profil abschalten. Ein Administrator setzt sie in der Benutzerliste zurück, etwa nach einem verlorenen Handy.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'The user list shows who actually has two-step verification turned on.',
          de: 'Die Benutzerliste zeigt jetzt richtig an, wer die Bestätigung in zwei Schritten eingeschaltet hat.',
        },
      },
    ],
  },
  {
    version: '1.3.12',
    date: '2026-12-03',
    title: {
      en: 'Email is part of the standard setup',
      de: 'E-Mail gehört zur Standardkonfiguration',
    },
    changes: [
      {
        type: 'changed',
        text: {
          en: 'Outbound email for password resets and user invitations is now wired into the standard server configuration, so turning it on is just a matter of setting the mail credentials — no manual override needed.',
          de: 'Ausgehende E-Mails für Passwort-Zurücksetzungen und Benutzereinladungen sind jetzt Teil der Standard-Serverkonfiguration; zum Aktivieren genügen die Mail-Zugangsdaten, kein manueller Eingriff mehr nötig.',
        },
      },
    ],
  },
  {
    version: '1.3.11',
    date: '2026-12-03',
    title: {
      en: 'Steadier remote viewer',
      de: 'Stabilerer Remote-Viewer',
    },
    changes: [
      {
        type: 'fixed',
        text: {
          en: 'Session previews (the thumbnails in the desktop switcher) could slowly fill up the browser’s storage and then start throwing errors in the remote viewer — in some cases enough to sign you out unexpectedly. Previews are now limited to the most recent sessions and can no longer overflow storage.',
          de: 'Sitzungsvorschauen (die Miniaturbilder im Desktop-Umschalter) konnten nach und nach den Browser-Speicher füllen und dann im Remote-Viewer Fehler auslösen — in manchen Fällen genug, um einen unerwartet abzumelden. Vorschauen sind jetzt auf die letzten Sitzungen begrenzt und können den Speicher nicht mehr überlaufen lassen.',
        },
      },
    ],
  },
  {
    version: '1.3.10',
    date: '2026-12-03',
    title: {
      en: 'Remote sessions reconnect on their own',
      de: 'Remote-Sitzungen verbinden sich von selbst neu',
    },
    changes: [
      {
        type: 'fixed',
        text: {
          en: 'A remote desktop that drops (a network blip, a gateway restart, a laptop waking from sleep) now keeps trying to reconnect on its own instead of giving up after a few attempts, and shows a clear "reconnecting" state while it does. Retrying pauses while the tab is offline or in the background and resumes the moment it is back.',
          de: 'Ein Remote-Desktop, der abbricht (ein kurzer Netzaussetzer, ein Neustart des Gateways, ein Notebook aus dem Ruhezustand), versucht jetzt von selbst weiter, die Verbindung wiederherzustellen, statt nach wenigen Versuchen aufzugeben, und zeigt dabei klar an, dass neu verbunden wird. Das Wiederverbinden pausiert, solange der Tab offline oder im Hintergrund ist, und läuft weiter, sobald er zurück ist.',
        },
      },
      {
        type: 'changed',
        text: {
          en: 'The streaming gateway now runs redundantly (two connection proxies behind a health-checked load balancer and two guacd daemons), so one of them restarting or failing no longer drops every live session at once.',
          de: 'Das Streaming-Gateway läuft jetzt redundant (zwei Verbindungs-Proxys hinter einem per Healthcheck überwachten Load Balancer und zwei guacd-Dienste), sodass ein Neustart oder Ausfall nicht mehr alle laufenden Sitzungen auf einmal trennt.',
        },
      },
    ],
  },
  {
    version: '1.3.9',
    date: '2026-12-01',
    title: {
      en: 'Reset your password and invite users by email',
      de: 'Passwort zurücksetzen und Benutzer per E-Mail einladen',
    },
    changes: [
      {
        type: 'added',
        text: {
          en: 'Forgot your password? A link sent to your email now sets a new one, and every active session is signed out for safety. Administrators can also create an account with no password and send an email invitation, so the person sets their own password and activates the account themselves.',
          de: 'Passwort vergessen? Ein per E-Mail zugesandter Link setzt jetzt ein neues, und alle aktiven Sitzungen werden sicherheitshalber abgemeldet. Administratoren können außerdem ein Konto ohne Passwort anlegen und eine E-Mail-Einladung versenden, mit der die Person ihr eigenes Passwort setzt und das Konto selbst aktiviert.',
        },
      },
    ],
  },
  {
    version: '1.3.8',
    date: '2026-11-27',
    title: { en: 'New RDP servers default to the Windows sign-in', de: 'Neue RDP-Server zeigen standardmäßig das Windows-Login' },
    changes: [
      {
        type: 'changed',
        text: {
          en: 'When you add an RDP server, the security mode now defaults to TLS, so the real Windows sign-in appears in the viewer instead of Asha asking for credentials first. Pick NLA for a host that still requires it.',
          de: 'Beim Anlegen eines RDP-Servers steht der Sicherheitsmodus jetzt auf TLS, sodass im Viewer das echte Windows-Login erscheint statt einer Abfrage in Asha. Für einen Host, der weiterhin NLA verlangt, NLA wählen.',
        },
      },
    ],
  },
  {
    version: '1.3.7',
    date: '2026-11-27',
    title: { en: 'Sign in to Windows from the viewer', de: 'Bei Windows direkt im Viewer anmelden' },
    changes: [
      {
        type: 'added',
        text: {
          en: 'A Windows desktop no longer needs credentials stored in Asha. When none are saved, the viewer asks for a user name and password and passes them to the desktop for that one connection, so each person signs in with their own Windows account. Network Level Authentication stays on.',
          de: 'Ein Windows-Desktop braucht keine in Asha gespeicherten Zugangsdaten mehr. Ist nichts gespeichert, fragt der Viewer nach Benutzername und Kennwort und gibt sie nur für diese Verbindung an den Desktop weiter. So meldet sich jeder mit seinem eigenen Windows-Konto an. NLA bleibt eingeschaltet.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'Connecting to an NLA desktop without stored credentials was refused outright, or hung on "Establishing connection" until it timed out.',
          de: 'Eine Verbindung zu einem NLA-Desktop ohne gespeicherte Zugangsdaten wurde abgelehnt oder hing bei „Verbindung wird aufgebaut“, bis sie abbrach.',
        },
      },
    ],
  },
  {
    version: '1.3.6',
    date: '2026-11-27',
    title: { en: 'Delete users from the users page', de: 'Benutzer auf der Benutzerseite löschen' },
    changes: [
      {
        type: 'added',
        text: {
          en: 'Users can now be deleted from the users page, system administrators included. A confirmation spells out what is removed; your own account and the last active administrator are protected.',
          de: 'Benutzer lassen sich jetzt auf der Benutzerseite löschen, auch Systemadministratoren. Eine Rückfrage sagt genau, was entfernt wird; das eigene Konto und der letzte aktive Administrator sind geschützt.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'Rows of system administrators showed no actions at all, so those accounts could not be managed from the list.',
          de: 'Zeilen von Systemadministratoren zeigten gar keine Aktionen, deshalb ließen sich diese Konten nicht über die Liste verwalten.',
        },
      },
    ],
  },
  {
    version: '1.3.5',
    date: '2026-11-27',
    title: { en: 'A calmer dashboard, and every page readable in both themes', de: 'Ein ruhigeres Dashboard, und jede Seite in beiden Designs lesbar' },
    changes: [
      {
        type: 'changed',
        text: {
          en: 'The dashboard shows resource use as one row of four gauges and the agent fleet across the full width, so no card is half empty and host names stay on one line. On phones, key figures sit two to a row instead of filling the whole screen, and buttons and fields are large enough to tap.',
          de: 'Das Dashboard zeigt die Auslastung als eine Reihe mit vier Anzeigen und die Agent-Flotte über die volle Breite: keine halb leere Karte mehr, Hostnamen bleiben auf einer Zeile. Auf dem Handy stehen Kennzahlen zu zweit nebeneinander statt den ganzen Bildschirm zu füllen, und Knöpfe und Felder sind groß genug zum Tippen.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'In the light theme your avatar initials, the feedback button, status labels on desktop thumbnails and inline code were invisible or unreadable; in the dark theme the dividers inside cards and secondary buttons disappeared. Both themes now show them clearly.',
          de: 'Im hellen Design waren Ihre Avatar-Initialen, der Feedback-Knopf, Statusanzeigen auf Desktop-Vorschauen und Code-Hinweise unsichtbar oder unlesbar; im dunklen Design verschwanden Trennlinien in Karten und Zweit-Knöpfe. Beide Designs zeigen sie jetzt deutlich.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'Several pages flickered or rebuilt themselves on load because times and addresses were printed for the server instead of your browser. Missing translations on the roles page, English-only “3d ago” times, reversed numbers and paths in Persian, an off switch that looked on in Persian, and a licence mode switch that changed nothing are fixed too.',
          de: 'Mehrere Seiten flackerten oder bauten sich beim Laden neu auf, weil Zeiten und Adressen für den Server statt für Ihren Browser ausgegeben wurden. Ebenfalls behoben: fehlende Übersetzungen auf der Rollen-Seite, nur englische „3d ago“-Zeiten, verdrehte Zahlen und Pfade im Persischen, ein ausgeschalteter Schalter, der im Persischen eingeschaltet aussah, und ein Lizenzmodus-Schalter ohne Wirkung.',
        },
      },
      {
        type: 'changed',
        text: {
          en: 'The request-access page now matches the new sign-in page.',
          de: 'Die Seite „Zugang anfragen“ passt jetzt zur neuen Anmeldeseite.',
        },
      },
    ],
  },
  {
    version: '1.3.4',
    date: '2026-11-26',
    title: { en: 'A calmer sign-in that asks for your code only when it needs one', de: 'Eine aufgeräumte Anmeldung, die den Code nur fragt, wenn er nötig ist' },
    changes: [
      {
        type: 'changed',
        text: {
          en: 'Signing in is now a short conversation instead of one crowded form. You enter your username and password first; the authenticator code is asked for on a second screen, and only if your account has two-step verification switched on. The organization field, the 10-minute demo and passkeys are still there, but no longer all on the first screen.',
          de: 'Die Anmeldung ist jetzt ein kurzer Dialog statt eines überfüllten Formulars. Zuerst kommen Benutzername und Passwort; den Code aus der Authenticator-App fragt Asha auf einer zweiten Seite ab, und nur, wenn für Ihr Konto die Bestätigung in zwei Schritten aktiv ist. Organisationsfeld, 10-Minuten-Demo und Passkeys gibt es weiterhin, aber nicht mehr alle auf der ersten Seite.',
        },
      },
      {
        type: 'added',
        text: {
          en: 'The sign-in page now shows what Asha is: a 3D picture of desktops in the browser and a few lines on what you get. On phones the form comes first and the explanation follows below.',
          de: 'Die Anmeldeseite zeigt jetzt, was Asha ist: ein 3D-Bild von Desktops im Browser und ein paar Zeilen dazu, was Sie bekommen. Auf dem Handy kommt zuerst das Formular, die Erklärung folgt darunter.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: '“Forgot password?” did nothing. It now explains that your administrator sets a new password. Wrong passwords and codes are shown next to the form in your language instead of as a short English pop-up, and a code typed with Persian digits is accepted.',
          de: '„Passwort vergessen?“ tat nichts. Jetzt steht dort, dass Ihr Administrator ein neues Passwort vergibt. Falsche Passwörter und Codes erscheinen direkt am Formular in Ihrer Sprache statt als kurze englische Einblendung, und ein Code mit persischen Ziffern wird angenommen.',
        },
      },
    ],
  },
  {
    version: '1.3.3',
    date: '2026-10-22',
    title: { en: 'Copy and paste work in container desktops again', de: 'Kopieren und Einfügen gehen in Container-Desktops wieder' },
    changes: [
      {
        type: 'fixed',
        text: {
          en: 'Copy and paste were dead in every container desktop — from your computer into the desktop, back out, and even inside it. The embedded stream client switches its clipboard off unless it is told otherwise, and it never was. It is now switched on in both directions, except where your organisation’s data-loss policy forbids a direction.',
          de: 'Kopieren und Einfügen funktionierten in keinem Container-Desktop — weder vom eigenen Rechner in den Desktop noch zurück noch innerhalb des Desktops. Der eingebettete Stream-Client schaltet seine Zwischenablage ab, wenn man ihm nichts anderes sagt, und das geschah nie. Sie ist jetzt in beide Richtungen an, außer wo die Datenschutz-Richtlinie Ihrer Organisation eine Richtung verbietet.',
        },
      },
    ],
  },
  {
    version: '1.3.2',
    date: '2026-10-18',
    title: { en: 'Fullscreen menu polish', de: 'Feinschliff am Vollbild-Menü' },
    changes: [
      {
        type: 'fixed',
        text: {
          en: 'After the desktop’s own fullscreen button had been used, "Exit fullscreen" and End could not leave fullscreen in the container viewer — End then waited for a confirmation nobody could see. Both leave fullscreen reliably now.',
          de: 'Nachdem der Vollbild-Knopf im Desktop selbst benutzt worden war, kamen „Vollbild beenden“ und „Beenden“ im Container-Viewer nicht mehr aus dem Vollbild — „Beenden“ wartete dann auf eine unsichtbare Rückfrage. Beide verlassen das Vollbild jetzt zuverlässig.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'On narrow phones the menu buttons stay on screen while watching a desktop, the new buttons are full-size touch targets, the pull-tab stays visible in the light theme, and the print preview’s Close and Print buttons are no longer hidden under the "being watched" notice.',
          de: 'Auf schmalen Handys bleiben die Menüknöpfe beim Zuschauen auf dem Bildschirm, die neuen Knöpfe sind volle Touch-Ziele, der Griff bleibt im hellen Design sichtbar, und „Schließen“ und „Drucken“ der Druckvorschau liegen nicht mehr unter dem Beobachtungs-Hinweis.',
        },
      },
    ],
  },
  {
    version: '1.3.1',
    date: '2026-10-18',
    title: { en: 'Fullscreen is all desktop, and the menu folds away', de: 'Vollbild ist ganz Desktop, und das Menü klappt weg' },
    changes: [
      {
        type: 'added',
        text: {
          en: 'Fullscreen now gives the whole screen to the desktop: the menu bar folds away as you enter it. A small tab at the top centre brings the menu back over the desktop when you need it, and a click into the desktop puts it away again. Leaving fullscreen — with Esc or any other way — always brings the normal menu back.',
          de: 'Im Vollbild gehört jetzt der ganze Bildschirm dem Desktop: Die Menüleiste klappt beim Wechsel ins Vollbild weg. Ein kleiner Griff oben in der Mitte holt das Menü bei Bedarf über den Desktop zurück, ein Klick in den Desktop räumt es wieder weg. Beim Verlassen des Vollbilds — per Esc oder auf jedem anderen Weg — kommt immer das normale Menü zurück.',
        },
      },
      {
        type: 'added',
        text: {
          en: 'The menu can also be folded away outside fullscreen, with the new button at the end of the bar — on an iPhone, which has no fullscreen for web pages, that is the way to a desktop that fills the screen. Brought back from the tab, the menu lies over the desktop without resizing it; the pin button docks it again.',
          de: 'Auch außerhalb des Vollbilds lässt sich das Menü wegklappen, mit dem neuen Knopf am Ende der Leiste — auf dem iPhone, das für Webseiten kein Vollbild kennt, ist das der Weg zum bildschirmfüllenden Desktop. Über den Griff zurückgeholt, liegt das Menü über dem Desktop, ohne seine Größe zu ändern; der Pin-Knopf dockt es wieder an.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'The notices that an administrator is watching or controlling the session now stay on top of everything in the viewer; the open control panel and the print preview used to cover them.',
          de: 'Die Hinweise, dass ein Administrator die Sitzung beobachtet oder steuert, liegen jetzt über allem im Viewer; das geöffnete Bedienfeld und die Druckvorschau haben sie bisher verdeckt.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'A display resolution picked from the menu now survives a window or fullscreen change instead of quietly snapping back to the window size. Ending a session from fullscreen shows its confirmation instead of waiting for it out of sight, and in Persian the closed control panel no longer sits on screen.',
          de: 'Eine im Menü gewählte Bildschirmauflösung übersteht jetzt Fenster- und Vollbildwechsel, statt still auf die Fenstergröße zurückzuspringen. Beenden aus dem Vollbild zeigt seine Rückfrage, statt unsichtbar auf sie zu warten, und auf Persisch steht das geschlossene Bedienfeld nicht mehr auf dem Bildschirm.',
        },
      },
    ],
  },
  {
    version: '1.3.0',
    date: '2026-09-25',
    title: { en: 'A new look, and an end to the surprise sign-outs', de: 'Neues Erscheinungsbild — und Schluss mit den plötzlichen Abmeldungen' },
    changes: [
      {
        type: 'changed',
        text: {
          en: 'Asha has its own colours. Deep teal with a mint accent replaces the old gold, over a night-slate background in dark mode and a soft ivory one in light mode. Nothing moved: the same pages, the same buttons, in the same places. Status colours are untouched, so green still means running and red still means trouble — and the contents of your desktops are never tinted. What you see inside a session is exactly what the application draws.',
          de: 'Asha hat eigene Farben. Tiefes Petrol mit einem Mint-Akzent ersetzt das bisherige Gold, auf schiefergrauem Grund im dunklen und weichem Elfenbein im hellen Modus. Verschoben wurde nichts: dieselben Seiten, dieselben Schaltflächen, an denselben Stellen. Die Statusfarben bleiben, wie sie waren — Grün heißt weiterhin „läuft“, Rot weiterhin „Problem“ — und die Inhalte Ihrer Desktops werden nie eingefärbt. Was Sie in einer Sitzung sehen, zeichnet die Anwendung selbst.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'Having Asha open in two tabs could sign you out of both at once, without warning and without you doing anything to cause it. Both tabs renew the same login in the background, and when they happened to renew at the same moment, Asha mistook it for a stolen session and ended every session you had. It now recognises your own second tab and leaves you signed in.',
          de: 'Wer Asha in zwei Tabs geöffnet hatte, konnte ohne Vorwarnung aus beiden gleichzeitig abgemeldet werden, ohne etwas falsch gemacht zu haben. Beide Tabs erneuern im Hintergrund dieselbe Anmeldung, und traf das zufällig im selben Moment zusammen, hielt Asha es für eine gestohlene Sitzung und beendete alle. Der eigene zweite Tab wird jetzt erkannt, die Anmeldung bleibt bestehen.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'Two-factor codes are now properly used up. A six-digit code is good for one sign-in and no longer works a second time inside its thirty seconds — neither for another sign-in nor for confirming a sensitive action. If you are asked for a code twice in a row, wait for the next one.',
          de: 'Zwei-Faktor-Codes werden jetzt richtig verbraucht. Ein sechsstelliger Code gilt für eine Anmeldung und funktioniert innerhalb seiner dreißig Sekunden kein zweites Mal — weder für eine weitere Anmeldung noch zum Bestätigen einer sensiblen Aktion. Werden Sie zweimal hintereinander nach einem Code gefragt, warten Sie den nächsten ab.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'On a phone, the sign-in panel ran off the edge of the screen. It fits now.',
          de: 'Auf dem Handy lief die Anmeldemaske über den Bildschirmrand hinaus. Sie passt jetzt.',
        },
      },
    ],
  },
  {
    version: '1.2.15',
    date: '2026-09-22',
    title: { en: 'Watching a desktop can no longer change it', de: 'Zuschauen verändert den Desktop nicht mehr' },
    changes: [
      {
        type: 'fixed',
        text: {
          en: 'While watching someone else’s desktop, the red "End" next to Back shut THEIR session down — a colleague lost the desktop they were working in. Shutting a desktop down is now offered only to the person whose desktop it is; an administrator who means it still terminates deliberately from the session list. The same unguarded End was reachable in the container viewer and is closed there too.',
          de: 'Beim Zuschauen bei einem fremden Desktop hat das rote „Beenden“ neben „Zurück“ dessen Sitzung heruntergefahren — ein Kollege verlor den Desktop, in dem er gerade arbeitete. Einen Desktop herunterfahren kann jetzt nur noch die Person, der er gehört; ein Administrator beendet eine Sitzung weiterhin bewusst über die Sitzungsliste. Dasselbe ungeschützte „Beenden“ gab es auch im Container-Viewer und ist dort ebenfalls zu.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'Watching is now genuinely view-only. The watched person’s clipboard no longer lands in the observer’s own, screenshots and desktop thumbnails of their screen are no longer stored on the observer’s machine, resizing the observer’s browser window no longer reflows their desktop, and an open monitoring tab no longer keeps their session artificially alive against the idle timeout.',
          de: 'Zuschauen heißt jetzt wirklich nur zuschauen. Die Zwischenablage der beobachteten Person landet nicht mehr in der des Beobachters, Screenshots und Vorschaubilder ihres Bildschirms werden nicht mehr auf dem Gerät des Beobachters gespeichert, das Verkleinern des Beobachter-Fensters verstellt nicht mehr ihre Bildschirmauflösung, und ein offener Überwachungs-Tab hält ihre Sitzung nicht mehr künstlich gegen die Leerlauf-Abschaltung am Leben.',
        },
      },
    ],
  },
  {
    version: '1.2.14',
    date: '2026-09-22',
    title: { en: 'Live Sessions retired in favour of Live Monitor', de: 'Live-Sitzungen zugunsten der Live-Überwachung entfernt' },
    changes: [
      {
        type: 'changed',
        text: {
          en: 'The "Live Sessions" page did the same job as Live Monitor, so it has been removed from the navigation. Any old link to it now opens the live monitor wall instead.',
          de: 'Die Seite „Live-Sitzungen“ machte dasselbe wie die Live-Überwachung und wurde daher aus der Navigation entfernt. Alte Links dorthin öffnen jetzt die Live-Überwachungswand.',
        },
      },
    ],
  },
  {
    version: '1.2.13',
    date: '2026-09-16',
    title: { en: 'Admin tools fold into one tile', de: 'Admin-Werkzeuge klappen in eine Kachel' },
    changes: [
      {
        type: 'changed',
        text: {
          en: 'On the launcher the admin tools now sit behind a single "Admin tools" tile that unfolds on click into the grouped, searchable set — so the launcher stays tidy until you need them.',
          de: 'Im Launcher liegen die Admin-Werkzeuge jetzt hinter einer einzigen Kachel „Admin-Werkzeuge“, die sich per Klick zur gruppierten, durchsuchbaren Übersicht aufklappt — so bleibt der Launcher aufgeräumt, bis du sie brauchst.',
        },
      },
    ],
  },
  {
    version: '1.2.12',
    date: '2026-09-16',
    title: { en: 'Admin tools, grouped and searchable', de: 'Admin-Werkzeuge, gruppiert und durchsuchbar' },
    changes: [
      {
        type: 'changed',
        text: {
          en: 'The admin tools were one long wall of every page. They are now grouped by area — Overview, Sessions, Access, Infrastructure and so on, exactly like the sidebar — with a search box on the launcher to jump straight to a tool. The Windows Start menu and the macOS admin menu show the same grouping.',
          de: 'Die Admin-Werkzeuge waren eine lange Wand aus allen Seiten. Sie sind jetzt nach Bereich gruppiert — Übersicht, Sitzungen, Zugriff, Infrastruktur und so weiter, genau wie die Seitenleiste — mit einem Suchfeld im Launcher, um direkt zu einem Werkzeug zu springen. Windows-Startmenü und macOS-Admin-Menü zeigen dieselbe Gruppierung.',
        },
      },
    ],
  },
  {
    version: '1.2.11',
    date: '2026-09-16',
    title: { en: 'Admin tools and favourites, easier to find', de: 'Admin-Werkzeuge und Favoriten, leichter zu finden' },
    changes: [
      {
        type: 'changed',
        text: {
          en: 'In the macOS desktop style the admin areas now open from a clearly labelled "Admin" menu in the menu bar, instead of a small icon that was easy to miss. And the favourite star on each workspace — in the macOS Launchpad and the Windows Start menu — is now always visible, not only on hover, so pinning a workspace is easy to find.',
          de: 'Im macOS-Desktop-Stil öffnen sich die Admin-Bereiche jetzt über ein klar beschriftetes „Admin“-Menü in der Menüleiste statt über ein leicht zu übersehendes kleines Symbol. Und der Favoriten-Stern an jedem Workspace — in der macOS-Launchpad und im Windows-Startmenü — ist jetzt dauerhaft sichtbar, nicht nur beim Drüberfahren, damit das Anheften leicht zu finden ist.',
        },
      },
    ],
  },
  {
    version: '1.2.10',
    date: '2026-09-15',
    title: { en: 'Admin tools in every desktop style', de: 'Admin-Werkzeuge in jedem Desktop-Stil' },
    changes: [
      {
        type: 'added',
        text: {
          en: 'The admin tools that already sat on the classic launcher now also appear in the Windows and macOS desktop styles — an "Admin tools" section in the Start menu, and an admin menu in the macOS menu bar. Both list exactly the admin areas your role can open, so there is a way through to Live monitoring, Users, Servers and the rest whichever desktop style you use.',
          de: 'Die Admin-Werkzeuge, die schon auf dem klassischen Launcher lagen, erscheinen jetzt auch im Windows- und macOS-Desktop-Stil — als Bereich „Admin-Werkzeuge“ im Startmenü und als Admin-Menü in der macOS-Menüleiste. Beide zeigen genau die Admin-Bereiche, die deine Rolle öffnen darf, sodass du in jedem Desktop-Stil zu Live-Überwachung, Nutzern, Servern und dem Rest kommst.',
        },
      },
    ],
  },
  {
    version: '1.2.9',
    date: '2026-09-15',
    title: { en: 'The desktop viewer no longer freezes', de: 'Der Desktop-Viewer friert nicht mehr ein' },
    changes: [
      {
        type: 'fixed',
        text: {
          en: 'A remote desktop could open with the picture showing but every tap, click and keystroke ignored — the whole viewer, toolbar and Back button included, frozen solid. A leftover screen lock left behind by a dialog that closed as the desktop opened was the cause; it is now cleared on every screen change and can no longer reach the viewer, so touch, pen, mouse and keyboard all work again.',
          de: 'Ein Remote-Desktop konnte sich öffnen, das Bild war da, aber jeder Tipp, Klick und Tastendruck wurde ignoriert — der ganze Viewer samt Werkzeugleiste und Zurück-Knopf eingefroren. Ursache war eine hängengebliebene Bildschirmsperre eines Dialogs, der sich beim Öffnen des Desktops schloss; sie wird jetzt bei jedem Seitenwechsel gelöst und erreicht den Viewer nicht mehr — Touch, Stift, Maus und Tastatur gehen wieder.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: '"Back to Workspaces" in the container desktop viewer now returns to the page you opened the desktop from and takes admins to their workstation instead of the plain launcher — the same behaviour the remote-desktop viewer already had.',
          de: '„Zurück zu Workspaces“ im Container-Desktop-Viewer führt jetzt zu der Seite zurück, von der du den Desktop geöffnet hast, und bringt Admins zur Workstation statt auf den schlichten Launcher — genau wie es der Remote-Desktop-Viewer schon konnte.',
        },
      },
    ],
  },
  {
    version: '1.2.8',
    date: '2026-09-15',
    title: { en: 'The desktop back arrow goes where you came from', de: 'Der Zur\u00fcck-Pfeil im Desktop f\u00fchrt dorthin zur\u00fcck, wo du warst' },
    changes: [
      {
        type: 'fixed',
        text: {
          en: 'The back arrow in the remote-desktop viewer no longer always drops you on the plain launcher — it now returns to the page you opened the desktop from (the workstation, the live monitor, wherever), and falls back to your home only when there is nowhere to go back to. It also always leaves the viewer now, including from the "couldn\u2019t connect" error screen.',
          de: 'Der Zur\u00fcck-Pfeil im Remote-Desktop-Viewer wirft dich nicht mehr immer auf den schlichten Launcher — er f\u00fchrt jetzt zur\u00fcck zu der Seite, von der du den Desktop ge\u00f6ffnet hast (Workstation, Live-\u00dcberwachung, wo auch immer), und geht nur zur Startseite, wenn es kein Zur\u00fcck gibt. Und er verl\u00e4sst den Viewer jetzt immer zuverl\u00e4ssig, auch vom \u201eVerbindung fehlgeschlagen\u201c-Bildschirm aus.',
        },
      },
    ],
  },
  {
    version: '1.2.7',
    date: '2026-09-14',
    title: { en: 'A new look for Asha', de: 'Ein neues Gesicht f\u00fcr Asha' },
    changes: [
      {
        type: 'changed',
        text: {
          en: 'Asha has a new logo and icon — a gold mark on anthracite: a monitor with a shield and container cube framed by server panels. It now appears everywhere the old emblem did: the sidebar, the sign-in screen, the browser tab and favicon, the installed-app and home-screen icon, and the link preview when Asha is shared.',
          de: 'Asha hat ein neues Logo und Icon — eine goldene Marke auf Anthrazit: ein Monitor mit Schild und Container-W\u00fcrfel, gerahmt von Server-Panels. Es erscheint jetzt \u00fcberall dort, wo das alte Emblem war: in der Seitenleiste, auf dem Anmeldebildschirm, im Browser-Tab und Favicon, als Symbol der installierten App und auf dem Startbildschirm sowie in der Link-Vorschau, wenn Asha geteilt wird.',
        },
      },
    ],
  },
  {
    version: '1.2.6',
    date: '2026-09-14',
    title: { en: 'Your admin tools, one click from the launcher', de: 'Deine Admin-Werkzeuge, ein Klick vom Launcher' },
    changes: [
      {
        type: 'added',
        text: {
          en: 'The workstation launcher now shows an Admin tools row with a tile for each admin area your role can open — Live monitoring, Users, Servers, and so on — each with its own icon and a click straight to the page. It reflects your permissions, so a limited admin sees only their tools and a regular user sees none. It is especially useful on the plain user portal, which has no sidebar.',
          de: 'Der Workstation-Launcher zeigt jetzt eine Zeile \u201eAdmin-Werkzeuge\u201c mit einer Kachel f\u00fcr jeden Admin-Bereich, den deine Rolle \u00f6ffnen darf — Live-\u00dcberwachung, Nutzer, Server und so weiter — jede mit eigenem Symbol und einem Klick direkt zur Seite. Sie richtet sich nach deinen Rechten: ein eingeschr\u00e4nkter Admin sieht nur seine Werkzeuge, ein normaler Nutzer keine. Besonders n\u00fctzlich im schlichten Nutzer-Portal, das keine Seitenleiste hat.',
        },
      },
    ],
  },
  {
    version: '1.2.5',
    date: '2026-09-14',
    title: { en: 'Take control from the live view, and notices that get out of the way', de: 'Steuern aus der Live-Ansicht, und Hinweise, die Platz machen' },
    changes: [
      {
        type: 'added',
        text: {
          en: 'While watching a desktop live, an administrator can now take shared control right from the viewer with a Take control button — no need to go back to the monitoring wall first.',
          de: 'W\u00e4hrend man einen Desktop live ansieht, kann ein Administrator jetzt direkt im Viewer mit einem Steuern-Knopf die Steuerung mit\u00fcbernehmen — man muss nicht mehr erst zur\u00fcck zur \u00dcberwachungs-Wand.',
        },
      },
      {
        type: 'changed',
        text: {
          en: 'The "an administrator is watching" and "is controlling" banners no longer sit across the top of your desktop the whole time. They show in full for a few seconds, then shrink on their own to a small indicator in the corner that you can reopen — so they keep you informed without covering your work.',
          de: 'Die Hinweise \u201eein Administrator sieht zu\u201c und \u201esteuert\u201c liegen nicht mehr die ganze Zeit oben \u00fcber deinem Desktop. Sie erscheinen ein paar Sekunden vollst\u00e4ndig und schrumpfen dann von selbst zu einem kleinen Symbol in der Ecke, das du wieder \u00f6ffnen kannst — sie halten dich informiert, ohne deine Arbeit zu verdecken.',
        },
      },
    ],
  },
  {
    version: '1.2.4',
    date: '2026-09-14',
    title: { en: 'You’ll now be told what changed', de: 'Du erf\u00e4hrst jetzt, was sich ge\u00e4ndert hat' },
    changes: [
      {
        type: 'added',
        text: {
          en: 'After every update you now see a short popup that names the new version and lists what changed — this note is the first one. It appears once per update and only for people who were already using Asha, never for a first-time visitor, and a quiet reload prompt still offers to pick the new version up right away.',
          de: 'Nach jeder Aktualisierung siehst du jetzt ein kurzes Fenster, das die neue Version nennt und auflistet, was sich ge\u00e4ndert hat — dieser Hinweis ist der erste davon. Es erscheint einmal je Aktualisierung und nur f\u00fcr alle, die Asha schon genutzt haben, nie f\u00fcr Erstbesucher, und ein dezenter Neu-laden-Hinweis bietet weiterhin an, die neue Version sofort zu \u00fcbernehmen.',
        },
      },
    ],
  },
  {
    version: '1.2.3',
    date: '2026-09-14',
    title: { en: 'Taking the wheel, when someone asks for help', de: 'Das Steuer \u00fcbernehmen, wenn jemand um Hilfe bittet' },
    changes: [
      {
        type: 'added',
        text: {
          en: 'From the live monitor an administrator can now take shared control of a remote desktop (RDP/VNC) to help \u2014 keyboard and mouse, like a remote-support tool. It is never silent: the person at the desktop sees who is controlling it and can end it at any moment, and every control session is recorded. An organisation chooses under Settings \u2192 General whether the user is asked to allow it first (the default) or is told as it starts.',
          de: 'Aus der Live-\u00dcberwachung kann ein Administrator jetzt einen entfernten Desktop (RDP/VNC) zur Hilfe mitsteuern \u2014 Tastatur und Maus, wie ein Fernwartungs-Werkzeug. Es ist nie unsichtbar: Wer am Desktop sitzt, sieht, wer steuert, und kann es jederzeit beenden, und jede Steuersitzung wird protokolliert. Eine Organisation w\u00e4hlt unter Einstellungen \u2192 Allgemein, ob der Nutzer erst um Erlaubnis gefragt wird (Vorgabe) oder beim Start benachrichtigt wird.',
        },
      },
    ],
  },
  {
    version: '1.2.2',
    date: '2026-09-10',
    title: { en: 'Told once, not on every session', de: 'Einmal gesagt, nicht in jeder Sitzung' },
    changes: [
      {
        type: 'added',
        text: {
          en: 'An organisation can choose how a user is told their session may be watched. The default is unchanged — a banner naming the observer, on every session. The new option is a one-time notice: the user accepts a disclosure once at sign-in, and after that the per-session banner is dropped for them. It is a real notice, not a hidden switch: a user who has not accepted still sees the banner, and every observation is recorded with the observer’s name and the time either way. Set it under Settings → General.',
          de: 'Eine Organisation kann wählen, wie ein Nutzer erfährt, dass seine Sitzung eingesehen werden kann. Die Vorgabe bleibt unverändert — ein Banner mit dem Namen des Beobachters, in jeder Sitzung. Neu ist ein einmaliger Hinweis: Der Nutzer bestätigt bei der Anmeldung einmal einen Hinweis, danach entfällt für ihn das Banner je Sitzung. Es ist ein echter Hinweis, kein verborgener Schalter: Wer nicht bestätigt hat, sieht das Banner weiterhin, und jede Beobachtung wird in beiden Fällen mit Name und Uhrzeit protokolliert. Einzustellen unter Einstellungen → Allgemein.',
        },
      },
    ],
  },
  {
    version: '1.2.1',
    date: '2026-09-08',
    title: { en: 'A keyboard layout belongs to the machine you are typing on', de: 'Eine Tastaturbelegung gehört zu der Maschine, auf der getippt wird' },
    changes: [
      {
        type: 'fixed',
        text: {
          en: 'A remote desktop could type something other than what was pressed, and no setting reached it. The layout the RDP bridge announced was one value for the whole installation, so it fitted at most the hosts that happened to share it — wrong in both directions, and the two earlier attempts at this only moved which hosts were wrong. Each server now carries the layout it is actually set up with, under Infrastructure → Servers.',
          de: 'Ein entfernter Desktop konnte etwas anderes schreiben als gedrückt wurde, und keine Einstellung kam dort an. Die Belegung, die die RDP-Brücke ankündigte, war ein Wert für die ganze Installation und passte höchstens zu den Hosts, die ihn zufällig teilten — falsch in beide Richtungen, und die zwei früheren Anläufe verschoben nur, welche Hosts falsch lagen. Jeder Server trägt jetzt die Belegung, mit der er wirklich eingerichtet ist, unter Infrastruktur → Server.',
        },
      },
      {
        type: 'added',
        text: {
          en: 'The viewer’s control panel can overrule that layout for the session in front of you. It describes the REMOTE desktop, not the keyboard you are typing on — the browser already sends the character a key produced, so your own keyboard is accounted for before anything leaves it. Use it when a desktop mistypes: the correction takes one click and reconnects, instead of waiting for an administrator.',
          de: 'Im Bedienfeld des Viewers lässt sich diese Belegung für die Sitzung vor Ihnen überstimmen. Sie beschreibt den ENTFERNTEN Desktop, nicht die Tastatur, auf der Sie tippen — der Browser schickt bereits das Zeichen, das eine Taste erzeugt hat, Ihre eigene Tastatur ist also schon berücksichtigt. Zu benutzen, wenn ein Desktop falsch schreibt: die Korrektur kostet einen Klick und verbindet neu, statt auf einen Administrator zu warten.',
        },
      },
    ],
  },
  {
    version: '1.2.0',
    date: '2026-09-08',
    title: { en: 'Seeing what is happening, and being seen doing it', de: 'Sehen, was läuft — und dabei gesehen werden' },
    changes: [
      {
        type: 'added',
        text: {
          en: 'A live wall under Sessions → Live monitoring: one tile per running desktop with a current picture of the screen, the title of the window in front and the app it belongs to, next to the user, workspace, uptime and load. The picture is taken inside the container, only while an administrator is actually looking, and it is never stored — it expires on its own after thirty seconds.',
          de: 'Eine Live-Wand unter Sitzungen → Live-Überwachung: eine Kachel je laufendem Desktop mit einem aktuellen Bild des Schirms, dem Titel des Fensters im Vordergrund und der zugehörigen Anwendung, dazu Nutzer, Arbeitsplatz, Laufzeit und Auslastung. Das Bild entsteht im Container, nur solange ein Administrator wirklich hinsieht, und wird nirgends gespeichert — es verfällt nach dreißig Sekunden von selbst.',
        },
      },
      {
        type: 'added',
        text: {
          en: 'Watching a desktop live no longer disturbs the person at it. Until now a second viewer opened a second login: on a Windows server that moves the running session onto the observer and throws the user out. An observer now joins the connection that is already there, read-only. A container desktop is watched through the picture its own agent takes inside it, a little over one frame a second — a connection with no keyboard or mouse channel at all, so "view only" is what the connection is rather than a setting in the browser.',
          de: 'Einem Desktop live zuzusehen stört den Menschen davor nicht mehr. Bisher öffnete ein zweiter Zuschauer eine zweite Anmeldung — auf einem Windows-Server hängt das die laufende Sitzung auf den Beobachter um und wirft den Nutzer raus. Ein Beobachter tritt jetzt der bestehenden Verbindung bei, nur lesend. Einen Container-Desktop sieht man über das Bild an, das sein eigener Agent im Container aufnimmt, gut ein Bild pro Sekunde — eine Verbindung ganz ohne Kanal für Tastatur und Maus. „Nur ansehen" ist damit nicht eine Einstellung im Browser, sondern das, was diese Verbindung ist.',
        },
      },
      {
        type: 'added',
        text: {
          en: 'Nobody is watched in silence. Whoever is at the desktop sees a strip naming the administrator watching and since when, for as long as it lasts; it cannot be closed away. Every observation is written to the audit log with who watched whom, and observing needs its own permission — reading a session list and watching somebody work are no longer the same right.',
          de: 'Niemand wird heimlich beobachtet. Wer am Desktop sitzt, sieht einen Streifen mit dem Namen des zusehenden Administrators und seit wann — so lange es dauert, und er lässt sich nicht wegklicken. Jede Beobachtung steht mit Beobachter und Beobachtetem im Prüfprotokoll, und Zusehen braucht ein eigenes Recht: eine Sitzungsliste lesen und jemandem bei der Arbeit zusehen sind nicht länger dasselbe.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'A desktop stream was granted on organisation membership alone. Anyone signed in who knew a session id could open the desktop of a colleague — and send keystrokes to it, because view-only was a switch in the browser that the server never checked. Both are now decided on the server, per session.',
          de: 'Ein Desktop-Stream wurde allein an der Zugehörigkeit zur Organisation freigegeben. Wer angemeldet war und eine Sitzungskennung kannte, konnte den Desktop einer Kollegin öffnen — und hineintippen, denn „nur ansehen" war ein Schalter im Browser, den der Server nie geprüft hat. Beides entscheidet jetzt der Server, je Sitzung.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'The realtime connection accepted the organisation it was told to join without checking it. It now takes that from the signed token instead, so nobody can listen in on another organisation.',
          de: 'Die Echtzeitverbindung übernahm die Organisation, die man ihr nannte, ungeprüft. Sie liest sie jetzt aus dem signierten Token, damit niemand in einer fremden Organisation mithören kann.',
        },
      },
    ],
  },
  {
    version: '1.1.37',
    date: '2026-09-08',
    title: { en: 'Keys that arrive, desktops that keep up', de: 'Tasten kommen an, Desktops halten mit' },
    changes: [
      {
        type: 'fixed',
        text: {
          en: 'On a German keyboard the whole AltGr row reached no desktop at all — @ \\ | { } [ ] ~ €, which is most of what an address or a line of code needs. The browser keeps AltGr to itself now and lets the remote work out which keys it needs for the character; typed plainly those characters always arrived, which is why the fault survived so long.',
          de: 'Auf einer deutschen Tastatur kam die gesamte AltGr-Reihe in keinem Desktop an — @ \\ | { } [ ] ~ €, also fast alles, was eine Adresse oder eine Zeile Code braucht. Der Browser behält AltGr jetzt für sich und überlässt der Gegenseite, welche Tasten sie für das Zeichen drückt; ohne AltGr getippt kamen dieselben Zeichen immer an, weshalb der Fehler so lange überlebt hat.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'Enter and Backspace were sent twice from a hardware keyboard: two line breaks per press, two messages in a chat window, two submits in a form. The on-screen keyboard added for phones was asking the wrong question about which keys had already been sent.',
          de: 'Enter und Rücktaste gingen von einer echten Tastatur doppelt raus: zwei Zeilenumbrüche pro Druck, zwei Nachrichten im Chat, zwei Absenden im Formular. Die für Handys ergänzte Bildschirmtastatur hatte die falsche Frage gestellt, welche Tasten bereits gesendet waren.',
        },
      },
      {
        type: 'changed',
        text: {
          en: 'Remote desktops feel smoother. The stream is compressed on the way to the browser — measured on a real session, a quarter of it was encoding padding — and the server no longer queues up frames the connection cannot carry, so a large repaint no longer pushes seconds of stale picture in front of what you just typed.',
          de: 'Entfernte Desktops laufen flüssiger. Der Bildstrom wird auf dem Weg zum Browser komprimiert — an einer echten Sitzung gemessen war ein Viertel davon reine Kodier-Auffüllung — und der Server staut keine Bilder mehr auf, die die Verbindung nicht tragen kann. Ein großer Neuaufbau schiebt damit keine Sekunden altes Bild mehr vor das, was Sie gerade getippt haben.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'A container desktop left open for more than two minutes could not be reopened, and the button that was supposed to lead back into it produced a blank page. Both came from the same session ticket: it was issued once at launch and never renewed, and the address it pointed at was one only the server itself could reach.',
          de: 'Ein Container-Desktop, der länger als zwei Minuten offen stand, ließ sich nicht wieder öffnen, und die Schaltfläche zurück hinein führte auf eine leere Seite. Beides ging auf dieselbe Sitzungskarte zurück: sie wurde einmal beim Start ausgestellt und nie erneuert, und sie verwies auf eine Adresse, die nur der Server selbst erreichen konnte.',
        },
      },
      {
        type: 'changed',
        text: {
          en: 'Windows desktops no longer stream their own animations. Translucency, dragging a window with its full contents and animated menus look the same on a screen standing still, and each of them turned every interaction into a stream of repaints. The keyboard layout of the remote machine is also passed on now, so accented characters land where they belong.',
          de: 'Windows-Desktops übertragen ihre Animationen nicht mehr mit. Transparenz, Fenster mit vollem Inhalt ziehen und animierte Menüs sehen am stehenden Bild gleich aus und machten aus jeder Interaktion einen Strom von Neuzeichnungen. Außerdem wird die Tastaturbelegung der Gegenstelle jetzt mitgegeben, damit Sonderzeichen dort landen, wo sie hingehören.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'Security updates across the dependency tree: 35 known advisories down to one, which needs a framework upgrade and is deliberately held back.',
          de: 'Sicherheitsaktualisierungen im gesamten Abhängigkeitsbaum: von 35 bekannten Meldungen auf eine, die einen Framework-Wechsel erfordert und bewusst zurückgestellt ist.',
        },
      },
    ],
  },
  {
    version: '1.1.36',
    date: '2026-09-07',
    title: { en: 'Asha on a phone', de: 'Asha auf dem Handy' },
    changes: [
      {
        type: 'added',
        text: {
          en: 'The remote-desktop viewer now accepts touch. Tap to click, hold for a right click, drag to drag, and use two fingers to zoom into a desktop that would otherwise be too small to read, or to scroll. Until now the viewer listened for a real mouse only, so on a phone a desktop could be watched but not used.',
          de: 'Der Desktop-Viewer nimmt jetzt Berührungen an. Tippen ist ein Klick, Halten ein Rechtsklick, Ziehen zieht, und mit zwei Fingern zoomen Sie in einen sonst unlesbar kleinen Desktop hinein oder scrollen. Bisher lauschte der Viewer nur auf eine echte Maus — auf dem Handy ließ sich ein Desktop ansehen, aber nicht bedienen.',
        },
      },
      {
        type: 'added',
        text: {
          en: 'A keyboard button opens the phone’s keyboard over the desktop, with a bar for the keys phones do not have: Esc, Tab, the arrows, Del and sticky Ctrl / Alt / Shift / Win, so Ctrl+C is two taps. Ctrl+Alt+Del is there too. The keyboard sliding in no longer resizes the remote desktop to the strip of screen left above it.',
          de: 'Eine Tastatur-Schaltfläche öffnet die Handy-Tastatur über dem Desktop, mit einer Leiste für die Tasten, die Handys nicht haben: Esc, Tab, Pfeile, Entf und feststellbares Strg / Alt / Umschalt / Win — Strg+C sind damit zwei Tipper. Strg+Alt+Entf ist ebenfalls dabei. Die aufklappende Tastatur verkleinert den entfernten Desktop nicht mehr auf den Streifen, der über ihr übrig bleibt.',
        },
      },
      {
        type: 'changed',
        text: {
          en: 'On a phone the portal always opens as the classic launcher. The Windows and macOS desktop styles assume a pointer and about a thousand pixels of width — icons dragged across a grid, a taskbar and floating windows do not survive a six-inch screen. Your chosen style is untouched and still applies on a computer.',
          de: 'Auf dem Handy öffnet das Portal immer den klassischen Launcher. Die Desktop-Stile Windows und macOS setzen einen Mauszeiger und rund tausend Pixel Breite voraus — über ein Raster gezogene Symbole, eine Taskleiste und schwebende Fenster überstehen kein Sechs-Zoll-Display. Ihre gewählte Darstellung bleibt unverändert und gilt am Computer weiter.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'Two labels in the viewer were hard-coded in German whatever language you had chosen: the “view only” badge and the button that ends a session.',
          de: 'Zwei Beschriftungen im Viewer waren unabhängig von der gewählten Sprache fest auf Deutsch: die Markierung „Nur ansehen“ und die Schaltfläche zum Beenden einer Sitzung.',
        },
      },
    ],
  },
  {
    version: '1.1.35',
    date: '2026-09-02',
    title: { en: 'Pause keeps the session', de: 'Pausieren behält die Sitzung' },
    changes: [
      {
        type: 'fixed',
        text: {
          en: 'A paused session is no longer shut down for being idle. Idleness is measured from the viewer\u2019s heartbeat, and a paused desktop has no viewer by definition \u2014 so it was torn down as \u201cidle\u201d as soon as the workspace\u2019s idle timeout elapsed, destroying exactly the state you paused to keep. Paused sessions are now governed only by the separate maximum-pause limit, as intended.',
          de: 'Eine pausierte Sitzung wird nicht mehr wegen Untätigkeit beendet. Untätigkeit wird am Lebenszeichen des Viewers gemessen, und ein pausierter Desktop hat per Definition keinen \u2014 er wurde daher als „untätig“ abgeräumt, sobald das Untätigkeits-Zeitlimit des Workspace ablief, und zerstörte genau den Zustand, den Sie mit dem Pausieren erhalten wollten. Für pausierte Sitzungen gilt jetzt nur noch das separate Maximum für die Pausendauer, wie vorgesehen.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'On a deployment with more than one agent per zone, every launch started a container on every agent. Only one was ever tracked; the rest ran unnoticed until the host was rebuilt, and the scheduler\u2019s view of free capacity was correspondingly wrong. A launch is now sent to the one agent it was scheduled on.',
          de: 'Bei mehr als einem Agenten pro Zone startete jeder Start einen Container auf jedem Agenten. Nur einer wurde je erfasst; die übrigen liefen unbemerkt weiter, bis der Host neu aufgesetzt wurde, und die Kapazitätsrechnung des Schedulers war entsprechend falsch. Ein Start geht jetzt an genau den Agenten, für den er eingeplant wurde.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'Three permissions could be ticked on a role but never took effect, so SCIM token management, remote apps and scheduled maintenance stayed reachable by system administrators alone. All three work now: SCIM tokens sit with the other identity-provider rights, remote apps with workspace editing, and maintenance has the entry it was missing.',
          de: 'Drei Berechtigungen ließen sich an einer Rolle anhaken, wirkten aber nie \u2014 SCIM-Token-Verwaltung, Remote-Apps und geplante Wartung blieben allein für System-Administratoren erreichbar. Alle drei funktionieren jetzt: SCIM-Token liegen bei den übrigen Identity-Provider-Rechten, Remote-Apps beim Bearbeiten von Workspaces, und der Wartung fehlte schlicht ihr Eintrag.',
        },
      },
    ],
  },
  {
    version: '1.1.34',
    date: '2026-09-01',
    title: { en: 'Take one desktop away from one person', de: 'Einer Person einen Desktop wegnehmen' },
    changes: [
      {
        type: 'added',
        text: {
          en: 'You can now switch a desktop off for a single person even when a group gives it to them. Previously that switch was greyed out and the only advice was to remove them from the group — impossible when the group is “All Users” — or to take the group off the desktop, which changes it for everybody. The row tells you where the access would have come from, so an off switch is never unexplained, and switching it back on hands the person back to their group.',
          de: 'Sie können einen Desktop jetzt für eine einzelne Person abschalten, auch wenn eine Gruppe ihn ihr gibt. Bisher war dieser Schalter ausgegraut, und der einzige Rat lautete, die Person aus der Gruppe zu nehmen — bei „All Users“ unmöglich — oder die Gruppe vom Desktop zu lösen, was ihn für alle ändert. Die Zeile nennt jetzt, woher der Zugriff gekommen wäre, damit ein abgeschalteter Schalter nie unerklärt bleibt; beim Wiedereinschalten gilt wieder die Gruppe.',
        },
      },
      {
        type: 'changed',
        text: {
          en: 'A person switched off this way loses the desktop everywhere, not just from their list: the check that decides what you see and the check that decides what you may start are now one and the same. Saving a workspace in the older edit dialog also no longer clears these exceptions.',
          de: 'Wer so abgeschaltet wird, verliert den Desktop überall — nicht nur aus der Liste: Die Prüfung, was jemand sieht, und die Prüfung, was jemand starten darf, sind jetzt dieselbe. Das Speichern eines Workspace im älteren Bearbeiten-Dialog löscht diese Ausnahmen zudem nicht mehr.',
        },
      },
    ],
  },
  {
    version: '1.1.33',
    date: '2026-08-31',
    title: { en: 'One-click assignments, and End really ends', de: 'Zuweisungen mit einem Klick, und Beenden beendet wirklich' },
    changes: [
      {
        type: 'added',
        text: {
          en: 'A new Assignments screen under Access answers "who may open what" from either side: pick a person and switch on the desktops, services and containers they should have, or pick one and see who holds it. Both sides are searchable and filterable by kind, and each switch saves the moment you flip it — no form, no Save button. It is also reachable straight from a person\u2019s row menu and from a workspace card.',
          de: 'Ein neuer Bereich „Zuweisungen" unter Zugriff beantwortet „wer darf was öffnen" von beiden Seiten: Person auswählen und die Desktops, Dienste und Container einschalten, die sie haben soll — oder umgekehrt sehen, wer einen bestimmten Desktop hat. Beide Seiten sind durchsuchbar und nach Art filterbar, und jeder Schalter speichert sofort beim Umlegen — kein Formular, kein Speichern-Knopf. Erreichbar auch direkt aus dem Zeilenmenü einer Person und von einer Workspace-Kachel.',
        },
      },
      {
        type: 'added',
        text: {
          en: 'Where access comes from is now visible: a desktop someone has through a group names that group, and says so instead of offering a switch that could not remove it anyway.',
          de: 'Woher ein Zugriff stammt, ist jetzt sichtbar: Ein Desktop, den jemand über eine Gruppe hat, nennt diese Gruppe — statt einen Schalter anzubieten, der ihn ohnehin nicht entfernen könnte.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'Ending a session works again. The confirmation dialog was rendering behind the full-screen viewer, so pressing End opened a prompt nobody could see: the session was never ended, and the invisible dialog also froze the viewer, which is why Back stopped returning to the workspace list.',
          de: 'Das Beenden einer Sitzung funktioniert wieder. Der Bestätigungsdialog wurde hinter dem Vollbild-Viewer gezeichnet — „Beenden" öffnete also eine Abfrage, die niemand sehen konnte: Die Sitzung wurde nie beendet, und der unsichtbare Dialog blockierte zusätzlich den Viewer, weshalb auch „Zurück" nicht mehr zur Workspace-Liste führte.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'A session that failed to start is no longer quietly still connectable, and now stays listed in the portal so you can end it. Previously it could keep streaming while its status already said Error.',
          de: 'Eine Sitzung, deren Start fehlgeschlagen ist, bleibt nicht mehr stillschweigend verbindbar und wird jetzt im Portal weiter angezeigt, damit man sie beenden kann. Vorher konnte sie weiterlaufen, obwohl ihr Status bereits „Fehler" lautete.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'Buttons that talk to the server no longer hang forever when it cannot be reached. A request now gives up after a short wait and tells you what went wrong, instead of leaving the button disabled with nothing happening.',
          de: 'Schaltflächen, die mit dem Server sprechen, hängen nicht mehr endlos, wenn er nicht erreichbar ist. Eine Anfrage bricht jetzt nach kurzer Zeit ab und meldet den Fehler, statt die Schaltfläche deaktiviert und ohne Reaktion zurückzulassen.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'Demo accounts: two people signing up at the same moment can no longer leave a broken half-created account behind or hit an error, and a time-boxed demo no longer had its time budget quietly refilled every minute — which made the limit meaningless.',
          de: 'Demo-Konten: Zwei gleichzeitige Anmeldungen hinterlassen kein halb angelegtes, defektes Konto mehr und laufen nicht in einen Fehler; und ein befristetes Demo bekam sein Zeitbudget nicht länger jede Minute stillschweigend wieder aufgefüllt — was die Begrenzung wirkungslos machte.',
        },
      },
      {
        type: 'changed',
        text: {
          en: 'Administrators now need a confirmed authenticator app before they can sign in as another user. Impersonation is the one action that hands over someone else\u2019s session, so it is the one that asks for a second factor.',
          de: 'Administratorinnen und Administratoren brauchen jetzt eine bestätigte Authenticator-App, bevor sie sich als anderer Nutzer anmelden können. Das Übernehmen einer fremden Identität ist die eine Aktion, die eine fremde Sitzung aushändigt — also die eine, die einen zweiten Faktor verlangt.',
        },
      },
      {
        type: 'changed',
        text: {
          en: 'Uploads are capped per purpose rather than globally: only bug reports and feedback may carry a screenshot-sized payload, everything else is limited to a small request. Persian screens also read correctly right-to-left in more places.',
          de: 'Uploads sind jetzt zweckgebunden begrenzt statt global: Nur Fehlerberichte und Feedback dürfen ein Bild in Screenshot-Größe mitführen, alles andere ist auf kleine Anfragen beschränkt. Persische Ansichten laufen zudem an mehr Stellen korrekt von rechts nach links.',
        },
      },
    ],
  },
  {
    version: '1.1.32',
    date: '2026-07-23',
    title: { en: 'Sign-up requests, access fixes and one language', de: 'Zugangsanfragen, Zugriffs-Fixes und eine Sprache' },
    changes: [
      {
        type: 'added',
        text: {
          en: 'Visitors can request a demo or test account from the login screen. Nothing is created until an administrator approves it under Access → Access requests, where each request can be given a time limit and a group on approval. The feature stays off until you switch it on.',
          de: 'Besucher können über die Anmeldeseite ein Demo- oder Testkonto anfragen. Es entsteht nichts, bevor eine Administratorin oder ein Administrator unter Zugriff → Zugangsanfragen freigibt — dort lässt sich pro Anfrage eine Befristung und eine Gruppe vergeben. Die Funktion bleibt aus, bis Sie sie einschalten.',
        },
      },
      {
        type: 'added',
        text: {
          en: 'A guided Windows installer sets Asha up on a Windows host, with a written walkthrough alongside it.',
          de: 'Ein geführter Windows-Installer richtet Asha auf einem Windows-Host ein, samt schriftlicher Anleitung.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'Assigning a workspace to a person now actually shows it to them. New accounts joined no group, and permissions come only from groups, so they signed in to an empty app and even a directly assigned workspace stayed invisible.',
          de: 'Wird eine Person einem Arbeitsbereich zugewiesen, sieht sie ihn jetzt auch. Neue Konten landeten in keiner Gruppe, und Rechte kommen ausschließlich über Gruppen — die App blieb leer, und selbst ein direkt zugewiesener Arbeitsbereich war unsichtbar.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'A workspace can no longer be launched by anyone who knows its id, and the catalogue no longer hands its full contents — including who each workspace is assigned to — to every signed-in user.',
          de: 'Ein Arbeitsbereich lässt sich nicht mehr allein durch Kenntnis seiner ID starten, und der Katalog gibt seinen vollständigen Inhalt — samt Zuweisungen — nicht mehr an jede angemeldete Person heraus.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'Signing out clears the cached view of your data, so the next person to sign in on a shared browser no longer sees the previous account’s users, sessions and activity.',
          de: 'Beim Abmelden wird die zwischengespeicherte Ansicht geleert — wer sich danach an einem geteilten Browser anmeldet, sieht nicht mehr Nutzer, Sitzungen und Aktivitäten des vorigen Kontos.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'Long dialogs scroll instead of running off the top and bottom of the window. The New workspace form was unusable below the fold; every dialog in the app was affected.',
          de: 'Lange Dialoge lassen sich scrollen, statt oben und unten aus dem Fenster zu laufen. Das Formular „Neuer Arbeitsbereich“ war unterhalb des sichtbaren Bereichs nicht bedienbar; betroffen war jeder Dialog der App.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'The interface no longer mixes languages. Parts of the session viewer and the whole Servers page were written in a fixed language and ignored your choice.',
          de: 'Die Oberfläche mischt keine Sprachen mehr. Teile des Sitzungs-Viewers und die gesamte Server-Seite waren fest in einer Sprache verdrahtet und ignorierten Ihre Auswahl.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'A time budget now ends every one of that person’s sessions when it runs out, not just the one that happened to use up the last minute.',
          de: 'Ist ein Zeitbudget aufgebraucht, werden jetzt alle Sitzungen der betreffenden Person beendet — nicht nur jene, die zufällig die letzte Minute verbraucht hat.',
        },
      },
      {
        type: 'changed',
        text: {
          en: 'Hardening: keys and tokens stop working once the account behind them is disabled, group membership can no longer hand out permissions the granter lacks, a host agent can only act on its own organisation, disabling a directory provider stops logins through it, and the server refuses to start on the example secrets published in the repository.',
          de: 'Härtung: Schlüssel und Token verlieren ihre Wirkung, sobald das dahinterliegende Konto deaktiviert wird; über Gruppen lassen sich keine Rechte mehr vergeben, die man selbst nicht hat; ein Host-Agent kann nur noch in seiner eigenen Organisation wirken; ein abgeschalteter Verzeichnisdienst erlaubt keine Anmeldung mehr; und der Server startet nicht mehr mit den im Repository veröffentlichten Beispiel-Geheimnissen.',
        },
      },
      {
        type: 'changed',
        text: {
          en: 'Upgrades run versioned database migrations instead of force-syncing the schema on every start, so an update can no longer quietly drop data. Existing installations are adopted automatically on the next start.',
          de: 'Aktualisierungen führen versionierte Datenbank-Migrationen aus, statt das Schema bei jedem Start zu erzwingen — ein Update kann so keine Daten mehr stillschweigend verwerfen. Bestehende Installationen werden beim nächsten Start automatisch übernommen.',
        },
      },
    ],
  },
  {
    version: '1.1.31',
    date: '2026-07-06',
    title: { en: 'User profile', de: 'Benutzerprofil' },
    changes: [
      {
        type: 'added',
        text: {
          en: 'A full self-service profile, opened from the desktop menu bar or Start menu: upload a photo, change your display name, e-mail and language, change your password, and manage two-factor authentication. A Plan & usage tab shows your tariff, remaining time and what your plan allows.',
          de: 'Ein vollständiges Selbstbedienungs-Profil, aufrufbar über die Desktop-Menüleiste oder das Startmenü: Foto hochladen, Anzeigename, E-Mail und Sprache ändern, Passwort ändern und Zwei-Faktor-Authentifizierung verwalten. Ein Tab „Tarif & Nutzung" zeigt deinen Tarif, die Restzeit und was dein Plan erlaubt.',
        },
      },
      {
        type: 'changed',
        text: {
          en: 'The desktop top-bar user area is now larger and clickable, showing your name and photo.',
          de: 'Der Nutzerbereich in der Desktop-Leiste ist jetzt größer und anklickbar und zeigt deinen Namen und dein Foto.',
        },
      },
    ],
  },
  {
    version: '1.1.30',
    date: '2026-07-06',
    title: { en: '10-minute demo accounts', de: '10-Minuten-Demokonten' },
    changes: [
      {
        type: 'added',
        text: {
          en: 'A "Start 10-minute test" button on the login page mints an instant, isolated demo workspace. Each demo is one-shot — allowed only once per e-mail and once per device (best-effort browser fingerprint, backed by IP recording); a repeat attempt is rejected and logged. The demo user only sees the workspaces flagged for demo, is time-boxed by a 10-minute tariff, and is pruned automatically when it expires.',
          de: 'Ein Knopf „10-Minuten-Test starten" auf der Anmeldeseite erzeugt sofort einen isolierten Demo-Workspace. Jede Demo ist einmalig — nur einmal pro E-Mail und pro Gerät erlaubt (bestmöglicher Browser-Fingerabdruck, ergänzt durch IP-Aufzeichnung); ein wiederholter Versuch wird abgelehnt und protokolliert. Der Demo-Benutzer sieht nur die als Demo markierten Workspaces, ist durch einen 10-Minuten-Tarif zeitlich begrenzt und wird nach Ablauf automatisch entfernt.',
        },
      },
      {
        type: 'added',
        text: {
          en: 'Security events (like demo abuse attempts) are now written to both the audit trail and a structured log stream that the Fluent Bit forwarder ships to your SIEM.',
          de: 'Sicherheitsereignisse (z. B. Demo-Missbrauchsversuche) werden jetzt sowohl in das Audit-Protokoll als auch in einen strukturierten Log-Stream geschrieben, den der Fluent-Bit-Forwarder an Ihr SIEM weiterleitet.',
        },
      },
    ],
  },
  {
    version: '1.1.29',
    date: '2026-07-06',
    title: { en: 'Tariff management console', de: 'Tarif-Verwaltungskonsole' },
    changes: [
      {
        type: 'added',
        text: {
          en: 'A Settings → Tariffs admin page to create, edit and delete time plans, mark one as the organization default, and assign a plan to an individual user or a group. The default plan now backs an org-wide assignment so it actually applies to everyone without a more specific plan.',
          de: 'Eine Admin-Seite unter Einstellungen → Tarife zum Erstellen, Bearbeiten und Löschen von Zeit-Tarifen, zum Festlegen eines Organisations-Standards und zum Zuweisen eines Tarifs an einen einzelnen Benutzer oder eine Gruppe. Der Standard-Tarif hinterlegt jetzt eine organisationsweite Zuweisung, sodass er tatsächlich für alle ohne spezifischeren Tarif gilt.',
        },
      },
    ],
  },
  {
    version: '1.1.28',
    date: '2026-07-05',
    title: { en: 'Time-based tariffs', de: 'Zeitbasierte Tarife' },
    changes: [
      {
        type: 'added',
        text: {
          en: 'Time plans (per-minute, per-hour or monthly) that meter and limit usage — not billing. A tariff gives a user a time budget plus caps (max session length, max concurrent sessions); it can be set as the org default or assigned to a group or individual user. Launching is refused when the budget is exhausted, session duration is capped to what is left (weighted by a per-workspace cost factor), the reaper meters usage down while sessions run, and budgets renew each period. The taskbar/menu bar now shows your remaining time.',
          de: 'Zeit-Tarife (pro Minute, pro Stunde oder monatlich), die die Nutzung messen und begrenzen — keine Abrechnung. Ein Tarif gibt einem Benutzer ein Zeit-Budget plus Obergrenzen (max. Sitzungsdauer, max. gleichzeitige Sitzungen); er kann als Organisations-Standard gesetzt oder einer Gruppe bzw. einem einzelnen Benutzer zugewiesen werden. Ein Start wird verweigert, wenn das Budget aufgebraucht ist, die Sitzungsdauer wird auf die Restzeit begrenzt (gewichtet mit einem Workspace-Kostenfaktor), der Reaper zählt die Nutzung während laufender Sitzungen herunter, und Budgets erneuern sich pro Periode. Taskleiste/Menüleiste zeigen jetzt deine Restzeit.',
        },
      },
    ],
  },
  {
    version: '1.1.27',
    date: '2026-07-05',
    title: { en: 'Strict user isolation', de: 'Strikte Benutzer-Isolation' },
    changes: [
      {
        type: 'changed',
        text: {
          en: 'End users are now isolated by default: a normal user only sees the workspaces and server-backed services explicitly assigned to them (directly or via a group) — no longer the whole catalog. Admins can revert to the open model via the org setting "isolation.denyByDefault". The portal also fetches only your own sessions from a new server-enforced endpoint, instead of filtering a full list client-side.',
          de: 'Endbenutzer sind jetzt standardmäßig isoliert: Ein normaler Benutzer sieht nur die Workspaces und server-basierten Dienste, die ihm ausdrücklich (direkt oder über eine Gruppe) zugewiesen sind — nicht mehr den gesamten Katalog. Admins können über die Organisations-Einstellung „isolation.denyByDefault" zum offenen Modell zurückkehren. Das Portal lädt zudem nur noch die eigenen Sitzungen über einen serverseitig erzwungenen Endpunkt, statt eine vollständige Liste clientseitig zu filtern.',
        },
      },
    ],
  },
  {
    version: '1.1.26',
    date: '2026-07-04',
    title: { en: 'Arrange desktop icons freely', de: 'Desktop-Symbole frei anordnen' },
    changes: [
      {
        type: 'added',
        text: {
          en: 'On the Windows desktop you can now drag your pinned workspace icons anywhere on the desktop — they snap to a tidy grid, stay within view, and their positions are remembered per browser. Unmoved icons still flow into the top-start column automatically.',
          de: 'Auf dem Windows-Desktop kannst du deine angehefteten Workspace-Symbole jetzt überall auf dem Desktop platzieren — sie rasten an einem sauberen Raster ein, bleiben im sichtbaren Bereich und ihre Positionen werden pro Browser gespeichert. Nicht verschobene Symbole ordnen sich weiterhin automatisch in der Startspalte an.',
        },
      },
    ],
  },
  {
    version: '1.1.25',
    date: '2026-07-04',
    title: { en: 'Smooth theme & session animations', de: 'Sanfte Design- & Sitzungs-Animationen' },
    changes: [
      {
        type: 'added',
        text: {
          en: 'Switching light/dark theme now sweeps the new theme across the screen as a circle expanding from where you clicked (View Transitions). Opening or resuming a session plays a frosted overlay with the app icon springing up under a gold pulse while the viewer loads behind it. Both respect "reduce motion" and fall back to an instant switch where unsupported.',
          de: 'Der Wechsel zwischen hellem/dunklem Design breitet das neue Design jetzt als Kreis vom Klickpunkt über den Bildschirm aus (View Transitions). Beim Öffnen oder Fortsetzen einer Sitzung erscheint ein Milchglas-Overlay, bei dem das App-Symbol unter einem Gold-Puls aufspringt, während der Viewer dahinter lädt. Beides berücksichtigt „Bewegung reduzieren" und wechselt sonst sofort.',
        },
      },
    ],
  },
  {
    version: '1.1.24',
    date: '2026-07-04',
    title: { en: 'One-click updates', de: 'Ein-Klick-Updates' },
    changes: [
      {
        type: 'added',
        text: {
          en: 'Developer → Updates now has an "Update now" button. Click it and Asha runs the platform update through its stages — fetching the release, building images, migrating the database and restarting services — with a live progress bar and a per-stage checklist, then offers a reload to load the new version.',
          de: 'Developer → Updates hat jetzt eine Schaltfläche „Jetzt aktualisieren". Ein Klick führt das Plattform-Update durch alle Phasen aus — Release laden, Images bauen, Datenbank migrieren und Dienste neu starten — mit Live-Fortschrittsbalken und einer Phasen-Checkliste, danach kann die App neu geladen werden.',
        },
      },
    ],
  },
  {
    version: '1.1.23',
    date: '2026-07-04',
    title: { en: 'Choose your desktop style', de: 'Wähle deinen Desktop-Stil' },
    changes: [
      {
        type: 'added',
        text: {
          en: 'The launcher personalization panel (the wallpaper button) now lets you switch the whole desktop between three styles — Windows, macOS and Classic — plus a light/dark theme toggle, alongside the wallpaper picker. Your choice is remembered per browser.',
          de: 'Das Personalisierungs-Panel des Launchers (die Hintergrund-Schaltfläche) lässt dich jetzt den gesamten Desktop zwischen drei Stilen umschalten — Windows, macOS und Klassisch — plus einen Hell-/Dunkel-Umschalter, neben der Hintergrundauswahl. Deine Wahl wird pro Browser gespeichert.',
        },
      },
    ],
  },
  {
    version: '1.1.22',
    date: '2026-07-04',
    title: { en: 'Windows-style desktop', de: 'Desktop im Windows-Stil' },
    changes: [
      {
        type: 'changed',
        text: {
          en: 'The end-user portal is now a Windows-12-style desktop: a floating glass taskbar with a Start button, pinned + running workspaces (with a running underline) and a system tray with a live clock; a Start menu (⌘K) with search, a Pinned grid and a Recommended row of your open sessions; and open sessions as windows with Windows caption buttons (minimize = pause, maximize = open, close = end).',
          de: 'Das Endnutzer-Portal ist jetzt ein Desktop im Windows-12-Stil: eine schwebende Glas-Taskleiste mit Start-Schaltfläche, angehefteten + laufenden Workspaces (mit Lauf-Unterstrich) und einer Taskleisten-Info mit Live-Uhr; ein Startmenü (⌘K) mit Suche, einem Angeheftet-Raster und einer Empfohlen-Reihe deiner offenen Sitzungen; offene Sitzungen als Fenster mit Windows-Titelleisten-Schaltflächen (Minimieren = pausieren, Maximieren = öffnen, Schließen = beenden).',
        },
      },
      {
        type: 'added',
        text: {
          en: 'Pin a workspace and it now appears as an icon on the desktop — double-click (or Enter) to launch it, just like a real OS.',
          de: 'Hefte einen Workspace an und er erscheint jetzt als Symbol auf dem Desktop — per Doppelklick (oder Eingabetaste) startest du ihn, wie in einem echten Betriebssystem.',
        },
      },
    ],
  },
  {
    version: '1.1.21',
    date: '2026-07-04',
    title: { en: 'Liquid glass', de: 'Liquid Glass' },
    changes: [
      {
        type: 'changed',
        text: {
          en: 'The OS desktop now uses Apple-style liquid glass: the dock, session windows and the Launchpad search field are layered frosted-glass surfaces — a blurred, refracted wallpaper behind a frost tint, a beveled "liquid" edge rim and a slow specular sheen that sweeps across. Fully theme-aware (light + dark) and RTL-correct.',
          de: 'Der OS-Desktop nutzt jetzt Liquid Glass im Apple-Stil: Dock, Sitzungsfenster und das Launchpad-Suchfeld sind mehrschichtige Milchglas-Flächen — ein unscharf gebrochenes Hintergrundbild unter einer Frost-Tönung, ein abgeschrägter „flüssiger" Rand und ein langsamer Glanz, der darüber wandert. Vollständig theme-fähig (hell + dunkel) und RTL-korrekt.',
        },
      },
    ],
  },
  {
    version: '1.1.20',
    date: '2026-07-04',
    title: { en: 'The OS desktop', de: 'Der OS-Desktop' },
    changes: [
      {
        type: 'changed',
        text: {
          en: 'The end-user portal is now a macOS-style OS desktop: a thin translucent menu bar with a live clock, your open sessions as windows with working traffic lights (close / pause / open), a magnifying dock with running-app dots and a launch bounce, and a full-screen Launchpad (⌘K) with search and category filters. An empty desktop greets you with a lock-screen clock.',
          de: 'Das Endnutzer-Portal ist jetzt ein OS-Desktop im macOS-Stil: eine schmale transluzente Menüleiste mit Live-Uhr, offene Sitzungen als Fenster mit funktionierenden Ampel-Knöpfen (Schließen / Pausieren / Öffnen), ein vergrößerndes Dock mit Punkten für laufende Apps und Start-Bounce sowie ein Vollbild-Launchpad (⌘K) mit Suche und Kategorie-Filtern. Ein leerer Desktop begrüßt mit einer Sperrbildschirm-Uhr.',
        },
      },
    ],
  },
  {
    version: '1.1.19',
    date: '2026-06-16',
    title: { en: 'New brand logo', de: 'Neues Markenlogo' },
    changes: [
      {
        type: 'changed',
        text: {
          en: 'New Asha emblem — a gold-on-anthracite badge with a monitor, a shield + container cube and city window-panels. It now appears across the app (sidebar, login, browser tab / favicon and the installed-app icon) and as the README cover. Authored as a crisp vector, so it stays sharp at every size.',
          de: 'Neues Asha-Emblem — ein Gold-auf-Anthrazit-Badge mit Monitor, Schild + Container-Würfel und Fenster-Panels. Es erscheint jetzt überall in der App (Seitenleiste, Login, Browser-Tab / Favicon und Symbol der installierten App) sowie als README-Titelbild. Als sauberer Vektor umgesetzt, bleibt es in jeder Größe scharf.',
        },
      },
    ],
  },
  {
    version: '1.1.18',
    date: '2026-06-16',
    title: { en: 'Edit servers + delete confirmation', de: 'Server bearbeiten + Löschbestätigung' },
    changes: [
      {
        type: 'added',
        text: {
          en: 'Registered servers can now be edited from the Servers page — a pencil button opens a dialog to update the address, connection type, max sessions and (optionally) the credentials and RDP security. Leaving username / password blank keeps the sealed credentials unchanged.',
          de: 'Registrierte Server lassen sich jetzt auf der Server-Seite bearbeiten — eine Stift-Schaltfläche öffnet einen Dialog, um Adresse, Verbindungstyp, max. Sitzungen und (optional) die Anmeldedaten sowie die RDP-Sicherheit zu ändern. Bleiben Benutzername / Passwort leer, bleiben die versiegelten Anmeldedaten unverändert.',
        },
      },
      {
        type: 'changed',
        text: {
          en: 'Deleting a server now always asks for confirmation first — the trash button opens an "Are you sure?" dialog naming the host instead of removing it immediately.',
          de: 'Das Löschen eines Servers fragt jetzt immer zuerst nach einer Bestätigung — die Papierkorb-Schaltfläche öffnet einen „Sind Sie sicher?“-Dialog mit dem Hostnamen, statt den Server sofort zu entfernen.',
        },
      },
    ],
  },
  {
    version: '1.1.17',
    date: '2026-06-16',
    title: { en: 'Full control toolbar for RDP sessions', de: 'Vollständige Steuerleiste für RDP-Sitzungen' },
    changes: [
      {
        type: 'added',
        text: {
          en: 'RDP / VNC / SSH sessions now have the same rich control toolbar as the browser desktops — workspace name + status, and working buttons: paste, Ctrl+Alt+Del, screenshot, resolution selector, quality toggle, a view-only share link, fullscreen, reconnect and end. Every button acts on the live session.',
          de: 'RDP-/VNC-/SSH-Sitzungen haben jetzt dieselbe umfangreiche Steuerleiste wie die Browser-Desktops — Workspace-Name + Status und funktionierende Schaltflächen: Einfügen, Strg+Alt+Entf, Screenshot, Auflösungsauswahl, Qualitätsumschalter, ein Nur-Ansehen-Link, Vollbild, Neu verbinden und Beenden. Jede Schaltfläche wirkt auf die laufende Sitzung.',
        },
      },
    ],
  },
  {
    version: '1.1.16',
    date: '2026-06-15',
    title: { en: 'Manage installed images + install progress', de: 'Installierte Images verwalten + Installationsfortschritt' },
    changes: [
      {
        type: 'added',
        text: {
          en: 'Installing from the marketplace now shows a progress bar with a percentage that turns green when done.',
          de: 'Die Installation aus dem Marktplatz zeigt jetzt einen Fortschrittsbalken mit Prozentanzeige, der bei Fertigstellung grün wird.',
        },
      },
      {
        type: 'added',
        text: {
          en: 'Workspaces → Images now manages installed images: see each one’s CPU / RAM / GPU, edit those limits, set the pull policy, and uninstall (removes the image + its workspaces).',
          de: 'Workspaces → Images verwaltet jetzt installierte Images: CPU / RAM / GPU jedes Images sehen, diese Limits bearbeiten, die Pull-Policy setzen und deinstallieren (entfernt das Image + seine Workspaces).',
        },
      },
    ],
  },
  {
    version: '1.1.15',
    date: '2026-06-15',
    title: { en: 'Reverse tunnel for hosts behind NAT', de: 'Reverse-Tunnel für Hosts hinter NAT' },
    changes: [
      {
        type: 'added',
        text: {
          en: 'Reachability for Windows hosts behind NAT/firewall: run the agent with -Tunnel and it joins a Asha WireGuard network over an OUTBOUND connection (no port-forwarding). Asha issues the tunnel config + IP and repoints the server at it, so sessions reach the desktop over the tunnel. Requires a WireGuard server (env-gated).',
          de: 'Erreichbarkeit für Windows-Hosts hinter NAT/Firewall: Der Agent mit -Tunnel tritt über eine AUSGEHENDE Verbindung einem Asha-WireGuard-Netz bei (keine Portweiterleitung). Asha vergibt Tunnel-Konfiguration + IP und leitet den Server darauf um, sodass Sitzungen den Desktop über den Tunnel erreichen. Erfordert einen WireGuard-Server (per Env aktiviert).',
        },
      },
    ],
  },
  {
    version: '1.1.14',
    date: '2026-06-15',
    title: { en: 'Deploy the agent to hosts by IP', de: 'Agent per IP auf Hosts verteilen' },
    changes: [
      {
        type: 'added',
        text: {
          en: 'A "Deploy to hosts by IP" dialog on Infrastructure → Servers: list target IPs, and Asha mints a registration token and builds the ready-to-run WinRM remote-deploy command — so you install the agent on many Windows hosts from the panel without RDP-ing into each.',
          de: 'Ein Dialog „Per IP auf Hosts verteilen" unter Infrastruktur → Server: Ziel-IPs auflisten, und Asha erzeugt ein Registrierungs-Token und baut den fertigen WinRM-Remote-Deploy-Befehl — so installierst du den Agenten auf vielen Windows-Hosts aus dem Panel, ohne dich per RDP auf jedem anzumelden.',
        },
      },
    ],
  },
  {
    version: '1.1.13',
    date: '2026-06-15',
    title: { en: 'Download the agent from the admin panel', de: 'Agent aus dem Admin-Panel herunterladen' },
    changes: [
      {
        type: 'added',
        text: {
          en: 'The Windows agent scripts are now downloadable directly from Infrastructure → Servers — download buttons for install.ps1, the agent, and the remote-install (by IP) script, alongside the ready-made install command.',
          de: 'Die Windows-Agent-Skripte sind jetzt direkt unter Infrastruktur → Server herunterladbar — Schaltflächen für install.ps1, den Agenten und das Remote-Installationsskript (per IP), neben dem fertigen Installationsbefehl.',
        },
      },
    ],
  },
  {
    version: '1.1.12',
    date: '2026-06-15',
    title: { en: 'Remote agent deploy by IP', de: 'Agent-Fernverteilung per IP' },
    changes: [
      {
        type: 'added',
        text: {
          en: 'Deploy the Windows host agent remotely by IP — a remote-install script (PowerShell Remoting / WinRM) installs it on one or many hosts without RDP-ing into each. Docs also cover baking the agent into VM golden templates (the VMware/Parallels-style path).',
          de: 'Den Windows-Host-Agent per IP aus der Ferne verteilen — ein Remote-Installationsskript (PowerShell Remoting / WinRM) installiert ihn auf einem oder vielen Hosts, ohne sich per RDP auf jedem anzumelden. Die Doku beschreibt auch das Einbacken des Agents in VM-Golden-Templates (der VMware/Parallels-Weg).',
        },
      },
    ],
  },
  {
    version: '1.1.11',
    date: '2026-06-15',
    title: { en: 'Windows host agent (availability)', de: 'Windows-Host-Agent (Verfügbarkeit)' },
    changes: [
      {
        type: 'added',
        text: {
          en: 'A lightweight Windows agent you install on a desktop/server: it auto-registers the host with Asha and heartbeats so it shows Online/available (and flips Offline when it goes away). Optionally enables Remote Desktop. The Servers page shows a ready-made install command.',
          de: 'Ein schlanker Windows-Agent zum Installieren auf einem Desktop/Server: er registriert den Host automatisch bei Asha und sendet Heartbeats, sodass er Online/verfügbar erscheint (und Offline geht, wenn er verschwindet). Aktiviert optional Remote Desktop. Die Server-Seite zeigt einen fertigen Installationsbefehl.',
        },
      },
    ],
  },
  {
    version: '1.1.10',
    date: '2026-06-15',
    title: { en: 'Live desktop preview in the session switcher', de: 'Live-Desktop-Vorschau im Sitzungs-Umschalter' },
    changes: [
      {
        type: 'added',
        text: {
          en: 'The "My Sessions" switcher now shows a real, periodically-refreshed preview of each running remote desktop (snapshotted from the live session), so you can see what each one looks like before switching back.',
          de: 'Der „Meine Sitzungen"-Umschalter zeigt jetzt eine echte, regelmäßig aktualisierte Vorschau jedes laufenden Remote-Desktops (aus der Live-Sitzung erfasst) — so siehst du, wie jeder aussieht, bevor du zurückwechselst.',
        },
      },
      {
        type: 'changed',
        text: {
          en: 'Leaving a desktop keeps it running in the background — switch between running sessions from the switcher without reconnecting from scratch.',
          de: 'Wenn du einen Desktop verlässt, läuft er im Hintergrund weiter — wechsle über den Umschalter zwischen laufenden Sitzungen, ohne dich neu verbinden zu müssen.',
        },
      },
    ],
  },
  {
    version: '1.1.9',
    date: '2026-06-15',
    title: { en: 'Check for updates', de: 'Auf Updates prüfen' },
    changes: [
      {
        type: 'added',
        text: {
          en: 'Developer → Updates now has a "Check for updates" button: it compares your running version against a configurable release feed (NEXT_PUBLIC_UPDATE_FEED_URL) and shows an "Update available" banner with release notes when a newer version exists.',
          de: 'Entwickler → Updates hat jetzt eine Schaltfläche „Auf Updates prüfen": sie vergleicht deine laufende Version mit einem konfigurierbaren Release-Feed (NEXT_PUBLIC_UPDATE_FEED_URL) und zeigt einen Hinweis „Update verfügbar" mit Versionshinweisen, wenn eine neuere Version existiert.',
        },
      },
    ],
  },
  {
    version: '1.1.8',
    date: '2026-06-15',
    title: { en: 'Session viewer polish', de: 'Sitzungs-Viewer verbessert' },
    changes: [
      {
        type: 'fixed',
        text: {
          en: 'The session viewer is now truly full-screen — the "My Workspaces" header no longer paints over it — and its title bar shows the workspace name with the description beneath.',
          de: 'Der Sitzungs-Viewer ist jetzt wirklich im Vollbild — die Kopfzeile „Meine Workspaces" überdeckt ihn nicht mehr — und seine Titelleiste zeigt den Workspace-Namen mit der Beschreibung darunter.',
        },
      },
      {
        type: 'added',
        text: {
          en: 'A "Back to Workspaces" button leaves a session without ending it, so you can minimize it and switch to another desktop (it keeps running).',
          de: 'Eine Schaltfläche „Zurück zu Arbeitsbereichen" verlässt eine Sitzung, ohne sie zu beenden — du kannst sie minimieren und zu einem anderen Desktop wechseln (sie läuft weiter).',
        },
      },
      {
        type: 'fixed',
        text: {
          en: "Suppressed a benign error dialog that KasmVNC's own client could pop up over a running desktop.",
          de: 'Ein harmloses Fehlerdialogfeld unterdrückt, das der KasmVNC-Client über einem laufenden Desktop anzeigen konnte.',
        },
      },
    ],
  },
  {
    version: '1.1.7',
    date: '2026-06-15',
    title: { en: 'Live activity feed + LinuxServer.io catalog', de: 'Live-Aktivität + LinuxServer.io-Katalog' },
    changes: [
      {
        type: 'fixed',
        text: {
          en: 'The dashboard "Live activity" feed now shows recent actions (launches, terminations, syncs, …) from the audit log, instead of staying empty.',
          de: 'Der Dashboard-Feed „Live-Aktivität" zeigt jetzt aktuelle Aktionen (Starts, Beendigungen, Synchronisierungen, …) aus dem Audit-Log, statt leer zu bleiben.',
        },
      },
      {
        type: 'added',
        text: {
          en: 'The Image Registry can sync the real LinuxServer.io catalog: the default LinuxServer source points at their fleet API and imports its images (pulled from lscr.io).',
          de: 'Die Image-Registry kann den echten LinuxServer.io-Katalog synchronisieren: die Standard-LinuxServer-Quelle nutzt deren Fleet-API und importiert deren Images (von lscr.io).',
        },
      },
    ],
  },
  {
    version: '1.1.6',
    date: '2026-06-15',
    title: { en: 'Live session monitoring + seeded registry', de: 'Live-Sitzungsüberwachung + befüllte Registry' },
    changes: [
      {
        type: 'added',
        text: {
          en: 'Watch a running desktop live in view-only mode — admins can see exactly what a user is doing without sending any input, so the user is never interrupted. The session page also shows a live preview thumbnail.',
          de: 'Einen laufenden Desktop live im Nur-Ansehen-Modus beobachten — Admins sehen genau, was ein Nutzer tut, ohne Eingaben zu senden, sodass der Nutzer nie gestört wird. Die Sitzungsseite zeigt zudem ein Live-Vorschaubild.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'The Image Registry now ships with default sources (Kasm, LinuxServer.io, Asha) and a starter catalog, so it is no longer empty on a fresh deployment.',
          de: 'Die Image-Registry wird jetzt mit Standardquellen (Kasm, LinuxServer.io, Asha) und einem Startkatalog ausgeliefert und ist bei einer frischen Installation nicht mehr leer.',
        },
      },
    ],
  },
  {
    version: '1.1.5',
    date: '2026-06-15',
    title: { en: 'Image marketplace', de: 'Image-Marktplatz' },
    changes: [
      {
        type: 'added',
        text: {
          en: 'A Kasm-style workspace registry: browse the newest images by category, see size and source, and install them with one click — across Available / Installed / Registries tabs.',
          de: 'Eine Arbeitsbereichs-Registrierung im Kasm-Stil: die neuesten Images nach Kategorie durchsuchen, Größe und Quelle sehen und mit einem Klick installieren — über die Tabs Verfügbar / Installiert / Registrierungen.',
        },
      },
      {
        type: 'added',
        text: {
          en: 'Admins can connect multiple registry sources (e.g. Kasm, LinuxServer.io, a custom index URL) and sync their catalogs.',
          de: 'Admins können mehrere Registrierungsquellen verbinden (z. B. Kasm, LinuxServer.io, eine eigene Index-URL) und deren Kataloge synchronisieren.',
        },
      },
    ],
  },
  {
    version: '1.1.4',
    date: '2026-06-15',
    title: { en: 'Image digest pinning + pull policy', de: 'Image-Digest-Pinning + Pull-Policy' },
    changes: [
      {
        type: 'added',
        text: {
          en: 'Pin a workspace image to its exact content digest (sha256) for reproducible launches, and set a per-image pull policy (Always / If-Not-Present / Never). Resolved live from the Docker Registry v2 API (incl. Docker Hub token auth).',
          de: 'Ein Workspace-Image auf seinen exakten Inhalts-Digest (sha256) festsetzen für reproduzierbare Starts, und eine Pull-Policy pro Image setzen (Immer / Wenn nicht vorhanden / Nie). Live über die Docker-Registry-v2-API aufgelöst (inkl. Docker-Hub-Token-Auth).',
        },
      },
    ],
  },
  {
    version: '1.1.3',
    date: '2026-06-15',
    title: { en: 'Fix rate-limit 429s + RDP viewer routing', de: 'Fix: 429-Ratenlimit + RDP-Viewer-Routing' },
    changes: [
      {
        type: 'fixed',
        text: {
          en: 'Eliminated spurious 429 "too many requests" errors for good — the strict login rate limit was being applied to every endpoint, throttling the dashboard. Login brute-force protection is unchanged.',
          de: 'Fehlerhafte 429-„Zu viele Anfragen"-Fehler endgültig beseitigt — das strenge Login-Ratenlimit wurde auf jeden Endpunkt angewendet und drosselte das Dashboard. Der Brute-Force-Schutz beim Login bleibt unverändert.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'Opening a Windows/RDP session from the sessions list now loads the desktop correctly (it routes to the remote-desktop canvas instead of an iframe that was blocked).',
          de: 'Das Öffnen einer Windows-/RDP-Sitzung aus der Sitzungsliste lädt den Desktop jetzt korrekt (Weiterleitung zur Remotedesktop-Ansicht statt eines blockierten iframes).',
        },
      },
    ],
  },
  {
    version: '1.1.2',
    date: '2026-06-14',
    title: { en: 'One-click app updates', de: 'Ein-Klick-App-Updates' },
    changes: [
      {
        type: 'added',
        text: {
          en: 'When a new version is deployed, the installed app shows an "Update available" prompt — one click reloads into the latest version.',
          de: 'Wenn eine neue Version bereitgestellt wird, zeigt die installierte App einen Hinweis „Update verfügbar" — ein Klick lädt die neueste Version.',
        },
      },
    ],
  },
  {
    version: '1.1.1',
    date: '2026-06-14',
    title: { en: 'Installable app (PWA) + offline', de: 'Installierbare App (PWA) + Offline' },
    changes: [
      {
        type: 'added',
        text: {
          en: 'Install Asha as a desktop app — an "Install app" button appears in supported browsers, and it launches in its own window.',
          de: 'Asha als Desktop-App installieren — in unterstützten Browsern erscheint eine Schaltfläche „App installieren", und Asha startet in einem eigenen Fenster.',
        },
      },
      {
        type: 'added',
        text: {
          en: 'Offline support: the app shell is cached so Asha keeps loading without a connection, with an offline indicator and a friendly offline page.',
          de: 'Offline-Unterstützung: die App-Hülle wird zwischengespeichert, sodass Asha auch ohne Verbindung lädt — mit Offline-Anzeige und einer freundlichen Offline-Seite.',
        },
      },
      {
        type: 'added',
        text: {
          en: 'Web app manifest, maskable icons and service worker — installable and launchable from the desktop / start menu.',
          de: 'Web-App-Manifest, maskierbare Symbole und Service Worker — installierbar und vom Desktop / Startmenü aus startbar.',
        },
      },
    ],
  },
  {
    version: '1.1.0',
    date: '2026-06-14',
    title: { en: 'Native RDP client + multi-monitor', de: 'Nativer RDP-Client + Mehrere Monitore' },
    changes: [
      {
        type: 'added',
        text: {
          en: 'Launch desktops with "Open Session In → RDP Client": download an .rdp file and connect with the native Remote Desktop client.',
          de: 'Desktops mit „Sitzung öffnen in → RDP-Client" starten: eine .rdp-Datei herunterladen und mit dem nativen Remotedesktop-Client verbinden.',
        },
      },
      {
        type: 'added',
        text: {
          en: 'Native RDP sessions support multi-monitor (use all your screens), clipboard copy/paste, local drive access and printer redirection.',
          de: 'Native RDP-Sitzungen unterstützen mehrere Monitore (alle Bildschirme nutzen), Zwischenablage (Kopieren/Einfügen), Zugriff auf lokale Laufwerke und Druckerumleitung.',
        },
      },
      {
        type: 'added',
        text: {
          en: 'A launch chooser lets you pick "Web Native" (in-browser) or "RDP Client" per desktop, with toggles for each redirection.',
          de: 'Ein Start-Dialog lässt dich pro Desktop „Web Native" (im Browser) oder „RDP-Client" wählen — mit Schaltern für jede Umleitung.',
        },
      },
    ],
  },
  {
    version: '1.0.9',
    date: '2026-06-14',
    title: { en: 'Updates area + version system', de: 'Update-Bereich + Versionssystem' },
    changes: [
      {
        type: 'added',
        text: {
          en: 'Developer → Updates: an in-app changelog showing what was added, fixed and changed in every release, and the current version.',
          de: 'Entwickler → Updates: ein In-App-Änderungsprotokoll, das zeigt, was in jeder Version hinzugefügt, behoben und geändert wurde — samt aktueller Version.',
        },
      },
      {
        type: 'added',
        text: {
          en: 'In-app feedback & bug-report widget with a shared triage board where admins and automated agents collaborate, including screenshot uploads.',
          de: 'In-App-Feedback- und Fehlerbericht-Widget mit gemeinsamem Triage-Board, auf dem Admins und automatische Agenten zusammenarbeiten — inklusive Screenshot-Upload.',
        },
      },
      {
        type: 'added',
        text: {
          en: 'Running-desktop switcher with live thumbnails and Stop / Resume / Delete, so users no longer reconnect from scratch.',
          de: 'Desktop-Umschalter mit Live-Vorschaubildern und Stoppen / Fortsetzen / Löschen — Nutzer müssen sich nicht mehr jedes Mal neu verbinden.',
        },
      },
      {
        type: 'added',
        text: {
          en: 'Edit and delete workspaces directly from the catalog.',
          de: 'Arbeitsbereiche direkt aus dem Katalog bearbeiten und löschen.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'App catalog icons now render correctly for every workspace.',
          de: 'Katalog-Symbole werden jetzt für jeden Arbeitsbereich korrekt angezeigt.',
        },
      },
      {
        type: 'fixed',
        text: {
          en: 'Eliminated spurious 429 “too many requests” errors by trusting the reverse proxy and tuning per-client rate limits.',
          de: 'Fehlerhafte 429-„Zu viele Anfragen“-Fehler beseitigt: Reverse-Proxy wird vertraut und Ratenlimits pro Client angepasst.',
        },
      },
      {
        type: 'changed',
        text: {
          en: 'Adopted a clean version system, starting at 1.0.9 and bumping with every update.',
          de: 'Sauberes Versionssystem eingeführt, beginnend bei 1.0.9 und mit jedem Update erhöht.',
        },
      },
    ],
  },
];

/** The product version currently running — the head of {@link CHANGELOG}. */
export const CURRENT_VERSION = CHANGELOG[0]!.version;
