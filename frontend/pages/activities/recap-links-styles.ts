import { block } from "vlens/css";

block(`
.recap-links {
  display: grid;
  gap: 8px;
  padding-top: 12px;
  border-top: 1px solid var(--border);
}
`);

block(`
.recap-links h3 {
  margin: 0;
  font-size: 0.95rem;
}
`);

block(`
.recap-links h4 {
  margin: 4px 0;
  font-size: 0.9rem;
}
`);

block(`
.recap-links p {
  margin: 0;
}
`);

block(`
.recap-link-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
`);

block(`
.recap-link-expiry {
  display: flex;
  align-items: center;
  gap: 8px;
}
`);

block(`
.recap-link-created,
.recap-link-confirm {
  display: grid;
  gap: 8px;
}
`);

block(`
.recap-link-url {
  flex: 1 1 220px;
  min-width: 0;
  padding: 8px 10px;
  font-family: ui-monospace, monospace;
  font-size: 0.85rem;
}
`);

block(`
.recap-link-list ul {
  display: grid;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}
`);

block(`
.recap-link-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 10px;
  border: 1px solid var(--border);
  border-radius: 10px;
}
`);

block(`
.recap-link-item.is-expired {
  opacity: 0.7;
}
`);

block(`
.recap-link-item > div {
  flex: 1 1 auto;
  min-width: 0;
}
`);

block(`
.recap-link-item > .btn {
  flex: 0 0 auto;
  width: auto;
}
`);

block(`
.recap-link-media {
  display: grid;
  gap: 8px;
  margin-bottom: 12px;
}
`);

block(`
.recap-link-media h4 {
  margin: 0;
}
`);

block(`
.recap-link-media-group {
  margin: 0;
  padding: 0;
  border: 0;
}
`);

block(`
.recap-link-media-group legend {
  padding: 0;
  margin-bottom: 6px;
  font-size: 0.875rem;
  color: var(--muted);
}
`);

block(`
.recap-link-media-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
`);

block(`
.recap-link-media-item {
  position: relative;
  display: block;
  width: 72px;
  height: 72px;
  cursor: pointer;
}
`);

block(`
.recap-link-media-item img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  border-radius: 8px;
  border: 1px solid var(--border);
}
`);

block(`
.recap-link-media-item input {
  position: absolute;
  z-index: 1;
  top: 4px;
  left: 4px;
  margin: 0;
}
`);

block(`
.recap-link-media-item input:not(:checked) + img {
  opacity: 0.4;
}
`);

block(`
.recap-link-media-item.is-video::after {
  content: "\\25B6";
  position: absolute;
  right: 6px;
  bottom: 4px;
  color: #fff;
  font-size: 0.8rem;
  text-shadow: 0 0 3px rgba(0, 0, 0, 0.8);
  pointer-events: none;
}
`);

block(`
.recap-link-preview .share-dialog-note {
  margin-bottom: 6px;
}
`);

block(`
.recap-link-preview-none {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 72px;
  padding: 0 10px;
  border: 1px solid var(--border);
  border-radius: 8px;
  cursor: pointer;
}
`);

block(`
.recap-link-preview-none input {
  margin: 0;
}
`);

block(`
.recap-link-cover-preview {
  display: block;
  width: min(100%, 220px);
  aspect-ratio: 4 / 3;
  margin-bottom: 12px;
  border-radius: 8px;
  object-fit: cover;
}
`);

block(`
.recap-link-clips {
  list-style: none;
  margin: 8px 0 0;
  padding: 0;
  display: grid;
  gap: 6px;
}
`);

block(`
.recap-link-clip {
  display: grid;
  grid-template-columns: auto 64px 1fr auto;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  font-size: 0.875rem;
}
`);

block(`
.recap-link-clip img,
.recap-link-clip-poster {
  width: 64px;
  height: 36px;
  object-fit: cover;
  border-radius: 6px;
  border: 1px solid var(--border);
  background: var(--border);
}
`);

block(`
.recap-link-clip input:not(:checked) ~ * {
  opacity: 0.5;
}
`);

block(`
.recap-link-clip-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
`);

block(`
.recap-link-clip-length {
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
`);

block(`
.recap-link-video-picks {
  flex: 1 1 280px;
  min-width: 0;
}
`);

block(`
.recap-link-clip-people {
  display: block;
  color: var(--muted);
}
`);

block(`
.recap-link-framing .focus-picker {
  margin: 8px 0;
}
`);

block(`
.recap-link-order-list {
  margin: 8px 0;
  padding: 0;
  list-style: none;
  display: grid;
  gap: 6px;
  max-height: 22rem;
  overflow-y: auto;
}
`);

block(`
.recap-link-order-list li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
`);

block(`
.recap-link-order-feature {
  display: grid;
  grid-template-columns: auto 48px 1fr;
  align-items: center;
  gap: 8px;
  min-width: 0;
  font-size: 0.875rem;
  cursor: pointer;
}
`);

block(`
.recap-link-order-feature img,
.recap-link-order-feature .recap-link-clip-poster {
  width: 48px;
  height: 36px;
  object-fit: cover;
  border-radius: 6px;
  background: var(--border);
}
`);

block(`
.recap-link-order-moves {
  display: flex;
  gap: 4px;
  flex-shrink: 0;
}
`);

block(`
.recap-link-portraits small {
  display: block;
}
`);

block(`
.recap-link-page-preview {
  position: fixed;
  inset: 0;
  z-index: 2000;
  overflow-y: auto;
  overscroll-behavior: contain;
  background: #15110e;
}
`);

block(`
.recap-link-page-preview-bar {
  position: sticky;
  top: 0;
  z-index: 5;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 16px;
  background: #f3ead8;
  color: #1c1814;
  font-size: 0.875rem;
}
`);

block(`
.recap-link-page-preview .recap-shell {
  min-height: auto;
}
`);
