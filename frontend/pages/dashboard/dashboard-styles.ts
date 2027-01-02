import { block } from "vlens/css";

block(`
.home-container {
  max-width: 760px;
  margin: 0 auto;
  padding: 20px 16px 40px;
}
`);

block(`
.home-page {
  display: grid;
  gap: 24px;
}
`);

block(`
.home-greeting {
  margin: 0;
  font-size: 1.3rem;
}
`);

block(`
.family-strip-wrap {
  position: relative;
  min-width: 0;
}
`);

block(`
.family-strip-wrap.more-after .family-strip {
  mask-image: linear-gradient(to right, #000 calc(100% - 56px), transparent);
}
`);

block(`
.family-strip-wrap.more-before .family-strip {
  mask-image: linear-gradient(to left, #000 calc(100% - 56px), transparent);
}
`);

block(`
.family-strip-wrap.more-before.more-after .family-strip {
  mask-image: linear-gradient(
    to right,
    transparent,
    #000 56px,
    #000 calc(100% - 56px),
    transparent
  );
}
`);

block(`
.family-strip-scroll {
  position: absolute;
  top: 18px;
  display: none;
  place-items: center;
  width: 32px;
  height: 32px;
  border: 1px solid var(--border);
  border-radius: 50%;
  background: var(--surface);
  color: var(--text);
  cursor: pointer;
  box-shadow: 0 2px 8px rgba(15, 23, 42, 0.15);
}
`);

block(`
.family-strip-scroll.prev {
  left: -6px;
}
`);

block(`
.family-strip-scroll.next {
  right: -6px;
}
`);

block(`
.family-strip-wrap.more-before .family-strip-scroll.prev,
.family-strip-wrap.more-after .family-strip-scroll.next {
  display: grid;
}
`);

block(`
.family-strip {
  display: flex;
  gap: 14px;
  overflow-x: auto;
  padding: 2px 2px 6px;
  scrollbar-width: none;
}
`);

block(`
.family-strip-person {
  display: grid;
  flex-shrink: 0;
  justify-items: center;
  align-content: start;
  gap: 4px;
  width: 76px;
  color: var(--text);
  text-align: center;
  text-decoration: none;
}
`);

block(`
.family-strip-avatar {
  display: grid;
  place-items: center;
  width: 64px;
  height: 64px;
  overflow: hidden;
  border: 2px solid var(--border);
  border-radius: 50%;
  background: var(--surface);
  font-size: 1.4rem;
  font-weight: 700;
}
`);

block(`
.family-strip-person:hover .family-strip-avatar {
  border-color: var(--accent);
}
`);

block(`
.family-strip-avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
`);

block(`
.family-strip-person.pregnancy .family-strip-avatar {
  border-style: dashed;
  border-color: var(--accent);
}
`);

block(`
.family-strip-name {
  max-width: 100%;
  overflow: hidden;
  font-size: 0.85rem;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}
`);

block(`
.family-strip-age {
  color: var(--muted);
  font-size: 0.75rem;
}
`);

block(`
.family-strip-add .family-strip-avatar {
  border-style: dashed;
  color: var(--muted);
}
`);

block(`
.family-strip-add .family-strip-name,
.family-strip-more .family-strip-name {
  color: var(--muted);
  font-weight: 500;
  white-space: normal;
}
`);

block(`
.family-strip-more .family-strip-avatar {
  color: var(--muted);
}
`);

block(`
.home-choose {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 16px;
  border: 1px solid var(--border);
  border-radius: 14px;
  background: var(--surface);
  color: var(--text);
  text-decoration: none;
}
`);

block(`
.home-choose:hover {
  border-color: var(--accent);
}
`);

block(`
.home-choose > span {
  display: grid;
  gap: 4px;
}
`);

block(`
.home-choose > span > span {
  color: var(--muted);
}
`);

block(`
.home-more-family {
  justify-self: start;
  color: var(--accent);
  font-weight: 600;
  text-decoration: none;
}
`);

block(`
.home-nudges {
  display: grid;
  gap: 8px;
}
`);

block(`
.home-nudge {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 4px 4px 14px;
  border: 1px solid var(--surface-alt-border);
  border-radius: 12px;
  background: var(--surface-alt);
}
`);

block(`
.home-nudge a {
  flex: 1;
  padding: 8px 0;
  color: var(--text);
  font-weight: 600;
  text-decoration: none;
}
`);

block(`
.home-nudge-dismiss {
  width: 36px;
  height: 36px;
  border: none;
  border-radius: 50%;
  background: transparent;
  color: var(--muted);
  font-size: 1.2rem;
  cursor: pointer;
}
`);

block(`
.home-nudge-dismiss:hover {
  background: var(--hover-bg);
}
`);

block(`
.home-section {
  display: grid;
  gap: 12px;
}
`);

block(`
.home-section h2 {
  margin: 0;
  font-size: 1.1rem;
}
`);

block(`
.home-section-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
}
`);

block(`
.home-section-head a {
  color: var(--accent);
  font-weight: 600;
  text-decoration: none;
}
`);

block(`
.home-seasons {
  display: grid;
  gap: 10px;
}
`);

block(`
.home-season {
  display: grid;
  gap: 8px;
  padding: 14px;
  border: 1px solid var(--border);
  border-radius: 14px;
  background: var(--surface);
}
`);

block(`
.home-season-name {
  color: var(--text);
  font-weight: 700;
  text-decoration: none;
}
`);

block(`
.home-season-event {
  color: var(--muted);
  text-decoration: none;
}
`);

block(`
.home-season-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
`);

block(`
.home-on-this-day {
  display: grid;
  gap: 14px;
}
`);

block(`
.home-year {
  display: grid;
  gap: 8px;
}
`);

block(`
.home-year h3 {
  margin: 0;
  color: var(--muted);
  font-size: 0.8rem;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}
`);

block(`
.home-year-photos {
  display: flex;
  gap: 6px;
  overflow-x: auto;
  scrollbar-width: none;
}
`);

block(`
.home-year-photos img {
  width: 96px;
  height: 96px;
  flex-shrink: 0;
  object-fit: cover;
  border-radius: 10px;
}
`);

block(`
.home-empty {
  margin: 0;
  color: var(--muted);
}
`);

block(`
.family-strip-family {
  flex-shrink: 0;
  align-self: center;
  min-width: min-content;
  max-width: 72px;
  padding-left: 10px;
  border-left: 1px solid var(--border);
  color: var(--muted);
  font-size: 0.75rem;
  font-weight: 600;
  line-height: 1.2;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
`);

block(`
.family-strip-family:first-child {
  padding-left: 0;
  border-left: none;
}
`);

block(`
.home-added {
  display: grid;
  gap: 8px;
  margin-top: 16px;
}
`);

block(`
.home-added h3 {
  margin: 0;
  color: var(--muted);
  font-size: 0.95rem;
}
`);

block(`
.home-chores h2 {
  color: var(--muted);
  font-size: 0.95rem;
}
`);

block(`
.home-chores .home-nudge {
  border-color: var(--border);
  background: transparent;
}
`);
