import { Slider } from '@weasel-js/ui/components/Slider';
import { useState } from 'react';
import { PRIORITIES, priorityText } from './priority';
import s from './PrioritySlider.module.css';

const STOPS = PRIORITIES.map((value) => ({ value, label: String(value) }));

/**
 * A five-stop slider setting an area's priority, 1 (highest) to 5. A drag shows where it is as it goes and sets the
 * priority once, where it lands; `value` null shows a group whose areas differ, at the default.
 */
export function PrioritySlider({ value, onChange, disabled = false, label = 'Priority', textOf = priorityText }: {
  value: number | null; onChange: (priority: number) => void; disabled?: boolean; label?: string;
  /** What a stop means, for its spoken value and title. */
  textOf?: (priority: number) => string;
}) {
  const [dragging, setDragging] = useState<number | null>(null);
  const shown = dragging ?? value ?? 3;
  const text = dragging === null && value === null ? 'mixed' : textOf(shown);
  return (
    <span className={s.priority} title={text}>
      <span className={s.caption}>{label}</span>
      <Slider
        className={s.slider} aria-label={label} disabled={disabled}
        min={1} max={5} step={1} stops={STOPS} snap="strict" thumbShape="dot"
        trackHeight="var(--wzl-slider-track-h)" thumbSize="var(--wzl-slider-thumb-size)"
        thumbs={[{ value: shown, valueText: text }]}
        onInput={([t]) => setDragging(t!.value)}
        onChange={([t]) => { setDragging(null); if (t!.value !== value) onChange(t!.value); }}
        onCancel={() => setDragging(null)}
        readoutPlacement="none"
      />
    </span>
  );
}
