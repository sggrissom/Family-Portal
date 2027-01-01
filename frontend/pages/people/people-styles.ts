import { block } from "vlens/css";

block(`
.people-page {
  max-width: 1040px;
  margin: 0 auto;
  padding: 24px 16px 48px;
}
`);

block(`
.people-hint,
.people-empty {
  margin: 0;
  color: var(--muted);
  font-size: 0.95rem;
}
`);

block(`
.people-group {
  margin-top: 24px;
}
`);

block(`
.people-group-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 34px;
  margin-bottom: 8px;
}
`);

block(`
.people-group-head h2 {
  margin: 0;
  font-size: 1.1rem;
}
`);

block(`
.people-group-head .btn,
.people-move-bar .btn {
  flex: none;
  width: auto;
}
`);

block(`
.people-list {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}
`);

block(`
.people-row {
  display: flex;
  align-items: center;
  gap: 12px;
  height: 100%;
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: var(--surface);
  color: var(--text);
  text-decoration: none;
  cursor: pointer;
}
`);

block(`
.people-row:hover {
  border-color: var(--accent);
}
`);

block(`
.people-row:has(input:checked) {
  border-color: var(--accent);
  background: var(--accent-soft);
}
`);

block(`
.people-row input {
  flex: none;
  width: 20px;
  height: 20px;
  margin: 0;
  accent-color: var(--primary-accent);
}
`);

block(`
.people-avatar {
  display: grid;
  flex: none;
  place-items: center;
  width: 44px;
  height: 44px;
  overflow: hidden;
  border-radius: 50%;
  background: var(--hover-bg);
  font-weight: 700;
}
`);

block(`
.people-avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
`);

block(`
.people-who {
  display: grid;
  min-width: 0;
  overflow-wrap: anywhere;
}
`);

block(`
.people-who span {
  color: var(--muted);
  font-size: 0.85rem;
}
`);

block(`
.people-move-bar {
  position: sticky;
  bottom: calc(var(--bottom-bar-space) + 12px);
  z-index: 10;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 16px;
  padding: 10px 14px;
  border: 1px solid var(--accent);
  border-radius: 12px;
  background: var(--surface);
}
`);

block(`
.people-move-bar > span {
  flex: 1;
  font-weight: 600;
  white-space: nowrap;
}
`);
