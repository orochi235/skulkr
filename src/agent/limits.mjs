/** What every agent's usage-limit reading shares: the wait for a reset it cannot read, and a wall-clock reset time. */

/** How long a job waits for a usage limit whose reset it cannot read. */
export const LIMIT_WAIT_MS = 15 * 60_000;

/** `now` plus LIMIT_WAIT_MS: the reset of a limit that names none. */
export const unreadResetFor = (now) => new Date(now.getTime() + LIMIT_WAIT_MS);

/** The next `hour`:`minute` (24-hour) on `zone`'s wall clock at or after `now`: today, or tomorrow once it has passed. */
export const wallClockAfter = (now, hour, minute, zone = Intl.DateTimeFormat().resolvedOptions().timeZone) => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' })
    .formatToParts(now).map((p) => [p.type, p.value]));
  const nowMin = (Number(parts.hour) % 24) * 60 + Number(parts.minute) + Number(parts.second) / 60;
  let ahead = hour * 60 + minute - nowMin;
  if (ahead < 0) ahead += 24 * 60;
  return new Date(now.getTime() + ahead * 60_000);
};

/** `h`, `mm` and `am`/`pm` as a 24-hour hour and minute. */
export const clock24Of = (h, mm, meridiem) => [(Number(h) % 12) + (meridiem.toLowerCase() === 'pm' ? 12 : 0), Number(mm ?? 0)];
