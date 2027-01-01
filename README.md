<div align="center">

<img src="docs/brand/asha-cover.png" alt="Asha — Isolated Workstation Platform" width="100%" />

# Asha

**Stream containerized desktops, browsers & apps to any browser.**
Self-hosted · multi-tenant · a modern container-streaming / VDI / DaaS platform.

**A [Naiemi Group](https://github.com/Kalin0x0) product** · `anthracite #1a1a2e` · `gold #d4af37`

<br>

[![License](https://img.shields.io/badge/License-MIT-d4af37?style=for-the-badge)](LICENSE)
[![Tests](https://img.shields.io/badge/tests-615%20passing-4c9a2a?style=for-the-badge)](https://github.com/Kalin0x0/ASHA/actions/workflows/ci.yml)
[![CI](https://img.shields.io/github/actions/workflow/status/Kalin0x0/ASHA/ci.yml?branch=main&style=for-the-badge&label=CI)](https://github.com/Kalin0x0/ASHA/actions/workflows/ci.yml)
[![Sponsor](https://img.shields.io/badge/Sponsor-%E2%9D%A4-db61a2?style=for-the-badge&logo=githubsponsors&logoColor=white)](https://github.com/sponsors/Kalin0x0)

[![TypeScript](https://img.shields.io/badge/TypeScript-3178c6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Next.js](https://img.shields.io/badge/Next.js%2015-000?style=flat-square&logo=nextdotjs&logoColor=white)](https://nextjs.org/)
[![NestJS](https://img.shields.io/badge/NestJS-e0234e?style=flat-square&logo=nestjs&logoColor=white)](https://nestjs.com/)
[![Prisma](https://img.shields.io/badge/Prisma-2d3748?style=flat-square&logo=prisma&logoColor=white)](https://www.prisma.io/)
[![Docker](https://img.shields.io/badge/Docker-2496ed?style=flat-square&logo=docker&logoColor=white)](https://www.docker.com/)
[![Kubernetes](https://img.shields.io/badge/Kubernetes-326ce5?style=flat-square&logo=kubernetes&logoColor=white)](https://kubernetes.io/)
[![pnpm](https://img.shields.io/badge/pnpm-f69220?style=flat-square&logo=pnpm&logoColor=white)](https://pnpm.io/)
[![Turborepo](https://img.shields.io/badge/Turborepo-ef4444?style=flat-square&logo=turborepo&logoColor=white)](https://turbo.build/)

</div>

> [!NOTE]
> **Asha is original, from-scratch software by Naiemi Group** — inspired by the feature set of
> commercial container-streaming products (Kasm Workspaces and the like), but **not** a copy of any
> proprietary codebase. Where genuinely open-source streaming/runtime components exist (KasmVNC,
> noVNC, Neko, Squid, WireGuard, guacd, Fluent Bit), Asha consumes them as **unmodified runtime
> container images or generated config** — never linked into our source, so licenses stay clean.

> [!TIP]
> **The name.** *Asha* comes from the Zoroastrian / Old-Persian tradition, where it means **truth,
> cosmic order and righteousness** — the principle that keeps the world running as it should. It's a
> fitting name for a platform whose job is to deliver clean, ordered, trustworthy workspaces, and it
> continues the project's Persian naming family.

<br>

### Screenshots

<div align="center">
<table>
  <tr>
    <td align="center" width="50%"><img src="docs/brand/portal.jpg" alt="End-user desktop portal" /><br /><sub><b>End-user desktop</b> — one-click launch, dock, favorites</sub></td>
    <td align="center" width="50%"><img src="docs/brand/admin-dashboard.png" alt="Admin dashboard" /><br /><sub><b>Admin dashboard</b> — live sessions, agent fleet, utilization</sub></td>
  </tr>
  <tr>
    <td align="center" width="50%"><img src="docs/brand/workspaces.png" alt="Workspace catalog" /><br /><sub><b>Workspace catalog</b> — containerized desktops, browsers &amp; apps</sub></td>
    <td align="center" width="50%"><img src="docs/brand/tariffs.png" alt="Usage tariffs & metering" /><br /><sub><b>Tariffs</b> — per-minute / hourly / monthly usage metering</sub></td>
  </tr>
</table>
</div>

## Contents

- [✨ Features](#-features)
- [🏗 Architecture](#-architecture)
- [🚀 Quick start](#-quick-start)
- [🧰 Scripts](#-scripts)
- [🗺 Roadmap](#-roadmap)
- [🧾 Changelog](#-changelog)
- [💛 Support this project](#-support-this-project)
- [📜 License & ownership](#-license--ownership)

## ✨ Features

Built from scratch or on open-source tooling — **nothing derived from any proprietary product.**

### Streaming & protocols

| | Feature |
| --- | --- |
| 🎥 | **KasmVNC** (HTTPS iframe) **and** WebRTC/H.264 via **Neko** as a first-class protocol. |
| 🖥 | **Remote protocols** — RDP/VNC through **guacd**, SSH through **ssh2** (full PTY, resize, key/password auth). |
| ⚡ | **GPU encoding** — hardware H.264 via NVENC (nvidia-container-runtime) or VAAPI (DRI render node), wired into both Docker and Kubernetes drivers. |
| 🪟 | **Apps for Windows and macOS** — every desktop in a window of its own, started from the taskbar, the Dock or a link. On Windows with auto-update, and optionally in Windows' own Remote Desktop client with drives, printers, smart cards and several monitors, tunnelled over HTTPS. Install & roll out: [Windows](docs/WINDOWS-APP.md) · [macOS](docs/MAC-APP.md) |
| ⏯ | **Session control** — pause/resume (container freeze), live resize, multi-monitor resolution selector in the viewer. |
| 🎛 | **Device passthrough** — webcam / USB / smartcard into the session container (Docker `Devices`, Kubernetes `CharDevice`). |
| 🧩 | **Connectivity sidecars** — Squid (web filtering), WireGuard (egress), Neko (browser isolation), PulseAudio (audio), CUPS (printing) — auto-launched with sessions and torn down with them. |

### Identity & access

| | Feature |
| --- | --- |
| 🔑 | **Passkeys / WebAuthn** — passwordless, phishing-resistant sign-in on `@simplewebauthn/server`, with clone detection. |
| 🪪 | **SSO** — OIDC (Auth Code + PKCE, JWKS ID-token verification, nonce-binding, RP-logout), SAML 2.0 (SP-initiated + Single Logout), LDAP bind + live-test and accounts for everyone in a directory group, with JIT provisioning & attribute→group mapping. |
| 🔄 | **SCIM 2.0** — automated user + group provisioning (RFC 7643/7644) for Okta, Azure AD, OneLogin. |
| 🛡 | **Multi-tenancy & RBAC** — 79 Prisma models, permission matrix, and app-layer org scoping enforced by a Prisma client extension (with a drift test that fails if a tenant-owned model is ever left unscoped). |
| 👤 | **Self-service profile** — photo, name, e-mail, password & TOTP two-factor, plus a live plan-&-usage view. |
| ⏱ | **Tariffs & isolation** — time budgets (per-minute/hour/month) metered & enforced, deny-by-default workspace visibility, and a one-shot **10-minute demo** account. |
| ✅ | **Approval-gated sign-up** — visitors request a demo/test account at `/request-access`; nothing is created until an admin approves it, optionally time-boxed to an hour, day, week or month. Off by default. |

### Operations & scale

| | Feature |
| --- | --- |
| 🗂 | **DLP enforcement** — per-workspace clipboard/upload/download/printing/audio/PWA policy, enforced in the viewer. |
| 📼 | **Sessions** — sharing + live chat, S3 recording, idle/max-duration reaper, forensic watermarking + compliance banner. |
| 🏷 | **Licensing & marketplace** — CONCURRENT / NAMED_USER enforcement, image-registry CRUD + one-click workspace install. |
| ☁️ | **VM matrix** — real drivers for **all eleven** backends: Proxmox, AWS, Azure, GCP, vSphere, DigitalOcean, Oracle OCI, OpenStack, Nutanix, KubeVirt, Harvester. |
| 📊 | **Ops & compliance** — SIEM log forwarding (Fluent Bit: syslog/Splunk/ES/Loki/HTTP), automated `pg_dump` backups, HMAC webhooks + reporting, AES-256-GCM secret-sealing at rest. |
| 🚢 | **Deploy** — single-node Docker Compose (Traefik, Postgres, Redis, guacd) **and** a Helm chart with the Kubernetes agent DaemonSet, session namespace, RBAC & HPA. |

## 🏗 Architecture

```
                           ┌──────────────────────────────────────────────┐
   Browser  ──https──►     │  Traefik (edge + per-session dynamic routing) │
                           └──┬─────────┬─────────────┬──────────────┬─────┘
                              │         │             │              │
                   ┌──────────▼──┐ ┌────▼──────┐ ┌────▼───────┐ ┌────▼──────────────┐
                   │ web (Next)  │ │ api (Nest)│ │ connection │ │ session container │
                   │admin+portal │ │Manager/API│ │   proxy    │ │ KasmVNC | Neko    │
                   └─────────────┘ └──┬───┬────┘ │RDP/VNC/SSH  │ │ + sidecars:       │
                                      │   │      └──┬──────────┘ │ Squid/WireGuard   │
                              ┌───────▼┐ ┌▼──────┐  │ guacd/ssh2 └──────▲────────────┘
                              │postgres│ │ redis │◄─┘                   │ docker / k8s
                              └────────┘ └───┬───┘            ┌─────────┴───────────┐
                                             └────────────────│ agent (dockerode /  │
                                              provision/destroy│   @kubernetes)      │
                                                               └─────────────────────┘
```

TypeScript end-to-end · pnpm + Turborepo monorepo.

| Workspace | Path | Purpose |
| --- | --- | --- |
| `@asha/web` | `apps/web` | Next.js 15 admin dashboard **and** end-user portal (the showpiece). |
| `@asha/api` | `apps/api` | NestJS Manager/API — REST + WebSocket control plane, OpenAPI at `/api/docs`. |
| `@asha/agent` | `apps/agent` | Provisions & destroys session containers — Docker (dockerode) **or** Kubernetes driver, plus connectivity sidecars + device passthrough. |
| `@asha/connection-proxy` | `apps/connection-proxy` | RDP/VNC bridge to **guacd**, SSH bridge via **ssh2** (PTY, resize, key/password auth). |
| `@asha/db` | `packages/db` | Prisma schema (single source of truth), client, seed, tenant-scoping extension. |
| `@asha/contracts` · `@asha/rbac` | `packages/*` | Shared DTOs / zod schemas / event contracts · permission catalog + role matrix. |
| `@asha/proxy-labels` · `@asha/events` | `packages/*` | Session → Traefik labels / k8s ingress · typed Redis pub/sub channels. |
| `@asha/config` · `@asha/crypto` · `@asha/logger` | `packages/*` | Env loading · secret/token crypto · structured logging. |

## 🚀 Quick start

### One command on Ubuntu — the branded installer

Take a bare Ubuntu/Debian box to a **live, signed-in-ready** Asha in one line. The installer greets
you with the Asha mark, then handles Docker, strong secrets, your **domain + TLS**, the full stack,
and the database migrate + seed:

```bash
curl -fsSL https://raw.githubusercontent.com/Kalin0x0/Asha/main/scripts/install.sh | sudo bash
```

<details>
<summary>What you'll see</summary>

```
==============================================================================

                            ######  ######
                        ####      ##      ####
                      ###    ##########    ###
                     ##    ####      ####    ##
                    ##    ##    ####    ##    ##
                    ##    ##   ##  ##   ##    ##
                    ##    ##    ####    ##    ##
                     ##    ####      ####    ##
                      ###    ##########    ###
                        ####      ##      ####
                            ######  ######

         _    ____  _   _    _
        / \  / ___|| | | |  / \
       / _ \ \___ \| |_| | / _ \
      / ___ \ ___) |  _  |/ ___ \
     /_/   \_\____/|_| |_/_/   \_\

              C O N T A I N E R   S T R E A M I N G

==============================================================================

  Naiemi Group  ·  VDI / DaaS Platform                       Installer  v1.0.0
```

From a clone, or non-interactively:

```bash
sudo bash scripts/install.sh                                   # interactive menu
sudo bash scripts/install.sh --domain asha.example.com \
     --email ops@example.com --yes                             # unattended
```

The installer is also your control panel: `status` · `logs` · `restart` · `update` · `uninstall`.
</details>

**Installation guides:**

- **Ubuntu/Debian:** [`docs/INSTALL.md`](docs/INSTALL.md)
- **Windows + Docker Desktop:** [`docs/INSTALL-WINDOWS.md`](docs/INSTALL-WINDOWS.md)

### Option A — the UI showpiece only (no Docker, fastest)

The web app runs fully on deterministic mock data (`NEXT_PUBLIC_API_MODE=mock`).

```bash
pnpm install
cp .env.example .env
pnpm --filter @asha/web dev
# open http://localhost:3000  → login with any credentials (mock mode)
```

### Option B — the full stack (Docker)

```bash
cp .env.example .env
# Before booting, replace ALL development secrets in .env with unique values
# (JWT access/refresh, session, seal key, guac key, agent enrollment, Postgres).
# Set ASHA_SEED_ADMIN_PASSWORD to a unique strong password as well.
# GUAC_CRYPT_SECRET must be exactly 32 characters.
# Set NEXT_PUBLIC_API_MODE=live; the example .env uses mock for UI development.
docker compose up -d --build
# web:      https://asha.local        (add `127.0.0.1 asha.local` to your hosts file)
# api docs: https://asha.local/api/docs
```

The `db-migrate` one-shot container applies the Prisma migrations and runs the idempotent
seed automatically. Default admin credentials are printed by the seed (see `packages/db/prisma/seed.ts`).

Production refuses published development signing/sealing secrets. Prefer the
reviewed installer for secret generation; copying the example alone is not a
production configuration. Helm remains a scaffold, not a turnkey installation:
see [deployment limitations](docs/HARDENING.md).

### Local dev against a real API

```bash
pnpm install
docker compose up -d postgres redis traefik   # infra only
pnpm db:migrate && pnpm db:seed
pnpm dev                                        # turbo runs web + api + agent
# set NEXT_PUBLIC_API_MODE=live in .env to call the real API
```

## 🧰 Scripts

| Command | What it does |
| --- | --- |
| `pnpm dev` | Run web + api + agent in watch mode (Turbo). |
| `pnpm dev:web` | Just the Next.js app (mock mode → no backend needed). |
| `pnpm build` | Build every workspace. |
| `pnpm typecheck` | Type-check every workspace. |
| `pnpm db:migrate` / `db:seed` / `db:studio` | Prisma lifecycle (`db:migrate` = `migrate dev`, for local schema work). |
| `pnpm test` | Unit tests (Vitest). |

## 🗺 Roadmap

All seven phases are complete — **615 unit tests**, full `typecheck · lint · test · build` green
across 26 workspace tasks. The per-item build log lives in [`TODO.md`](TODO.md).

<details>
<summary>Phase-by-phase build log</summary>

- ✅ **Phase 1** — monorepo, full data model, the Asha design system, admin shell + live dashboard + sessions, the end-user **launch → stream** flow against a real KasmVNC container, single-node Docker Compose, Helm skeleton.
- ✅ **Phase 2** — RDP/VNC via guacd + SSH via ssh2, session sharing & chat, recording (S3), persistent profiles & file mappings, TOTP 2FA.
- ✅ **Phase 3** — full OIDC/SAML/LDAP, multi-zone + staging + casting, server pools + autoscale + VM/DNS providers (real Proxmox VE driver), security hardening, reporting/webhooks.
- ✅ **Phase 4** — storage mappings, browser isolation / web filtering / egress, Kubernetes driver + HPA, Windows/RDS.
- ✅ **Phase 5** — session reaper, forensic watermarking, SIEM log forwarding, automated backups, DLP, WebRTC/H.264 (Neko), device passthrough, connectivity sidecars wired into provisioning.
- ✅ **Phase 6** — session pause/resume/resize + multi-monitor, GPU encoding (NVENC/VAAPI), runtime DLP enforcement (agent + viewer), PulseAudio + CUPS sidecars, full SAML SP-initiated flow + LDAP bind/live-test with JIT provisioning, license enforcement, image-registry marketplace, drag-and-drop upload, mobile/touch-optimized viewer.
- ✅ **Phase 7** — enterprise identity, the full VM driver matrix, and at-rest secret hardening: **WebAuthn / passkeys**, **SCIM 2.0**, **OIDC** Auth Code + PKCE with JWKS verification, nonce-binding & RP-initiated logout, **SAML Single Logout**, eleven real VM-provider drivers, **AES-256-GCM secret-sealing at rest** for every provider/auth-config/webhook secret, and a **complete admin surface** — every navigation item is a live page wired to its backend.

</details>

## 🧾 Changelog

Every merged change is recorded in [`apps/web/src/lib/changelog.ts`](apps/web/src/lib/changelog.ts) and shown in the app on the **Updates** page (and the "What's new" popup). Most recent releases:

- **1.9.2** — ASHA for macOS opens like any other app: it is signed and checked by Apple, and it updates itself.
- **1.9.1** — Resume works for servers: a desktop whose name in the portal differs from the name of its host goes back to the window it was opened in, and the dock and the taskbar show it as running.
- **1.9.0** — Change monitors while you work: a button next to the bar of a running desktop adds or frees a monitor, and Resume opens a desktop the way it was started, in Windows Remote Desktop or in the ASHA window.
- **1.8.0** — Pick the monitors a desktop fills: Windows Remote Desktop in the app for Windows covers every monitor instead of the main one only, and the launch dialog shows a map of the monitors to choose from.
- **1.7.1** — Profile photos can be uploaded: a chosen photo is read, cropped and saved, and the header of the admin pages shows it.
- **1.7.0** — Accounts from Active Directory: whoever joins the access group gets an ASHA account within a minute, existing accounts can be linked to their person in the directory and keep their password, groups and desktops, and identity providers can be edited.
- **1.6.1** — Remote Desktop clients sign in to every desktop: the Windows app offers encryption to hosts set to TLS, and a stored user name is handed over only together with its domain.
- **1.6.0** — A downloaded `.rdp` file works from anywhere: Remote Desktop clients reach their desktop through ASHA as a gateway instead of dialling its local address. Off until an admin allows it.
- **1.5.1** — *Download apps* in the menus offers the Windows and the Mac app on every device, with a link to copy and what to choose on the first start.
- **1.5.0** — ASHA for macOS: the app with every desktop in a window of its own, now also for Macs with Apple silicon or Intel.
- **1.4.1** — After a break a desktop connects on the first attempt: an expired sign-in is renewed before the stream is dialled. Open desktops stop polling administration lists their user may not read.
- **1.4.0** — ASHA for Windows: an installable app with every desktop in a window of its own, on request in Windows' own Remote Desktop client with local drives, printers, smart cards and several monitors.
- **1.3.35** — The dock shows your favorites and running desktops, so a favorite you remove leaves it, also with ASHA open in a second tab.
- **1.3.34** — You stay signed in through a lost line, a VPN switch or a reload, and a desktop you are working on is no longer ended as inactive.
- **1.3.33** — Windows desktops type what the local keyboard types, whatever keyboard language is active in the desktop, and shortcuts work under Persian, Arabic and Cyrillic layouts.
- **1.3.32** — Desktops reconnect by themselves after a lost line, a network change or a VPN switch, also when they have been open for more than an hour.
- **1.3.31** — Turning a phone sideways shows the desktop full screen, the viewer's buttons are finger-sized everywhere, all extra keys are on screen, and desktops no longer come up black on a phone in Persian.
- **1.3.30** — Desktops on a phone: Ctrl and the other modifiers apply to one key, double taps register, holding then moving drags, and the desktop stays readable above the on-screen keyboard.
- **1.3.29** — The keyboard test panel used to find the phone keyboard problem is removed from the desktop viewer.
- **1.3.28** — Letters, digits and spaces typed with a phone's on-screen keyboard reach the desktop once instead of twice.
- **1.3.27** — Digits and operators typed on the number pad reach a Windows desktop once instead of twice.
- **1.3.26** — Paste an image into a Windows desktop with Ctrl+V (or the toolbar Paste button); copying an image on the desktop also puts it on your own clipboard.
- **1.3.25** — CPU and memory for desktops on your own servers, read from Proxmox once a server is linked to its VM. VM providers can be tested from their page, and a desktop nothing measures shows a dash instead of zeros.
- **1.3.24** — Files between your computer and a Windows desktop: upload from the control panel or drop files on the desktop, and anything copied into ASHA › Download on the desktop is saved on your computer. Each workspace can switch uploads and downloads off, and every transfer is in the audit log.
- **1.3.23** — Remote desktops on a phone: servers open at a full desktop size so windows and dialogs are no longer cut off, a tab left open during an update reloads itself once instead of failing, and a duplicate server name gets a clear message.
- **1.3.22** — Active Directory sign-in: directory users sign in on the normal sign-in page (DOMAIN\\name and name@domain too), two-factor applies to them, and LDAP providers can be added with their CA certificate.
- **1.3.21** — Windows sign-in that holds: a sign-in form left open for more than 90 seconds no longer ends in a dropped desktop, the form takes keyboard input again, and the user name hint reads DOMAIN\\name.
- **1.3.20** — The logo shows the emblem and the ASHA wordmark as one piece in the sidebar, on the sign-in page and in the desktop menu bar; white wordmark in dark mode, aubergine in light mode.
- **1.3.19** — New logo: a violet cypress with golden circuit branches replaces the old emblem in the app, the browser tab, the installed app icon and link previews.
- **1.3.18** — Full width on every screen: the workstation and admin pages no longer sit in a centred column on wide monitors, and card grids add columns as the screen gets wider.
- **1.3.17** — KPI tiles with no activity in the range show a grey baseline instead of a coloured line halfway up.
- **1.3.16** — New colour scheme in royal violet with aubergine black (dark) and warm ivory (light); clearer active menu entry and tables, dimmed admin wallpaper, always-visible Launch button on workspace cards, and a full-width monitoring page with free session slots per agent.
- **1.3.15** — Monitoring page in the new layout with zone and agent filters, failure reasons, agent utilization and launch latency; failed launches are counted correctly again.
- **1.3.14** — Monitoring dashboard: KPIs, session activity, resource trends, protocols, launch time, agent capacity, concurrency, session endings, top targets and recent events over 24 h / 7 d / 30 d; fleet metrics sampled every five minutes.
- **1.3.13** — Two-step verification with QR code, manual key and one-time backup codes; admins can require it for everyone and are the only ones who can reset it.
- **1.3.12** — Outbound email (password resets and invitations) is now part of the standard server configuration.
- **1.3.11** — Session preview thumbnails can no longer fill the browser's storage, which could cause remote-viewer errors or unexpected sign-outs.
- **1.3.10** — Remote sessions reconnect on their own after a drop, and the streaming gateway (connection proxy + guacd) now runs redundantly, so one failing no longer drops every live session.
- **1.3.9** — Reset your password and invite users by email.
- **1.3.8** — New RDP servers default to the Windows sign-in (TLS).

The Updates page in the app carries the full history.

## 💛 Support this project

<div align="center">

[![Sponsor Asha](https://img.shields.io/badge/Sponsor-%E2%9D%A4-db61a2?style=for-the-badge&logo=githubsponsors&logoColor=white)](https://github.com/sponsors/Kalin0x0)
[![GitHub Sponsors](https://img.shields.io/github/sponsors/Kalin0x0?style=for-the-badge&logo=githubsponsors&logoColor=white&label=Sponsors&color=db61a2)](https://github.com/sponsors/Kalin0x0)
[![Ko-fi](https://img.shields.io/badge/Ko--fi-Buy%20me%20a%20coffee-ff5e5b?style=for-the-badge&logo=ko-fi&logoColor=white)](https://ko-fi.com/kalin0x)

</div>

Asha is built in the open by **[Naiemi Group](https://github.com/Kalin0x0)**. If Asha saves you time,
powers your workspaces, or you'd simply like to see it grow, **your support keeps the containers
streaming** ✨. Every sponsorship goes straight into development, demo hosting, and the next batch of
features. Thank you 🙏

The best way to support Asha is **GitHub Sponsors** — one-off or monthly, cancel anytime:

<div align="center">

### **[→ Sponsor Asha on GitHub](https://github.com/sponsors/Kalin0x0)**

</div>

More platforms activate automatically from [`.github/FUNDING.yml`](.github/FUNDING.yml) — see the
[Sponsoring guide](docs/SPONSORING.md).

> ⭐ Not able to donate? **Starring the repo** and sharing Asha helps just as much — it's free and it
> genuinely moves the needle. New here? Use the
> [Ubuntu/Debian](docs/INSTALL.md) or [Windows](docs/INSTALL-WINDOWS.md)
> installation guide to get Asha running.

## 📜 License & ownership

Asha is a **Naiemi Group** product, released under the [MIT License](LICENSE). All first-party source
in this repository is owned by Naiemi Group. Third-party open-source runtime images and tools
(KasmVNC, Neko, Squid, WireGuard, guacd, Fluent Bit, Traefik, Postgres, Redis) are used **unmodified**
under their respective licenses and are never linked into Asha's source.

<div align="center">
<br>

[![Star History Chart](https://api.star-history.com/svg?repos=Kalin0x0/Asha&type=Date)](https://star-history.com/#Kalin0x0/Asha&Date)

<br>

— built by **[Naiemi Group](https://github.com/Kalin0x0)** —

</div>
