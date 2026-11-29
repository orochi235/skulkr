/** An area's size as a loot tier: weasel's rarity ramp (`@weasel-js/quantity`), one step per thousand lines. */
import { cssColorLiteral, type ColorLiteral } from '@weasel-js/paint';
import { rarityTones, toneAt, type Tones, type ValueTone } from '@weasel-js/quantity';

/** The rarity ramp's tiers at whole thousands of lines, legendary from 4k on; common in white rather than gray. */
export const KLOC_TONES: Tones = {
  stops: rarityTones().stops.map((s, i) => ({ from: i * 1000, data: i === 0 ? { ...s.data, color: '#ffffff' } : s.data })),
};

/** The tier `lines` falls in; null with no count. */
export const klocToneOf = (lines: number | null): ValueTone | null => (lines === null ? null : toneAt(KLOC_TONES, lines) ?? null);

const tints = new Map<string, ColorLiteral>();

/** That tier's color as a badge tint. */
export const klocTintOf = (lines: number | null): ColorLiteral | undefined => {
  const tone = klocToneOf(lines);
  if (!tone) return undefined;
  if (!tints.has(tone.color)) tints.set(tone.color, cssColorLiteral(tone.color));
  return tints.get(tone.color);
};
