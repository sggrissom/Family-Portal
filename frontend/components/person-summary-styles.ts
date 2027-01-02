import { block } from "vlens/css";

block(`
.person-summary-avatar {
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
.person-summary-avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
`);

block(`
.person-summary-who {
  display: grid;
  min-width: 0;
  overflow-wrap: anywhere;
}
`);

block(`
.person-summary-who span {
  color: var(--muted);
  font-size: 0.85rem;
}
`);

block(`
.person-summary-age {
  display: inline-block;
}
`);
