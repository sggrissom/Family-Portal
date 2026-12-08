import { block } from "vlens/css";

block(`
.recap-shell {
  --recap-paper: #fbf8f3;
  --recap-ink: #1f2328;
  --recap-muted: #5c6066;
  --recap-rule: #e6e0d6;
  --recap-mint: #69db7c;
  --recap-green: #1f7a4d;
  --recap-display: ui-serif, "Iowan Old Style", "Palatino Linotype", Georgia, serif;
  --bg: var(--recap-paper);
  --surface: #ffffff;
  --text: var(--recap-ink);
  --muted: var(--recap-muted);
  --border: var(--recap-rule);
  --accent: var(--recap-green);
  --accent-hover: var(--recap-green);
  color-scheme: light;
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  background: var(--recap-paper);
  color: var(--recap-ink);
}
`);

block(`
body:has(.recap-shell) {
  background: #fbf8f3;
}
`);

block(`
.recap-container {
  flex: 1;
  width: 100%;
  max-width: 640px;
  margin: 0 auto;
  padding: 24px 16px 48px;
  box-sizing: border-box;
}
`);

block(`
.recap-page p {
  margin: 0;
}
`);

block(`
.recap-meta {
  color: var(--recap-muted);
}
`);

block(`
.recap-title {
  margin: 0;
  font-family: var(--recap-display);
  font-size: clamp(1.75rem, 7vw, 2.5rem);
  font-weight: 700;
  line-height: 1.1;
  letter-spacing: -0.01em;
}
`);

block(`
.recap-cover {
  position: relative;
  margin-bottom: 20px;
}
`);

block(`
.recap-cover:not(.recap-cover-photo)::after {
  content: "";
  display: block;
  width: 48px;
  height: 4px;
  margin-top: 16px;
  border-radius: 2px;
  background: var(--recap-mint);
}
`);

block(`
.recap-cover-photo {
  margin: -24px -16px 20px;
  color: #fff;
}
`);

block(`
.recap-cover-image {
  position: relative;
  display: block;
  width: 100%;
  padding: 0;
  border: 0;
  background: var(--recap-ink);
  cursor: zoom-in;
}
`);

block(`
.recap-cover-image img {
  display: block;
  width: 100%;
  aspect-ratio: 4 / 3;
  max-height: 48vh;
  object-fit: cover;
}
`);

block(`
.recap-cover-image::after {
  content: "";
  position: absolute;
  inset: 0;
  background: linear-gradient(to bottom, rgba(0, 0, 0, 0) 35%, rgba(0, 0, 0, 0.72));
}
`);

block(`
.recap-cover-photo .recap-cover-text {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  padding: 16px;
  pointer-events: none;
  text-shadow: 0 1px 8px rgba(0, 0, 0, 0.45);
}
`);

block(`
.recap-season {
  margin-bottom: 6px;
  color: var(--recap-green);
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}
`);

block(`
.recap-cover-photo .recap-season {
  color: #fff;
}
`);

block(`
.recap-cover-line {
  margin-top: 4px;
  color: var(--recap-muted);
}
`);

block(`
.recap-page .recap-cover-text > .recap-cover-line:first-of-type {
  margin-top: 8px;
  color: inherit;
  font-weight: 600;
}
`);

block(`
.recap-cover-photo .recap-cover-line {
  color: rgba(255, 255, 255, 0.9);
}
`);

block(`
.recap-snapshot {
  display: inline-block;
  margin-top: 10px;
  padding: 2px 10px;
  border: 1px solid var(--recap-rule);
  border-radius: 999px;
  color: var(--recap-muted);
  font-size: 0.8125rem;
}
`);

block(`
.recap-cover-photo .recap-snapshot {
  border-color: rgba(255, 255, 255, 0.6);
  color: #fff;
}
`);

block(`
.recap-event-media {
  margin-bottom: 20px;
}
`);

block(`
.recap-event-media > :first-child {
  margin-top: 0;
}
`);

block(`
.recap-unavailable {
  padding-top: 32px;
}
`);

block(`
.recap-unavailable .recap-meta {
  margin-top: 12px;
}
`);

block(`
.recap-footer {
  padding: 16px 16px 32px;
  color: var(--recap-muted);
  font-size: 0.8125rem;
  text-align: center;
}
`);

block(`
.recap-routine {
  margin-top: 16px;
  padding: 16px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 12px;
}
`);

block(`
.recap-routine h2 {
  margin: 0 0 2px;
  font-size: 1.15rem;
}
`);

block(`
.recap-performance {
  margin-top: 10px;
}
`);

block(`
.recap-performance h3 {
  margin: 0 0 2px;
  color: var(--muted);
  font-size: 0.95rem;
  font-weight: 600;
}
`);

block(`
.recap-results {
  margin: 4px 0 0;
  padding-left: 20px;
}
`);

block(`
.recap-results li {
  margin: 2px 0;
}
`);

block(`
.recap-result {
  color: var(--accent);
  font-weight: 600;
}
`);

block(`
.recap-detail {
  color: var(--muted);
}
`);

block(`
.recap-videos {
  display: grid;
  gap: 10px;
  margin-top: 10px;
}
`);

block(`
.recap-video {
  border: 1px solid var(--border);
  border-radius: 8px;
  overflow: hidden;
  background: #000;
}
`);

block(`
.recap-video video,
.recap-video img {
  display: block;
  width: 100%;
  max-height: 70vh;
  object-fit: contain;
}
`);

block(`
.recap-video-soon {
  display: grid;
  gap: 4px;
  padding: 24px 16px;
  background: var(--surface);
  color: var(--muted);
  text-align: center;
}
`);

block(`
.recap-photos {
  display: flex;
  gap: 8px;
  margin-top: 10px;
  overflow-x: auto;
  padding-bottom: 4px;
}
`);

block(`
.recap-photo {
  flex: 0 0 auto;
  width: 96px;
  height: 96px;
  padding: 0;
  border: 1px solid var(--border);
  border-radius: 8px;
  overflow: hidden;
  background: var(--surface);
  cursor: zoom-in;
}
`);

block(`
.recap-photo img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
`);

block(`
.recap-viewer {
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: rgba(0, 0, 0, 0.9);
}
`);

block(`
.recap-viewer img {
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
}
`);

block(`
.recap-viewer-close {
  position: absolute;
  top: 12px;
  right: 12px;
  padding: 6px 12px;
  border: 0;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.9);
  color: #111;
  font: inherit;
  cursor: pointer;
}
`);
