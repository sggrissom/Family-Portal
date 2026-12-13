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
.recap-index {
  margin-bottom: 20px;
  padding: 12px 0;
  border-top: 1px solid var(--recap-rule);
  border-bottom: 1px solid var(--recap-rule);
}
`);

block(`
.recap-index-title {
  margin: 0 0 8px;
  font-size: 1rem;
}
`);

block(`
.recap-index-group {
  margin: 12px 0 2px;
  color: var(--recap-muted);
  font-size: 0.8125rem;
}
`);

block(`
.recap-index ol {
  display: grid;
  grid-template-columns: fit-content(50%) minmax(0, 1fr);
  gap: 2px;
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
  column-gap: 10px;
  padding: 6px 0;
  color: var(--recap-ink);
  text-decoration: none;
}
`);

block(`
.recap-index-name {
  font-weight: 600;
  text-decoration: underline;
  text-decoration-color: var(--recap-mint);
  text-underline-offset: 3px;
}
`);

block(`
.recap-index-details {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 2px 8px;
  min-width: 0;
  color: var(--recap-muted);
  font-size: 0.875rem;
}
`);

block(`
.recap-index-result {
  color: var(--recap-ink);
  font-variant-numeric: tabular-nums;
}
`);

block(`
.recap-index-media {
  display: inline-flex;
  align-items: center;
  gap: 3px;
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
  .recap-index {
    padding: 6px 0;
  }
  .recap-index ol {
    gap: 0;
  }
  .recap-index a {
    padding: 4px 0;
  }
  .recap-index-details,
  .recap-index-dancers {
    font-size: 0.8125rem;
  }
}
`);

block(`
.recap-day {
  margin: 20px 0 0;
  padding-bottom: 6px;
  border-bottom: 2px solid var(--recap-mint);
  color: var(--recap-green);
  font-size: 0.8125rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}
`);

block(`
.recap-day + .recap-routine {
  border-top: 0;
}
`);

block(`
.recap-routine {
  padding: 24px 0;
  border-top: 1px solid var(--recap-rule);
  scroll-margin-top: 16px;
}
`);

block(`
.recap-routine:last-child {
  padding-bottom: 8px;
}
`);

block(`
.recap-routine-title {
  margin: 0;
  font-family: var(--recap-display);
  font-size: clamp(1.4rem, 5.5vw, 1.75rem);
  font-weight: 700;
  line-height: 1.15;
  overflow-wrap: anywhere;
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
  font-weight: 700;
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
  margin-top: 14px;
}
`);

block(`
.recap-performance h3 {
  margin: 0 0 4px;
  color: var(--recap-muted);
  font-size: 0.9375rem;
  font-weight: 600;
}
`);

block(`
.recap-place {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  column-gap: 8px;
  margin-top: 4px;
  padding-left: 12px;
  border-left: 4px solid var(--recap-mint);
}
`);

block(`
.recap-place-rank {
  font-family: var(--recap-display);
  font-size: 3rem;
  font-weight: 700;
  line-height: 1;
  color: var(--recap-ink);
}
`);

block(`
.recap-place-field {
  font-size: 1.125rem;
  font-weight: 600;
  color: var(--recap-muted);
}
`);

block(`
.recap-place-detail {
  flex-basis: 100%;
  margin-top: 4px;
  color: var(--recap-green);
  font-weight: 600;
}
`);

block(`
.recap-page .recap-adjudication {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  column-gap: 8px;
  margin-top: 10px;
  color: var(--recap-green);
  font-size: 1.125rem;
  font-weight: 700;
}
`);

block(`
.recap-adjudication .recap-detail {
  font-size: 1rem;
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
  color: var(--recap-muted);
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
.recap-video {
  position: relative;
  aspect-ratio: 16 / 9;
  border-radius: 10px;
  overflow: hidden;
  background: var(--recap-ink);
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
  width: 72px;
  height: 72px;
  margin: -36px 0 0 -36px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: var(--recap-mint);
  box-shadow: 0 6px 24px rgba(0, 0, 0, 0.35);
  cursor: pointer;
}
`);

block(`
.recap-play::before {
  content: "";
  position: absolute;
  top: 50%;
  left: 50%;
  margin: -14px 0 0 -8px;
  border-style: solid;
  border-width: 14px 0 14px 24px;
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
  outline: 3px solid var(--recap-paper);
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
  color: var(--recap-paper);
  text-align: center;
}
`);

block(`
.recap-video-message span {
  color: rgba(251, 248, 243, 0.8);
}
`);

block(`
.recap-try-again {
  margin-top: 4px;
  padding: 8px 18px;
  border: 0;
  border-radius: 999px;
  background: var(--recap-mint);
  color: var(--recap-ink);
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}
`);

block(`
.recap-photos {
  display: flex;
  gap: 8px;
  margin-top: 12px;
  overflow-x: auto;
  padding-bottom: 4px;
  scroll-snap-type: x proximity;
}
`);

block(`
.recap-photo {
  flex: 0 0 auto;
  width: 104px;
  aspect-ratio: 4 / 5;
  padding: 0;
  border: 0;
  border-radius: 8px;
  overflow: hidden;
  background: var(--recap-rule);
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
}
`);

block(`
.recap-photo:focus-visible {
  outline: 2px solid var(--recap-green);
  outline-offset: 2px;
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

block(`
.recap-more-photos {
  margin-top: 8px;
}
`);

block(`
.recap-more-photos > summary {
  color: var(--recap-green);
  font-size: 0.875rem;
  cursor: pointer;
}
`);

block(`
.recap-introduction {
  line-height: 1.65;
  white-space: pre-wrap;
}
`);

block(`
.recap-cast {
  margin-block: 1rem;
}
`);

block(`
.recap-cast ul {
  padding: 0;
  margin: 0;
  list-style: none;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr));
  gap: 0.75rem 1rem;
}
`);

block(`
.recap-cast li span {
  display: block;
}
`);

block(`
.recap-highlights {
  margin-top: 24px;
}
`);

block(`
.recap-highlights-title {
  margin: 0 0 12px;
  font-family: var(--recap-display);
  font-size: clamp(1.4rem, 5.5vw, 1.75rem);
  font-weight: 700;
  line-height: 1.15;
}
`);

block(`
.recap-highlight-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 16px;
}
`);

block(`
.recap-highlight-title {
  margin: 6px 0 0;
  font-weight: 600;
  overflow-wrap: anywhere;
}
`);

block(`
.recap-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 16px;
}
`);

block(`
.recap-chip {
  padding: 6px 14px;
  border: 1px solid var(--recap-ink);
  border-radius: 999px;
  background: transparent;
  color: var(--recap-ink);
  font: inherit;
  cursor: pointer;
}
`);

block(`
.recap-chip[aria-pressed="true"] {
  background: var(--recap-ink);
  color: var(--recap-paper);
}
`);

block(`
.recap-highlight-stage {
  display: grid;
  gap: 12px;
  margin-bottom: 16px;
}
`);

block(`
.recap-play-all {
  justify-self: start;
  padding: 10px 22px;
  border: 0;
  border-radius: 999px;
  background: var(--recap-mint);
  color: var(--recap-ink);
  font: inherit;
  font-weight: 700;
  cursor: pointer;
}
`);

block(`
.recap-play-all:disabled {
  opacity: 0.6;
  cursor: progress;
}
`);

block(`
.recap-highlight-player {
  display: block;
  width: 100%;
  aspect-ratio: 16 / 9;
  border-radius: 10px;
  background: #000;
}
`);

block(`
.recap-highlight-player[hidden] {
  display: none;
}
`);
