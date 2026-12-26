import { block } from "vlens/css";

block(`
.highlights-feature {
  display: grid;
  gap: 8px;
}
`);

block(`
.highlights-feature-poster {
  position: relative;
  display: block;
  width: 100%;
  aspect-ratio: 16 / 10;
  max-height: 70vh;
  max-height: 70svh;
  padding: 0;
  border: 0;
  border-radius: 8px;
  overflow: hidden;
  background: #000;
  color: var(--recap-ink);
  text-align: left;
  cursor: pointer;
  box-shadow: 0 24px 60px -24px rgba(0, 0, 0, 0.8);
}
`);

block(`
.highlights-feature-poster.is-portrait {
  aspect-ratio: 4 / 5;
}
`);

block(`
@media (min-width: 640px) {
  .highlights-feature-poster.is-portrait {
    aspect-ratio: 16 / 10;
  }
}
`);

block(`
.highlights-feature-poster img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: transform 0.8s ease;
}
`);

block(`
@media (hover: hover) {
  .highlights-feature-poster:not(:disabled):hover img {
    transform: scale(1.025);
  }
}
`);

block(`
.highlights-feature-shade {
  position: absolute;
  inset: 0;
  background: linear-gradient(to bottom, rgba(0, 0, 0, 0) 35%, rgba(12, 9, 7, 0.88));
}
`);

block(`
.highlights-feature-text {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  display: grid;
  grid-template-columns: auto 1fr;
  grid-template-rows: auto auto;
  column-gap: 16px;
  align-items: center;
  padding: 20px;
}
`);

block(`
.highlights-feature-play {
  grid-row: span 2;
  display: grid;
  place-items: center;
  width: 60px;
  height: 60px;
  border-radius: 50%;
  background: var(--recap-ink);
  color: #15110e;
  transition: transform 0.2s ease;
}
`);

block(`
.highlights-feature-poster:not(:disabled):active .highlights-feature-play {
  transform: scale(0.94);
}
`);

block(`
.highlights-feature-play svg {
  width: 26px;
  height: 26px;
  margin-left: 3px;
  fill: currentColor;
}
`);

block(`
.highlights-feature-label {
  font-family: var(--recap-display);
  font-size: clamp(1.25rem, 5vw, 1.625rem);
  font-weight: 600;
  line-height: 1.15;
}
`);

block(`
.highlights-feature-meta {
  margin-top: 2px;
  color: var(--recap-muted);
  font-size: 0.875rem;
  font-variant-numeric: tabular-nums;
}
`);

block(`
.highlights-feature-poster:disabled {
  cursor: default;
}
`);

block(`
.highlights-feature-poster:disabled .highlights-feature-play {
  opacity: 0.45;
}
`);

block(`
.highlights-feature-poster:focus-visible,
.highlights-tile:focus-visible,
.highlights-chip:focus-visible {
  outline: 2px solid var(--recap-accent);
  outline-offset: 3px;
}
`);

block(`
.highlights-note {
  color: var(--recap-faint);
  font-size: 0.8125rem;
}
`);

block(`
.highlights-gallery {
  display: grid;
  gap: 14px;
  scroll-margin-top: 16px;
}
`);

block(`
.highlights-gallery-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
}
`);

block(`
.highlights-gallery-count {
  color: var(--recap-faint);
  font-size: 0.8125rem;
  font-variant-numeric: tabular-nums;
}
`);

block(`
.highlights-chips {
  display: flex;
  gap: 8px;
  margin: 0 -20px;
  padding: 0 20px 2px;
  overflow-x: auto;
  scrollbar-width: none;
}
`);

block(`
.highlights-chips::-webkit-scrollbar {
  display: none;
}
`);

block(`
.highlights-chip {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  gap: 7px;
  min-height: 36px;
  padding: 6px 14px;
  border: 1px solid var(--recap-rule);
  border-radius: 999px;
  background: transparent;
  color: var(--recap-muted);
  font: inherit;
  font-size: 0.875rem;
  cursor: pointer;
  transition: background 0.2s ease, color 0.2s ease, border-color 0.2s ease;
}
`);

block(`
.highlights-chip:has(.recap-portrait) {
  padding-left: 6px;
}
`);

block(`
.highlights-chip[aria-pressed="true"] {
  border-color: var(--recap-ink);
  background: var(--recap-ink);
  color: #15110e;
}
`);

block(`
.highlights-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}
`);

block(`
@media (min-width: 520px) {
  .highlights-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
`);

block(`
@media (min-width: 720px) {
  .highlights-grid.is-portrait {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}
`);

block(`
.highlights-tile {
  position: relative;
  display: block;
  width: 100%;
  aspect-ratio: 16 / 9;
  padding: 0;
  border: 0;
  border-radius: 6px;
  overflow: hidden;
  background: var(--recap-raised);
  color: var(--recap-ink);
  text-align: left;
  cursor: pointer;
}
`);

block(`
.highlights-grid.is-portrait .highlights-tile {
  aspect-ratio: 3 / 4;
}
`);

block(`
.highlights-tile img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: transform 0.5s ease;
}
`);

block(`
@media (hover: hover) {
  .highlights-tile:not(:disabled):hover img {
    transform: scale(1.04);
  }
}
`);

block(`
.highlights-tile-shade {
  position: absolute;
  inset: 0;
  background: linear-gradient(to bottom, rgba(0, 0, 0, 0.25), rgba(0, 0, 0, 0) 30%, rgba(0, 0, 0, 0) 50%, rgba(10, 8, 6, 0.85));
}
`);

block(`
.highlights-tile-duration,
.highlights-tile-status {
  position: absolute;
  top: 7px;
  right: 7px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 7px;
  border-radius: 4px;
  background: rgba(10, 8, 6, 0.6);
  color: var(--recap-ink);
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
}
`);

block(`
.highlights-tile-seen {
  color: var(--recap-accent);
}
`);

block(`
.highlights-tile-title {
  position: absolute;
  left: 9px;
  right: 30px;
  bottom: 8px;
  display: -webkit-box;
  overflow: hidden;
  font-size: 0.8125rem;
  font-weight: 600;
  line-height: 1.25;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}
`);

block(`
.highlights-tile-play {
  position: absolute;
  right: 8px;
  bottom: 8px;
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  color: rgba(242, 232, 213, 0.85);
}
`);

block(`
.highlights-tile-play svg {
  width: 16px;
  height: 16px;
  fill: currentColor;
}
`);

block(`
.highlights-tile.is-watched img {
  opacity: 0.72;
}
`);

block(`
.highlights-tile.is-preparing {
  cursor: default;
}
`);

block(`
.highlights-tile.is-preparing img {
  opacity: 0.3;
  filter: grayscale(0.6);
}
`);

block(`
.highlights-tile.is-preparing .highlights-tile-status {
  color: var(--recap-muted);
}
`);

block(`
.highlights-player {
  position: fixed;
  inset: 0;
  z-index: 1100;
  display: flex;
  align-items: center;
  justify-content: center;
  background: #000;
  color: #f2e8d5;
  visibility: hidden;
  pointer-events: none;
  overscroll-behavior: contain;
  touch-action: pan-y;
  outline: none;
}
`);

block(`
.highlights-player.is-open {
  visibility: visible;
  pointer-events: auto;
}
`);

block(`
.highlights-video {
  width: 100%;
  height: 100%;
  object-fit: contain;
  background: #000;
}
`);

block(`
.highlights-video-poster {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: contain;
  background: #000;
  pointer-events: none;
}
`);

block(`
.highlights-top,
.highlights-bottom {
  position: absolute;
  left: 0;
  right: 0;
  transition: opacity 0.3s ease;
}
`);

block(`
.highlights-player:not(.shows-controls):not(:has(button:focus-visible)) .highlights-top,
.highlights-player:not(.shows-controls):not(:has(button:focus-visible)) .highlights-bottom {
  opacity: 0;
  pointer-events: none;
}
`);

block(`
.highlights-player:not(.shows-controls) {
  cursor: none;
}
`);

block(`
.highlights-top {
  top: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: max(8px, env(safe-area-inset-top)) 10px 28px;
  background: linear-gradient(to bottom, rgba(0, 0, 0, 0.7), rgba(0, 0, 0, 0));
}
`);

block(`
.highlights-position {
  font-size: 0.875rem;
  font-variant-numeric: tabular-nums;
  color: rgba(242, 232, 213, 0.8);
}
`);

block(`
.highlights-bottom {
  bottom: 0;
  display: grid;
  gap: 12px;
  padding: 40px 16px max(16px, env(safe-area-inset-bottom));
  background: linear-gradient(to top, rgba(0, 0, 0, 0.82), rgba(0, 0, 0, 0));
}
`);

block(`
.highlights-caption {
  max-width: 640px;
}
`);

block(`
.highlights-caption-title {
  margin: 0;
  font-family: var(--recap-display, Georgia, serif);
  font-size: 1.25rem;
  font-weight: 600;
  line-height: 1.2;
}
`);

block(`
.highlights-caption-people {
  margin: 2px 0 0;
  color: rgba(242, 232, 213, 0.72);
  font-size: 0.875rem;
}
`);

block(`
.highlights-segments {
  display: flex;
  gap: 3px;
  height: 3px;
}
`);

block(`
.highlights-segment {
  position: relative;
  flex: 1;
  overflow: hidden;
  border-radius: 2px;
  background: rgba(242, 232, 213, 0.25);
}
`);

block(`
.highlights-segment.is-skipped {
  background: rgba(242, 232, 213, 0.08);
}
`);

block(`
.highlights-segment > span {
  position: absolute;
  inset: 0;
  background: #f2e8d5;
  transform-origin: left center;
}
`);

block(`
.highlights-controls {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 28px;
}
`);

block(`
.highlights-icon-button {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: #f2e8d5;
  cursor: pointer;
}
`);

block(`
.highlights-icon-button svg {
  width: 26px;
  height: 26px;
  fill: currentColor;
}
`);

block(`
.highlights-icon-button.is-main {
  width: 60px;
  height: 60px;
  background: rgba(242, 232, 213, 0.95);
  color: #15110e;
}
`);

block(`
.highlights-icon-button.is-main svg {
  width: 28px;
  height: 28px;
}
`);

block(`
.highlights-icon-button:disabled {
  opacity: 0.3;
  cursor: default;
}
`);

block(`
.highlights-icon-button:focus-visible,
.highlights-text-button:focus-visible,
.highlights-pill:focus-visible,
.highlights-playlist-item:focus-visible {
  outline: 2px solid #f2e8d5;
  outline-offset: 2px;
}
`);

block(`
.highlights-text-button {
  min-height: 44px;
  padding: 0 10px;
  border: 0;
  background: transparent;
  color: #f2e8d5;
  font: inherit;
  font-size: 0.875rem;
  cursor: pointer;
}
`);

block(`
.highlights-end {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 18px;
  background: rgba(0, 0, 0, 0.6);
  text-align: center;
}
`);

block(`
.highlights-end p {
  margin: 0;
  font-family: var(--recap-display, Georgia, serif);
  font-size: 1.375rem;
}
`);

block(`
.highlights-end-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 10px;
}
`);

block(`
.highlights-pill {
  min-height: 44px;
  padding: 0 22px;
  border: 1px solid #f2e8d5;
  border-radius: 999px;
  background: #f2e8d5;
  color: #15110e;
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}
`);

block(`
.highlights-pill.is-quiet {
  background: transparent;
  color: #f2e8d5;
  font-weight: 400;
}
`);

block(`
.highlights-playlist {
  position: absolute;
  top: calc(max(8px, env(safe-area-inset-top)) + 52px);
  right: 0;
  bottom: 0;
  width: min(100%, 380px);
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 4px 0 max(16px, env(safe-area-inset-bottom));
  background: rgba(21, 17, 14, 0.96);
  border-top-left-radius: 12px;
  animation: highlights-sheet 0.25s ease-out;
}
`);

block(`
@keyframes highlights-sheet {
  from {
    transform: translateY(16px);
    opacity: 0;
  }
}
`);

block(`
@media (prefers-reduced-motion: reduce) {
  .highlights-playlist {
    animation: none;
  }
}
`);

block(`
.highlights-playlist ol {
  margin: 0;
  padding: 0;
  list-style: none;
}
`);

block(`
.highlights-playlist-item {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  padding: 8px 14px;
  border: 0;
  background: transparent;
  color: #f2e8d5;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
`);

block(`
.highlights-playlist-item[aria-current="true"] {
  background: rgba(242, 232, 213, 0.1);
}
`);

block(`
.highlights-playlist-item:disabled {
  opacity: 0.45;
  cursor: default;
}
`);

block(`
.highlights-playlist-thumb {
  position: relative;
  flex-shrink: 0;
  width: 44px;
  height: 56px;
  overflow: hidden;
  border-radius: 4px;
  background: #2a231d;
}
`);

block(`
.highlights-playlist-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
`);

block(`
.highlights-playlist-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
`);

block(`
.highlights-playlist-title {
  overflow: hidden;
  font-size: 0.9375rem;
  text-overflow: ellipsis;
  white-space: nowrap;
}
`);

block(`
.highlights-playlist-meta {
  color: rgba(242, 232, 213, 0.6);
  font-size: 0.8125rem;
  font-variant-numeric: tabular-nums;
}
`);
