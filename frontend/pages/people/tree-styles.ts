import { block } from "vlens/css";

block(`
.tree-page {
  --tree-gap: 24px;
  --tree-line: 2px solid var(--control-border);
  max-width: 1040px;
  margin: 0 auto;
  padding: 24px 16px 48px;
}
`);

block(`
.tree {
  margin-top: 24px;
}
`);

block(`
.tree ul {
  margin: 0;
  padding: 0;
  list-style: none;
}
`);

block(`
.tree .tree-parents,
.tree .tree-grandparents {
  display: grid;
  grid-template-columns: repeat(var(--columns), minmax(0, 1fr));
  align-items: end;
  gap: var(--tree-gap);
}
`);

block(`
.tree .tree-parents,
.tree-join {
  max-width: calc(var(--columns) * 380px);
  margin: 0 auto;
}
`);

block(`
.tree-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  width: 100%;
  max-width: 168px;
  margin: 0 auto;
  padding: 10px 8px;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: var(--surface);
  color: var(--text);
  text-align: center;
  text-decoration: none;
}
`);

block(`
.tree-card:hover {
  border-color: var(--accent);
}
`);

block(`
.tree-card:focus-visible {
  border-radius: 12px;
}
`);

block(`
.tree-card.former {
  border: 2px dashed var(--control-border);
}
`);

block(`
.tree-card.centered {
  border: 2px solid var(--accent);
  background: var(--accent-soft);
}
`);

block(`
.tree-card.centered .person-summary-avatar {
  width: 64px;
  height: 64px;
  font-size: 1.3rem;
}
`);

block(`
.tree-open {
  font-size: 0.85rem;
  font-weight: 600;
  text-decoration: underline;
}
`);

block(`
.tree-join {
  position: relative;
  height: 32px;
}
`);

block(`
.tree-join.former,
.tree-parents:has(.tree-join.former) .tree-join {
  height: 48px;
}
`);

block(`
.tree-join::before {
  content: "";
  position: absolute;
  top: 0;
  right: calc((100% - (var(--columns) - 1) * var(--tree-gap)) / (2 * var(--columns)));
  left: calc((100% - (var(--columns) - 1) * var(--tree-gap)) / (2 * var(--columns)));
  height: 16px;
  border: var(--tree-line);
  border-top: none;
}
`);

block(`
.tree-join::after {
  content: "";
  position: absolute;
  top: 16px;
  bottom: 0;
  left: calc(50% - 1px);
  border-left: var(--tree-line);
}
`);

block(`
.tree-join.former::before {
  border-bottom-style: dashed;
}
`);

block(`
.tree-join.former::after {
  top: 36px;
}
`);

block(`
.tree-join span {
  position: absolute;
  top: 20px;
  right: 0;
  left: 0;
  color: var(--muted);
  font-size: 0.75rem;
  line-height: 1;
  text-align: center;
  white-space: nowrap;
}
`);

block(`
.tree-level {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 168px minmax(0, 1fr);
  gap: var(--tree-gap);
}
`);

block(`
.tree-side {
  padding-bottom: 16px;
}
`);

block(`
.tree-side ul {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
`);

block(`
.tree-side.before ul {
  justify-content: flex-end;
}
`);

block(`
.tree-side li,
.tree-children li {
  flex: 0 0 132px;
}
`);

block(`
.tree-side .tree-partners {
  flex-direction: column;
  align-items: flex-start;
}
`);

block(`
.tree-side .tree-partners li {
  position: relative;
  flex: none;
  width: 100%;
  max-width: 132px;
}
`);

block(`
.tree-partners li::before {
  content: "";
  position: absolute;
  top: 40px;
  right: 100%;
  width: calc(var(--tree-gap) / 2);
  border-top: var(--tree-line);
}
`);

block(`
.tree-partners li:first-child::before {
  width: var(--tree-gap);
}
`);

block(`
.tree-partners li.former::before {
  border-top-style: dashed;
}
`);

block(`
.tree-partners li::after {
  content: "";
  position: absolute;
  top: 0;
  right: calc(100% + var(--tree-gap) / 2);
  bottom: -8px;
  border-left: var(--tree-line);
}
`);

block(`
.tree-partners li:first-child::after {
  top: 40px;
}
`);

block(`
.tree-partners li:last-child::after {
  bottom: calc(100% - 42px);
}
`);

block(`
.tree-partners li:only-child::after {
  content: none;
}
`);

block(`
.tree-center {
  display: flex;
  flex-direction: column;
  align-items: center;
}
`);

block(`
.tree-center.has-children::after {
  content: "";
  flex: 1;
  min-height: 24px;
  border-left: var(--tree-line);
}
`);

block(`
.tree .tree-children {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
  width: fit-content;
  margin: 0 auto;
  padding-top: 12px;
  border-top: var(--tree-line);
}
`);

block(`
.tree-alone {
  margin: 16px 0 0;
  color: var(--muted);
  text-align: center;
}
`);

block(`
.tree-add {
  margin-top: 32px;
  text-align: center;
}
`);

block(`
.tree-add h2,
.tree-off h2 {
  margin: 0 0 8px;
  font-size: 1.1rem;
}
`);

block(`
.tree-add > div {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
}
`);

block(`
.tree-add .btn,
.tree-off .btn {
  flex: none;
  width: auto;
}
`);

block(`
.tree-link {
  display: inline-block;
  padding: 12px;
  color: var(--text);
}
`);

block(`
.tree-off {
  margin-top: 32px;
}
`);

block(`
.tree-off p {
  margin: 0 0 8px;
  color: var(--muted);
  font-size: 0.95rem;
}
`);

block(`
.tree-off ul {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}
`);

block(`
.tree-off li {
  display: flex;
  align-items: center;
  gap: 8px;
  padding-right: 12px;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: var(--surface);
}
`);

block(`
.tree-off li:hover {
  border-color: var(--accent);
}
`);

block(`
.tree-off li > a:first-child {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 12px;
  min-width: 0;
  padding: 10px 0 10px 12px;
  color: var(--text);
  text-decoration: none;
}
`);

block(`
@media (max-width: 640px) {
  .tree-page {
    --tree-gap: 8px;
  }

  .tree-level {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr) minmax(0, 1fr);
  }

  .tree-side li {
    flex-basis: 100%;
  }

  .tree-children li {
    flex-basis: calc((100vw - 64px) / 3);
  }

  .tree-card {
    padding: 8px 2px;
  }

  .tree-add > div {
    display: grid;
    grid-template-columns: 1fr 1fr;
  }

  .tree-add .btn {
    min-height: 44px;
  }

  .tree-card .person-summary-who strong {
    font-size: 0.9rem;
  }

  .tree-card .person-summary-who span {
    font-size: 0.78rem;
  }
}
`);
