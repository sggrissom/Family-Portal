import { block } from "vlens/css";

block(`
.recap-shell {
  --recap-bg: #15110e;
  --recap-raised: #1f1915;
  --recap-ink: #f2e8d5;
  --recap-muted: rgba(242, 232, 213, 0.66);
  --recap-faint: rgba(242, 232, 213, 0.42);
  --recap-rule: rgba(242, 232, 213, 0.13);
  --recap-accent: #d0a46a;
  --recap-accent-soft: rgba(208, 164, 106, 0.16);
  --recap-display: ui-serif, "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif;
  --bg: var(--recap-bg);
  --surface: var(--recap-raised);
  --text: var(--recap-ink);
  --muted: var(--recap-muted);
  --border: var(--recap-rule);
  --accent: var(--recap-accent);
  --accent-hover: var(--recap-accent);
  color-scheme: dark;
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  background:
    radial-gradient(120% 60% at 50% 0%, rgba(208, 164, 106, 0.08), transparent 70%),
    var(--recap-bg);
  color: var(--recap-ink);
  -webkit-font-smoothing: antialiased;
}
`);

block(`
.recap-shell[data-kind="theater"] {
  --recap-accent: #c8a45e;
  --recap-accent-soft: rgba(200, 164, 94, 0.16);
}
`);

block(`
.recap-shell[data-kind="dance"] {
  --recap-accent: #d9a3a0;
  --recap-accent-soft: rgba(217, 163, 160, 0.16);
}
`);

block(`
body:has(.recap-shell) {
  background: #15110e;
}
`);

block(`
html.recap-viewer-open body {
  position: fixed;
  left: 0;
  right: 0;
  overflow: hidden;
}
`);

block(`
.recap-container {
  flex: 1;
  width: 100%;
  max-width: 760px;
  margin: 0 auto;
  padding: 24px 20px 56px;
  box-sizing: border-box;
}
`);

block(`
.recap-page {
  display: flex;
  flex-direction: column;
  gap: 36px;
}
`);

block(`
.recap-page > * {
  animation: recap-rise 0.5s ease-out both;
}
`);

block(`
.recap-page > :nth-child(2) { animation-delay: 0.06s; }
`);

block(`
.recap-page > :nth-child(n + 3) { animation-delay: 0.12s; }
`);

block(`
@keyframes recap-rise {
  from {
    opacity: 0;
    transform: translateY(8px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}
`);

block(`
@media (prefers-reduced-motion: reduce) {
  .recap-page > * {
    animation: none;
  }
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
  font-size: clamp(2rem, 8vw, 3rem);
  font-weight: 600;
  line-height: 1.05;
  letter-spacing: -0.01em;
  text-wrap: balance;
}
`);

block(`
.recap-section-title {
  margin: 0;
  color: var(--recap-accent);
  font-family: inherit;
  font-size: 0.75rem;
  font-weight: 600;
  letter-spacing: 0.18em;
  text-transform: uppercase;
}
`);

block(`
.recap-cover {
  position: relative;
}
`);

block(`
.recap-cover:not(.recap-cover-photo) {
  padding-top: 24px;
}
`);

block(`
.recap-cover:not(.recap-cover-photo)::after {
  content: "";
  display: block;
  width: 56px;
  height: 1px;
  margin-top: 20px;
  background: var(--recap-accent);
}
`);

block(`
.recap-cover-photo {
  margin: -24px -20px 0;
}
`);

block(`
.recap-cover-image {
  position: relative;
  display: block;
  width: 100%;
  padding: 0;
  border: 0;
  background: #000;
  cursor: zoom-in;
}
`);

block(`
.recap-cover-image img {
  display: block;
  width: 100%;
  aspect-ratio: 16 / 10;
  max-height: 64vh;
  max-height: 64svh;
  object-fit: cover;
}
`);

block(`
.recap-cover-photo.is-portrait .recap-cover-image img {
  aspect-ratio: 4 / 5;
  max-height: 74vh;
  max-height: 74svh;
}
`);

block(`
.recap-cover-image::after {
  content: "";
  position: absolute;
  inset: 0;
  background: linear-gradient(
    to bottom,
    rgba(21, 17, 14, 0) 40%,
    rgba(21, 17, 14, 0.55) 70%,
    rgba(21, 17, 14, 0.96)
  );
}
`);

block(`
.recap-cover-photo .recap-cover-text {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  padding: 20px;
  pointer-events: none;
  text-shadow: 0 1px 12px rgba(0, 0, 0, 0.5);
}
`);

block(`
.recap-season {
  margin-bottom: 10px;
  color: var(--recap-accent);
  font-size: 0.75rem;
  font-weight: 600;
  letter-spacing: 0.18em;
  text-transform: uppercase;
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
  margin-top: 12px;
  color: var(--recap-ink);
}
`);

block(`
.recap-snapshot {
  display: inline-block;
  margin-top: 12px;
  color: var(--recap-faint);
  font-size: 0.8125rem;
  font-style: italic;
}
`);

block(`
.recap-introduction {
  font-family: var(--recap-display);
  font-size: 1.125rem;
  line-height: 1.6;
  color: var(--recap-ink);
  white-space: pre-wrap;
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
  padding: 24px 16px 40px;
  color: var(--recap-faint);
  font-size: 0.75rem;
  letter-spacing: 0.08em;
  text-align: center;
}
`);

block(`
.recap-cast {
  display: grid;
  gap: 14px;
}
`);

block(`
.recap-cast-title {
  margin: 0;
  color: var(--recap-accent);
  font-size: 0.75rem;
  font-weight: 600;
  letter-spacing: 0.16em;
  text-transform: uppercase;
}
`);

block(`
.recap-cast ul {
  margin: 0;
  padding: 0;
  list-style: none;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 15rem), 1fr));
  column-gap: 28px;
}
`);

block(`
.recap-cast li {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 44px;
  padding: 8px 0;
  border-bottom: 1px solid var(--recap-rule);
}
`);

block(`
.recap-cast-name {
  display: flex;
  flex-direction: column;
  min-width: 0;
  flex: 1;
}
`);

block(`
.recap-cast-name strong,
.recap-cast-link {
  font-family: var(--recap-display);
  font-size: 1.0625rem;
  font-weight: 600;
  color: var(--recap-ink);
}
`);

block(`
.recap-cast-link {
  align-self: flex-start;
  padding: 0;
  border: 0;
  background: none;
  text-align: left;
  text-decoration: underline;
  text-decoration-color: var(--recap-accent-soft);
  text-decoration-thickness: 1px;
  text-underline-offset: 4px;
  cursor: pointer;
}
`);

block(`
.recap-cast-link[aria-pressed="true"] {
  color: var(--recap-accent);
  text-decoration-color: var(--recap-accent);
}
`);

block(`
.recap-cast-role {
  color: var(--recap-muted);
  font-size: 0.875rem;
  font-style: italic;
}
`);

block(`
.recap-cast-watch {
  flex-shrink: 0;
  padding: 6px 0 6px 8px;
  border: 0;
  background: none;
  color: var(--recap-accent);
  font: inherit;
  font-size: 0.8125rem;
  cursor: pointer;
  white-space: nowrap;
}
`);

block(`
.recap-portrait {
  position: relative;
  flex-shrink: 0;
  overflow: hidden;
  border-radius: 50%;
  background: var(--recap-raised);
}
`);

block(`
.recap-portrait.is-large {
  width: 40px;
  height: 40px;
}
`);

block(`
.recap-portrait.is-small {
  width: 22px;
  height: 22px;
}
`);

block(`
.recap-portrait img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
`);

block(`
.recap-index {
  padding: 4px 0;
}
`);

block(`
.recap-index-title {
  margin: 0 0 10px;
  color: var(--recap-accent);
  font-size: 0.75rem;
  font-weight: 600;
  letter-spacing: 0.18em;
  text-transform: uppercase;
}
`);

block(`
.recap-index-group {
  margin: 14px 0 2px;
  color: var(--recap-faint);
  font-size: 0.75rem;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}
`);

block(`
.recap-index ol {
  display: grid;
  grid-template-columns: fit-content(50%) minmax(0, 1fr);
  gap: 0;
  margin: 0;
  padding: 0;
  list-style: none;
}
`);

block(`
.recap-index li,
.recap-index a {
  display: grid;
  grid-column: 1 / -1;
  grid-template-columns: subgrid;
  align-items: baseline;
}
`);

block(`
.recap-index a {
  column-gap: 12px;
  padding: 8px 0;
  border-bottom: 1px solid var(--recap-rule);
  color: var(--recap-ink);
  text-decoration: none;
}
`);

block(`
.recap-index-name {
  font-family: var(--recap-display);
  font-weight: 600;
}
`);

block(`
.recap-index-details {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 2px 10px;
  min-width: 0;
  color: var(--recap-muted);
  font-size: 0.875rem;
}
`);

block(`
.recap-index-result {
  color: var(--recap-accent);
  font-variant-numeric: tabular-nums;
}
`);

block(`
.recap-index-media {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  color: var(--recap-faint);
}
`);

block(`
.recap-index-dancers {
  overflow: hidden;
  color: var(--recap-muted);
  font-size: 0.875rem;
  text-overflow: ellipsis;
  white-space: nowrap;
}
`);

block(`
@media (max-width: 600px) {
  .recap-index a {
    padding: 6px 0;
  }
  .recap-index-details,
  .recap-index-dancers {
    font-size: 0.8125rem;
  }
}
`);

block(`
.recap-day {
  margin: 8px 0 -20px;
  color: var(--recap-accent);
  font-size: 0.75rem;
  font-weight: 600;
  letter-spacing: 0.18em;
  text-transform: uppercase;
}
`);

block(`
.recap-routine {
  padding-top: 28px;
  border-top: 1px solid var(--recap-rule);
  scroll-margin-top: 16px;
}
`);

block(`
.recap-routine-title {
  margin: 0;
  font-family: var(--recap-display);
  font-size: clamp(1.5rem, 6vw, 2rem);
  font-weight: 600;
  line-height: 1.12;
  overflow-wrap: anywhere;
}
`);

block(`
.recap-routine > .recap-cast {
  margin-top: 16px;
}
`);

block(`
.recap-byline {
  margin-top: 8px;
  color: var(--recap-muted);
}
`);

block(`
.recap-dancers {
  color: var(--recap-ink);
  font-weight: 600;
}
`);

block(`
.recap-run {
  margin-top: 8px;
  font-weight: 600;
}
`);

block(`
.recap-performance {
  margin-top: 18px;
}
`);

block(`
.recap-performance h3 {
  margin: 0 0 6px;
  color: var(--recap-muted);
  font-size: 0.875rem;
  font-weight: 600;
  letter-spacing: 0.04em;
}
`);

block(`
.recap-place {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  column-gap: 10px;
  margin-top: 6px;
}
`);

block(`
.recap-place-rank {
  font-family: var(--recap-display);
  font-size: 3.25rem;
  font-weight: 600;
  line-height: 1;
  color: var(--recap-accent);
}
`);

block(`
.recap-place-field {
  font-size: 1.0625rem;
  color: var(--recap-muted);
}
`);

block(`
.recap-place-detail {
  flex-basis: 100%;
  margin-top: 6px;
  color: var(--recap-ink);
}
`);

block(`
.recap-page .recap-adjudication {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  column-gap: 8px;
  margin-top: 10px;
  color: var(--recap-accent);
  font-family: var(--recap-display);
  font-size: 1.1875rem;
  font-weight: 600;
}
`);

block(`
.recap-adjudication .recap-detail {
  font-family: system-ui, sans-serif;
  font-size: 0.9375rem;
  font-weight: 400;
}
`);

block(`
.recap-results {
  margin: 10px 0 0;
  padding: 0;
  list-style: none;
}
`);

block(`
.recap-result-row {
  display: flex;
  flex-wrap: wrap;
  column-gap: 8px;
  padding: 8px 0;
  border-top: 1px solid var(--recap-rule);
}
`);

block(`
.recap-result-row:first-child {
  border-top: 0;
}
`);

block(`
.recap-result {
  font-weight: 600;
  overflow-wrap: anywhere;
}
`);

block(`
.recap-detail {
  color: var(--recap-muted);
}
`);

block(`
.recap-page .recap-no-results {
  color: var(--recap-faint);
  font-style: italic;
}
`);

block(`
.recap-videos {
  display: grid;
  gap: 12px;
  margin-top: 16px;
}
`);

block(`
.recap-video-item {
  display: grid;
  justify-items: center;
}
`);

block(`
.recap-download {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  padding: 0 8px;
  color: var(--recap-accent);
  font-size: 0.875rem;
  text-underline-offset: 0.2em;
}
`);

block(`
.recap-event-media {
  display: grid;
  gap: 14px;
}
`);

block(`
.recap-event-media .recap-videos {
  margin-top: 0;
}
`);

block(`
.recap-video {
  position: relative;
  justify-self: center;
  width: 100%;
  aspect-ratio: 16 / 9;
  border-radius: 6px;
  overflow: hidden;
  background: #000;
}
`);

block(`
.recap-video video,
.recap-video img {
  position: absolute;
  inset: 0;
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
`);

block(`
.recap-video video[controls] {
  object-fit: contain;
  background: #000;
}
`);

block(`
.recap-play {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 64px;
  height: 64px;
  margin: -32px 0 0 -32px;
  padding: 0;
  border: 1px solid rgba(242, 232, 213, 0.55);
  border-radius: 50%;
  background: rgba(21, 17, 14, 0.45);
  backdrop-filter: blur(6px);
  -webkit-backdrop-filter: blur(6px);
  cursor: pointer;
}
`);

block(`
.recap-play::before {
  content: "";
  position: absolute;
  top: 50%;
  left: 50%;
  margin: -11px 0 0 -6px;
  border-style: solid;
  border-width: 11px 0 11px 18px;
  border-color: transparent transparent transparent var(--recap-ink);
}
`);

block(`
.recap-play:disabled {
  opacity: 0.6;
  cursor: progress;
}
`);

block(`
.recap-play:focus-visible {
  outline: 2px solid var(--recap-accent);
  outline-offset: 3px;
}
`);

block(`
.recap-video-soon img {
  opacity: 0.25;
}
`);

block(`
.recap-video-message {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 16px;
  color: var(--recap-ink);
  text-align: center;
}
`);

block(`
.recap-video-message span {
  color: var(--recap-muted);
}
`);

block(`
.recap-try-again {
  margin-top: 4px;
  padding: 8px 18px;
  border: 1px solid var(--recap-accent);
  border-radius: 999px;
  background: transparent;
  color: var(--recap-accent);
  font: inherit;
  cursor: pointer;
}
`);

block(`
.recap-photos {
  display: flex;
  gap: 6px;
  margin-top: 14px;
  overflow-x: auto;
  padding-bottom: 4px;
  scroll-snap-type: x proximity;
}
`);

block(`
.recap-photo {
  flex: 0 0 auto;
  width: 120px;
  aspect-ratio: 4 / 5;
  padding: 0;
  border: 0;
  border-radius: 4px;
  overflow: hidden;
  background: var(--recap-raised);
  cursor: zoom-in;
  scroll-snap-align: start;
}
`);

block(`
.recap-photo img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  transition: transform 0.4s ease, opacity 0.3s ease;
}
`);

block(`
@media (hover: hover) {
  .recap-photo:hover img {
    transform: scale(1.03);
  }
}
`);

block(`
.recap-photo:focus-visible {
  outline: 2px solid var(--recap-accent);
  outline-offset: 2px;
}
`);

block(`
.recap-event-photos {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
  margin-top: 0;
  overflow: visible;
}
`);

block(`
@media (min-width: 640px) {
  .recap-event-photos {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
`);

block(`
.recap-event-photos .recap-photo {
  width: auto;
  aspect-ratio: 4 / 3;
}
`);

block(`
.recap-event-photos .recap-photo.is-portrait {
  aspect-ratio: 3 / 4;
  grid-row: span 2;
}
`);

block(`
.recap-more-photos {
  margin-top: 8px;
}
`);

block(`
.recap-more-photos > summary {
  color: var(--recap-accent);
  font-size: 0.875rem;
  cursor: pointer;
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
  padding: 56px 12px 24px;
  background: rgba(10, 8, 6, 0.97);
  animation: recap-fade 0.2s ease-out;
  overscroll-behavior: contain;
}
`);

block(`
@keyframes recap-fade {
  from {
    opacity: 0;
  }
}
`);

block(`
.recap-viewer img {
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
  animation: recap-fade 0.25s ease-out;
}
`);

block(`
.recap-viewer-bar {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: max(10px, env(safe-area-inset-top)) 12px 10px;
}
`);

block(`
.recap-viewer-close {
  padding: 8px 14px;
  border: 1px solid rgba(242, 232, 213, 0.3);
  border-radius: 999px;
  background: transparent;
  color: #f2e8d5;
  font: inherit;
  font-size: 0.875rem;
  text-decoration: none;
  cursor: pointer;
}
`);

block(`
.recap-viewer-count {
  color: rgba(242, 232, 213, 0.7);
  font-size: 0.8125rem;
  font-variant-numeric: tabular-nums;
}
`);

block(`
.recap-viewer-step {
  position: absolute;
  top: 50%;
  width: 44px;
  height: 64px;
  margin-top: -32px;
  border: 0;
  background: transparent;
  color: rgba(242, 232, 213, 0.75);
  font-size: 2.5rem;
  line-height: 1;
  cursor: pointer;
}
`);

block(`
.recap-viewer-step:disabled {
  opacity: 0.2;
}
`);

block(`
.recap-viewer-step.is-previous {
  left: 4px;
}
`);

block(`
.recap-viewer-step.is-next {
  right: 4px;
}
`);

block(`
@media (hover: none) {
  .recap-viewer-step {
    display: none;
  }
}
`);
