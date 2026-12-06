import { block } from "vlens/css";

block(`
.recap-container {
  max-width: 640px;
  margin: 0 auto;
  padding: 24px 16px 64px;
}
`);

block(`
.recap-page h1 {
  margin: 0 0 4px;
  font-size: clamp(1.5rem, 5vw, 2rem);
  line-height: 1.25;
}
`);

block(`
.recap-page p {
  margin: 0;
}
`);

block(`
.recap-meta {
  color: var(--muted);
}
`);

block(`
.recap-snapshot {
  display: inline-block;
  margin-top: 10px;
  padding: 2px 10px;
  border: 1px solid var(--border);
  border-radius: 999px;
  color: var(--muted);
  font-size: 0.875rem;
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
.recap-page .recap-footer-note {
  margin-top: 32px;
  color: var(--muted);
  font-size: 0.8rem;
  text-align: center;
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
.recap-event-photos {
  margin: 0 0 16px;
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
