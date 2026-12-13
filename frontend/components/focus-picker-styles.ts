import { block } from "vlens/css";

block(`
.focus-picker {
  position: relative;
  width: 100%;
  max-width: 320px;
  max-height: 360px;
  overflow: hidden;
  border-radius: 8px;
  background: #111;
  cursor: crosshair;
  touch-action: none;
  user-select: none;
}
`);

block(`
.focus-picker > img,
.focus-picker > canvas {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
  pointer-events: none;
}
`);

block(`
.focus-picker-window {
  position: absolute;
  box-shadow: 0 0 0 9999px rgba(0, 0, 0, 0.55);
  outline: 2px solid rgba(255, 255, 255, 0.85);
  pointer-events: none;
}
`);

block(`
.focus-picker-dot {
  position: absolute;
  width: 22px;
  height: 22px;
  margin: -11px 0 0 -11px;
  border: 2px solid #fff;
  border-radius: 50%;
  box-shadow: 0 0 0 2px rgba(0, 0, 0, 0.45);
  pointer-events: none;
}
`);

block(`
.focus-picker:focus-visible {
  outline: 3px solid var(--accent, #2b6cb0);
  outline-offset: 2px;
}
`);
