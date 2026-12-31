# ASHA for Windows

The app shows an ASHA server's desktops as ordinary windows on a Windows PC: each
in a window of its own, with its own taskbar button, listed in the notification
area and in the taskbar menu. It lives in [`desktop/`](../desktop) and runs on
Windows 10 and 11 (x64). There is also [ASHA for macOS](MAC-APP.md).

## Install

Download `ASHA-Setup.exe` from the [latest release](https://github.com/Kalin0x0/ASHA/releases/latest)
or in the portal: the install button on a Windows PC, *Download apps* in the menus on
any device. It installs for the signed-in user and needs no administrator rights. On the first start it asks for the address of the
server.

The installer is not code-signed yet, so SmartScreen warns about an unknown
publisher: **More info → Run anyway**. Each release lists the SHA-256 of the file.

### Roll out to many PCs

```powershell
# Silent, with the address filled in
.\ASHA-Setup.exe /S /SERVER=https://asha.example.com
```

A policy fixes the address for good. Users then cannot change it:

| Registry value | Effect |
| --- | --- |
| `HKLM\Software\Policies\ASHA` → `Server` (or the same under `HKCU`) | Address set and locked. |
| `HKCU\Software\ASHA` → `Server` | Suggested address, written by `/SERVER=`. |

The server's certificate has to be trusted by Windows. A private CA therefore
belongs in the certificate store of the PC, as it does for a browser.

### Updates

The app looks for a new release every six hours, downloads it in the background
and installs it when it is closed.

## Two ways to open a Windows desktop

| | ASHA window | Windows Remote Desktop |
| --- | --- | --- |
| Shown by | the web viewer | the Remote Desktop client that is part of Windows |
| Local drives, printers, smart cards, several monitors | – | ✓ |
| Observation, watermark, clipboard and file rules | ✓ | not possible |
| Sign-in to Windows | as set for the server | by the user, in the window |
| Available for | every workspace | RDP servers, once an admin allows it |

Windows Remote Desktop asks for the account before the desktop appears. The name is filled in when the
server has one stored with its domain, `DOMAIN\name`. A bare name is left out: a Remote Desktop
client would take it for an account of the host itself, and Windows would refuse it.

With *Multi-monitor* switched on, the desktop fills every monitor. On a PC with more than one,
the launch dialog shows them as they are arranged in Windows, and a click keeps a monitor free.
The chosen ones have to touch each other. The choice is remembered per desktop. When a chosen
monitor is unplugged, the desktop moves into a window, and the next start uses what is left.

The choice can be changed while the desktop runs. The *Monitors* button next to the connection
bar, or *Monitors…* in the menu of the window (Alt+Space), opens the same map. Windows on the
other side gets the new layout over the running connection. Only when the PC had a single monitor
at the start, or when the host refuses a new layout, does the app connect again.

*Resume* in the portal opens a running session the way it was opened last: in Windows Remote
Desktop with the same options and monitors, or in the ASHA window. This is kept on the PC. A
browser, or another PC, opens the session in the ASHA window.

The second way is **off** until an admin switches on *Settings → General → Remote
Desktop through ASHA*. A desktop with a watermark or with a blocked
clipboard, file transfer, printing or sound keeps opening in the ASHA window
either way. What this trades away is written down in
[HARDENING.md](HARDENING.md#windows-app-round-2026-12-27).

No port has to be opened for it. The Remote Desktop connection travels through
the HTTPS address of the server, and every connection needs a single-use ticket
that is valid for one minute.

## Any other Remote Desktop client

The same setting lets a user take a desktop along without the app: *RDP Client* in
the launch dialog starts the session and downloads a `.rdp` file for it. The file
names ASHA as its Remote Desktop gateway, so it works from any network, and the
address of the host is not what the client dials.

- It works with Remote Desktop Connection on Windows (`mstsc`) and with Microsoft's
  *Windows App* on macOS, iOS and Android. A client that cannot use WebSockets for
  its gateway is refused.
- The file belongs to the session and to the sign-in it was downloaded with. Once
  the session has ended or the user has signed out, download a new one.
- The server needs a certificate the device trusts, and the reverse proxy in front
  of ASHA has to pass WebSockets on `/remoteDesktopGateway/`, as it does for the
  viewer.

With the setting off, the downloaded file leads straight to the host and works only
in its network or over a VPN.

## Links

`asha://open/<workspace id>` starts the app and opens that workspace, for a
shortcut on the desktop or a link in an intranet page.

## Build it

Needs Windows and Node 24; the native part is compiled with the C# compiler that
comes with .NET Framework 4.8.

```powershell
cd desktop
npm ci
npm start        # run from source
npm run dist     # out\ASHA-Setup.exe
```

The version in `desktop/package.json` is the version of the release. A release
needs `ASHA-Setup.exe`, `ASHA-Setup.exe.blockmap` and `latest.yml` from `out\`:
installed apps find the update through the last one. The files of the
[Mac app](MAC-APP.md#build-it) belong in the same release.
