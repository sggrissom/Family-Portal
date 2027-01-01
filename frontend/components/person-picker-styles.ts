import { block } from "vlens/css";

block(`
.person-picker {
  min-width: 0;
  margin-bottom: 12px;
}
`);

block(`
.person-picker .person-chips {
  margin-bottom: 0;
  padding-bottom: 6px;
}
`);

block(`
.person-picker-toggle {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 40px;
  padding: 4px 2px;
  border: none;
  background: none;
  color: var(--accent);
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}
`);

block(`
.person-picker-toggle.open svg, .person-select-button.open svg {
  transform: rotate(180deg);
}
`);

block(`
.person-picker-more {
  padding-top: 4px;
}
`);

block(`
.person-picker .person-picker-search {
  width: 100%;
  min-height: 40px;
  margin-bottom: 8px;
  padding: 6px 12px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--bg);
  color: var(--text);
  font: inherit;
  font-size: 16px;
}
`);

block(`
.person-picker-list {
  max-height: 232px;
  overflow-y: auto;
}
`);

block(`
.person-picker-none {
  margin: 0;
  color: var(--muted);
  font-size: 0.9rem;
}
`);

block(`
.person-select {
  flex: 1;
  min-width: 8rem;
}
`);

block(`
.person-select-button {
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  min-height: 40px;
  padding: 6px 12px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--bg);
  color: var(--text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
`);

block(`
.person-select .person-picker {
  margin-top: 8px;
}
`);

block(`
.person-select .person-chips {
  flex-wrap: wrap;
}
`);
