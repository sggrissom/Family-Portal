import { block } from "vlens/css";

block(`
.video-clips {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}
`);

block(`
.video-clips-actions,
.clip-editor-row {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}
`);

block(`
.video-clip-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(14rem, 1fr));
  gap: 0.5rem;
}
`);

block(`
.video-clip-item {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  width: 100%;
  padding: 0.5rem;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface);
  color: var(--text);
  text-align: left;
  cursor: pointer;
}
`);

block(`
.video-clip-item[aria-pressed="true"] {
  border-color: var(--accent);
  background: var(--accent-soft);
}
`);

block(`
.video-clip-item:disabled {
  cursor: default;
  color: var(--muted);
}
`);

block(`
.video-clip-thumb {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 4rem;
  aspect-ratio: 16 / 9;
  flex: none;
  border-radius: 4px;
  overflow: hidden;
  background: var(--bg);
  color: var(--muted);
}
`);

block(`
.video-clip-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
`);

block(`
.video-clip-label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
`);

block(`
.video-clip-length {
  color: var(--muted);
  font-size: 0.875rem;
  font-variant-numeric: tabular-nums;
}
`);

block(`
.video-clip-list li {
  display: flex;
  flex-wrap: wrap;
  align-items: stretch;
  gap: 0.25rem;
}
`);

block(`
.video-clip-list .video-clip-item {
  flex: 1;
  width: auto;
  min-width: 0;
}
`);

block(`
.video-clip-copy {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0 0.6rem;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface);
  color: var(--muted);
  cursor: pointer;
}
`);

block(`
.video-clip-copy:hover {
  color: var(--text);
}
`);

block(`
.video-clip-copied {
  flex-basis: 100%;
  color: var(--muted);
  font-size: 0.8rem;
}
`);

block(`
.clip-editor {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  padding: 1rem;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface);
}
`);

block(`
.clip-editor h3 {
  margin: 0;
}
`);

block(`
.clip-timeline {
  position: relative;
  height: 2rem;
}
`);

block(`
.clip-timeline::before {
  content: "";
  position: absolute;
  left: 0;
  right: 0;
  top: 50%;
  height: 6px;
  transform: translateY(-50%);
  border-radius: 3px;
  background: var(--border);
}
`);

block(`
.clip-timeline-selection {
  position: absolute;
  top: 50%;
  height: 6px;
  transform: translateY(-50%);
  border-radius: 3px;
  background: var(--accent);
}
`);

block(`
.clip-timeline input[type="range"] {
  position: absolute;
  inset: 0;
  width: 100%;
  margin: 0;
  background: none;
  pointer-events: none;
  appearance: none;
  -webkit-appearance: none;
}
`);

block(`
.clip-timeline input[type="range"]::-webkit-slider-thumb {
  pointer-events: auto;
  -webkit-appearance: none;
  width: 1.1rem;
  height: 1.6rem;
  border-radius: 4px;
  border: 2px solid var(--accent);
  background: var(--surface);
  cursor: ew-resize;
}
`);

block(`
.clip-readouts {
  display: flex;
  gap: 1rem;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
`);

block(`
.clip-poster {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 0.5rem 1rem;
  font-variant-numeric: tabular-nums;
}
`);

block(`
.clip-poster-field {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  flex: 1;
  min-width: 12rem;
  max-width: 24rem;
}
`);

block(`
.clip-title-field {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  max-width: 24rem;
}
`);

block(`
.video-clip-people {
  flex-basis: 100%;
  display: flex;
  align-items: center;
  gap: 0.25rem;
  color: var(--text);
}
`);

block(`
.clip-people {
  border: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}
`);

block(`
.clip-people legend {
  padding: 0;
  margin-bottom: 0.25rem;
}
`);

block(`
.clip-people-group {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}
`);

block(`
.clip-people-heading {
  color: var(--muted);
  font-size: 0.85rem;
}
`);

block(`
.clip-people-options {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem 1rem;
}
`);

block(`
.clip-person {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  cursor: pointer;
}
`);

block(`
.clip-editor-error {
  color: var(--danger);
  margin: 0;
}
`);

block(`
.clip-timeline input[type="range"]:focus-visible::-webkit-slider-thumb {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
`);

block(`
.clip-edge {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
}
`);

block(`
.clip-edge-name {
  min-width: 2.5rem;
  font-weight: 600;
}
`);

block(`
.clip-edge-time {
  min-width: 4rem;
  text-align: center;
  font-variant-numeric: tabular-nums;
}
`);

block(`
.video-clip-meta {
  flex-basis: 100%;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  padding: 0.25rem 0.5rem 0;
  color: var(--muted);
  font-size: 0.85rem;
}
`);

block(`
.video-clip-manage {
  display: flex;
  gap: 0.75rem;
  margin-left: auto;
}
`);

block(`
.clip-poster-chooser {
  display: grid;
  gap: 0.75rem;
}
`);

block(`
.clip-filmstrip {
  display: grid;
  grid-template-columns: repeat(8, minmax(0, 1fr));
  gap: 3px;
}
`);

block(`
.clip-filmstrip-frame {
  padding: 0;
  border: 2px solid transparent;
  border-radius: 4px;
  overflow: hidden;
  background: #111;
  aspect-ratio: 9 / 16;
  cursor: pointer;
}
`);

block(`
.clip-filmstrip-frame canvas {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
`);

block(`
.clip-filmstrip-frame[aria-pressed="true"] {
  border-color: var(--accent);
}
`);

block(`
.clip-poster-hint {
  margin: 0;
  color: var(--muted);
  font-size: 0.8125rem;
}
`);
