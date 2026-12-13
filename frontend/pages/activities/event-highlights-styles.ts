import { block } from "vlens/css";

block(`
.event-highlight-sets {
  display: grid;
  gap: 16px;
}
`);

block(`
.event-highlight-set {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 8px;
  padding: 12px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface);
}
`);

block(`
.event-highlight-set-head,
.event-highlights-player-head {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 8px;
}
`);

block(`
.event-highlight-set h3,
.event-highlights-player h3 {
  margin: 0;
  font-size: 1rem;
}
`);

block(`
.event-highlight-set h4 {
  margin: 4px 0;
  font-size: 0.9rem;
}
`);

block(`
.event-highlight-count,
.event-highlights-position {
  color: var(--muted);
  font-size: 0.85rem;
}
`);

block(`
.event-highlights-player-head button {
  margin-left: auto;
}
`);

block(`
.event-highlight-clips {
  display: flex;
  gap: 8px;
  overflow-x: auto;
  margin: 0;
  padding: 0;
  list-style: none;
}
`);

block(`
.event-highlight-clip {
  display: grid;
  gap: 4px;
  flex: 0 0 120px;
  font-size: 0.8rem;
}
`);

block(`
.event-highlight-clip img,
.event-highlight-poster,
.event-highlight-row img {
  width: 120px;
  aspect-ratio: 16 / 9;
  object-fit: cover;
  border-radius: 4px;
  background: var(--border);
}
`);

block(`
.event-highlight-row img,
.event-highlight-row .event-highlight-poster {
  width: 72px;
}
`);

block(`
.event-highlight-order {
  display: grid;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}
`);

block(`
.event-highlight-row {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
}
`);

block(`
.event-highlight-clip-label {
  display: grid;
  min-width: 0;
  overflow-wrap: anywhere;
}
`);

block(`
.event-highlight-clip-people {
  color: var(--muted);
  font-size: 0.8rem;
}
`);

block(`
.event-highlight-offer {
  display: grid;
  gap: 8px;
}
`);

block(`
.event-highlight-offer p,
.event-highlights-clip {
  margin: 0;
}
`);

block(`
.event-highlight-actions,
.event-highlights-steps {
  display: flex;
  gap: 8px;
}
`);

block(`
.event-highlights-player {
  display: grid;
  gap: 8px;
  margin-bottom: 16px;
}
`);

block(`
.event-highlight-row-actions {
  display: flex;
  gap: 6px;
}
`);

block(`
.event-highlight-row .btn {
  width: 44px;
  min-height: 44px;
  padding: 0;
}
`);

block(`
@media (max-width: 480px) {
  .event-highlight-order {
    gap: 0;
  }

  .event-highlight-row {
    padding: 8px 0;
    border-bottom: 1px solid var(--border);
  }

  .event-highlight-row-actions {
    grid-column: 2 / -1;
    justify-self: end;
  }
}
`);
