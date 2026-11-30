/** An area's size as a loot tier: weasel's rarity ramp (`@weasel-js/quantity`), one step per thousand lines. */
import { rarityTones, toneAt, type Tones, type ValueTone } from '@weasel-js/quantity';

/** The rarity ramp's tiers at whole thousands of lines, legendary from 4k on. */
export const KLOC_TONES: Tones = { stops: rarityTones().stops.map((s, i) => ({ from: i * 1000, data: s.data })) };

/** The tier `lines` falls in; null with no count. */
export const klocToneOf = (lines: number | null): ValueTone | null => (lines === null ? null : toneAt(KLOC_TONES, lines) ?? null);

/** The color a kloc figure takes: its tier's, or null under 1k (common) or with no count, so it keeps its text's own. */
export const klocColorOf = (lines: number | null): string | null => {
  const tone = klocToneOf(lines);
  return tone && tone.name !== 'common' ? tone.color : null;
};
