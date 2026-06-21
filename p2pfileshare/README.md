# SwiftSend — Peer-to-Peer File Transfer

Send files **directly** browser-to-browser with **end-to-end encryption**.
No servers store your files, no database, no size limits — files stream
directly between the two devices over WebRTC.

## Features

- 🔒 **End-to-end encrypted** (AES-256-GCM, per-transfer key)
- 🌐 **Peer-to-peer** (WebRTC DataChannel) — files never touch a server
- 🔗 **One-click sharing** via link or QR code (receiver auto-connects)
- 📦 **Large file support** (10–50 GB) with chunked streaming + backpressure
- 💾 Optional direct-to-disk streaming for huge files (Chrome / Edge)

## How it works

1. **Sender** picks a file → gets a shareable link + QR code.
2. **Receiver** opens the link (or scans the QR) → connects automatically.
3. The file streams **directly** between the two browsers, encrypted.

Only tiny connection-setup messages (WebRTC offers/answers) pass through a
public MQTT broker for signaling. **No file data ever goes through a server.**

> ⚠️ Both people must keep their browser tab open during the transfer, and
> both should be online at the same time. Works best on the same network or
> with compatible NAT types.

## Run locally

```bash
npm install
npm run dev
```

## Build for production

```bash
npm run build
```

This produces a single self-contained file: `dist/index.html`.

## Deploy (free)

The build is one self-contained HTML file, so hosting is trivial. It **must**
be served over **HTTPS** (required by WebRTC and the Web Crypto API).

### Netlify Drop (easiest)
1. Run `npm run build`.
2. Go to https://app.netlify.com/drop and drag the `dist` folder onto the page.

### Vercel
1. Push this repo to GitHub.
2. Import it at https://vercel.com (auto-detects Vite). Deploy.

### GitHub Pages
1. Push this repo to GitHub.
2. Repo **Settings → Pages → Source: GitHub Actions**.
3. The included `.github/workflows/deploy.yml` builds and deploys automatically
   on every push to `main`.

## Tech

React • Vite • Tailwind CSS • WebRTC • MQTT (signaling) • Web Crypto API
