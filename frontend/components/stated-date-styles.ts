import { block } from "vlens/css";

block(`
.stated-date {
  border: 0;
  margin: 0;
  padding: 0;
  min-width: 0;
}
`);

block(`
.stated-date legend {
  padding: 0;
  margin-bottom: 8px;
  color: var(--text);
  font-weight: 600;
}
`);

block(`
.stated-date-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
}
`);

block(`
.stated-date-row > input,
.stated-date-row > select {
  flex: 1 1 130px;
  width: auto;
  min-width: 0;
}
`);

block(`
.stated-date-inexact {
  padding: 4px 0;
  border: 0;
  background: none;
  color: var(--accent);
  font: inherit;
  font-size: 0.9rem;
  cursor: pointer;
}
`);

block(`
.stated-date-inexact:hover {
  text-decoration: underline;
}
`);
