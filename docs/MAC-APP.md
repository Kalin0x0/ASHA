# ASHA for macOS

The app shows an ASHA server's desktops as ordinary windows on a Mac: each in a
window of its own, listed in the Dock menu, in the menu bar and in the app's
*Desktops* menu. It lives in [`desktop/`](../desktop), shares its code with
[ASHA for Windows](WINDOWS-APP.md), and runs on Apple silicon and Intel with
macOS 13 or later.

## Install

1. Download `ASHA.dmg` from the [latest release](https://github.com/Kalin0x0/ASHA/releases/latest)
   or in the portal: the install button on a Mac, *Download apps* in the menus on any device.
2. Open it and drag ASHA into *Applications*.
3. Open ASHA from there. macOS asks once whether to open an app from the internet.

The app is signed with an Apple developer certificate and checked by Apple since
1.9.2. Each release lists the SHA-256 of the file. On the first start the app asks
for the address of the server.

If the server is on the same network, macOS asks whether ASHA may find devices
there. Without that permission the app gets no answer from it.

### Roll out to many Macs

A configuration profile for the preference domain `com.asha.desktop` fixes the
address for good. Users then cannot change it:

| Key | Type | Example |
| --- | --- | --- |
| `Server` | String | `https://asha.example.com` |

To suggest an address without locking it, write the same key on the Mac:

```bash
sudo defaults write /Library/Preferences/com.asha.desktop Server https://asha.example.com
```

The server's certificate has to be trusted by macOS. A private CA therefore
belongs in the *System* keychain, as it does for a browser.

### Updates

The app looks for a new release every six hours, downloads it and installs it when
you quit ASHA. That works from the *Applications* folder. Started from anywhere
else, it only says that there is a new version. Versions before 1.9.2 do the same:
download 1.9.2 once by hand.

## Keyboard

On a desktop ⌘ works as Ctrl, so ⌘C and ⌘V copy and paste between the Mac and the
desktop. These stay with the Mac:

| Keys | Effect |
| --- | --- |
| ⌘Q | Quit ASHA. The desktops keep running. |
| ⌘H, ⌘M | Hide ASHA, put the window in the Dock. |
| ⌃⌘F | Full screen on and off. |

## What is different from Windows

Desktops always open in the ASHA window. Windows' own Remote Desktop client, and
with it local drives, printers, smart cards and several monitors, is part of the
Windows app only. For those on a Mac, open the `.rdp` file from the launch dialog
with Microsoft's *Windows App*; an admin has to allow
[Remote Desktop through ASHA](WINDOWS-APP.md#any-other-remote-desktop-client).

## Links

`asha://open/<workspace id>` starts the app and opens that workspace.

## Build it

Needs a Mac and Node 24.

```bash
cd desktop
npm ci
npm start           # run from source
npm run dist:mac:adhoc   # out/ASHA.dmg, for this Mac only
npm run check:mac        # starts the packed app and goes through it
```

`npm run dist:mac` builds what others can open. It needs a *Developer ID
Application* certificate and a key for Apple's notary service. CI does that for
every commit on `main`, with these secrets of the environment `release`:

| Secret | Content |
| --- | --- |
| `MAC_CERTIFICATE` | The certificate with its private key as a `.p12` file, in Base64 |
| `MAC_CERTIFICATE_PASSWORD` | The password of that file |
| `APPLE_API_KEY` | The text of the `.p8` file of an App Store Connect API key with the role *Developer* |
| `APPLE_API_KEY_ID`, `APPLE_API_ISSUER` | Key ID and issuer ID shown next to it |

A release needs `ASHA.dmg`, `ASHA-mac.zip`, `ASHA-mac.zip.blockmap` and
`latest-mac.yml` from the artifact `asha-mac`, next to the files of the
[Windows app](WINDOWS-APP.md#build-it). Every release has to be signed with the
same team's certificate, otherwise installed apps refuse the update.
