import { type PointerEvent, type RefObject, useEffect, useRef, useState } from 'react';
import { compass, type FlyControls as Controls } from './fly.ts';

export interface FlyStatus {
  altitude: number;
  heading: number;
  place: string | null;
}

interface Props {
  controls: RefObject<Controls>;
  status: FlyStatus | null;
  onLeave: () => void;
}

const KEYS: Record<string, [keyof Controls, number]> = {
  ArrowUp: ['forward', 1], w: ['forward', 1],
  ArrowDown: ['forward', -1], s: ['forward', -1],
  ArrowLeft: ['turn', -1], a: ['turn', -1],
  ArrowRight: ['turn', 1], d: ['turn', 1],
  PageUp: ['climb', 1], e: ['climb', 1],
  PageDown: ['climb', -1], q: ['climb', -1],
};

function Joystick({ controls }: Pick<Props, 'controls'>) {
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const box = e.currentTarget.getBoundingClientRect();
    const reach = box.width * 0.34;
    let x = (e.clientX - box.left - box.width / 2) / reach;
    let y = (e.clientY - box.top - box.height / 2) / reach;
    const length = Math.hypot(x, y);
    if (length > 1) {
      x /= length;
      y /= length;
    }
    setKnob({ x: x * reach, y: y * reach });
    // Squaring gives fine control near the middle.
    controls.current.turn = x * Math.abs(x);
    controls.current.forward = -y * Math.abs(y);
  };
  const release = () => {
    setKnob({ x: 0, y: 0 });
    controls.current.turn = 0;
    controls.current.forward = 0;
  };
  return (
    <div
      className="joystick" role="img" aria-label="Joystick: up and down to move, sideways to turn. On a keyboard, use the arrow keys."
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        move(e);
      }}
      onPointerMove={move} onLostPointerCapture={release} onContextMenu={(e) => e.preventDefault()}
    >
      <span style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }} />
    </div>
  );
}

export function FlyControls({ controls, status, onLeave }: Props) {
  const leave = useRef(onLeave);
  leave.current = onLeave;

  useEffect(() => {
    const reset = () => Object.assign(controls.current, { forward: 0, turn: 0, climb: 0 });
    const key = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.type === 'keydown' && e.key === 'Escape') leave.current();
      const action = KEYS[e.key] ?? KEYS[e.key.toLowerCase()];
      if (!action) return;
      e.preventDefault();
      const [axis, value] = action;
      if (e.type === 'keydown') controls.current[axis] = value;
      else if (controls.current[axis] === value) controls.current[axis] = 0;
    };
    window.addEventListener('keydown', key);
    window.addEventListener('keyup', key);
    window.addEventListener('blur', reset);
    return () => {
      window.removeEventListener('keydown', key);
      window.removeEventListener('keyup', key);
      window.removeEventListener('blur', reset);
      reset();
    };
  }, [controls]);

  const climb = (label: string, arrow: string, value: number) => {
    const stop = () => {
      controls.current.climb = 0;
    };
    return (
      <button
        type="button" aria-label={label}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          controls.current.climb = value;
        }}
        onLostPointerCapture={stop} onContextMenu={(e) => e.preventDefault()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') controls.current.climb = value;
        }}
        onKeyUp={stop} onBlur={stop}
      >
        <svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true">
          <path d={arrow} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
    );
  };

  return (
    <>
      <section className="ride-top" aria-label="Flying">
        <div>
          <h1>{status?.place ? `Near ${status.place}` : 'Flying'}</h1>
          <p>{status ? `Facing ${compass(status.heading)}. ` : ''}Drag the view to look around.</p>
        </div>
        <button type="button" onClick={onLeave}>Land</button>
      </section>
      <Joystick controls={controls} />
      <div className="altitude">
        {climb('Go higher', 'M5 15l7-7 7 7', 1)}
        <p><strong>{status ? status.altitude : '–'}</strong> m</p>
        {climb('Go lower', 'M5 9l7 7 7-7', -1)}
      </div>
    </>
  );
}
