import * as preact from "preact";
import * as server from "../server";
import { cropWindow } from "../lib/recapHighlights";
import "./focus-picker-styles";

const STEP = 0.02;
const clamp = (n: number) => Math.min(Math.max(n, 0), 1);

function focusAt(event: PointerEvent, onChange: (focus: server.Focus) => void) {
  const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
  if (!box.width || !box.height) return;
  onChange({
    x: Math.round(clamp((event.clientX - box.left) / box.width) * 1000) / 1000,
    y: Math.round(clamp((event.clientY - box.top) / box.height) * 1000) / 1000,
  });
}

function onPointerDown(onChange: (focus: server.Focus) => void, event: PointerEvent) {
  const target = event.currentTarget as HTMLElement;
  target.setPointerCapture?.(event.pointerId);
  event.preventDefault();
  focusAt(event, onChange);
}

function onPointerMove(onChange: (focus: server.Focus) => void, event: PointerEvent) {
  const target = event.currentTarget as HTMLElement;
  if (target.hasPointerCapture?.(event.pointerId)) focusAt(event, onChange);
}

function onKey(focus: server.Focus, onChange: (focus: server.Focus) => void, event: KeyboardEvent) {
  const moves: Record<string, [number, number]> = {
    ArrowLeft: [-STEP, 0],
    ArrowRight: [STEP, 0],
    ArrowUp: [0, -STEP],
    ArrowDown: [0, STEP],
  };
  const move = moves[event.key];
  if (!move) return;
  event.preventDefault();
  onChange({ x: clamp(focus.x + move[0]), y: clamp(focus.y + move[1]) });
}

/**
 * Drag, tap or use the arrow keys to choose the point a cropped picture keeps
 * in view. The shaded area is what a frame of `frame` (width / height) cuts off.
 */
export const FocusPicker = ({
  width,
  height,
  focus,
  frame,
  label,
  onChange,
  children,
}: {
  width: number;
  height: number;
  focus: server.Focus;
  frame: number;
  label: string;
  onChange: (focus: server.Focus) => void;
  children: preact.ComponentChildren;
}) => {
  const crop = cropWindow(width / height, frame, focus);
  const pct = (n: number) => `${n * 100}%`;
  return (
    <div
      className="focus-picker"
      style={{ aspectRatio: `${width} / ${height}` }}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuetext={`${Math.round(focus.x * 100)}% across, ${Math.round(focus.y * 100)}% down`}
      onPointerDown={event => onPointerDown(onChange, event)}
      onPointerMove={event => onPointerMove(onChange, event)}
      onKeyDown={event => onKey(focus, onChange, event)}
    >
      {children}
      <span
        className="focus-picker-window"
        aria-hidden="true"
        style={{
          left: pct(crop.left),
          top: pct(crop.top),
          width: pct(crop.width),
          height: pct(crop.height),
        }}
      />
      <span
        className="focus-picker-dot"
        aria-hidden="true"
        style={{ left: pct(focus.x), top: pct(focus.y) }}
      />
    </div>
  );
};
