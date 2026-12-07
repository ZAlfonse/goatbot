// Raid nights are entered and shown in US Eastern time, like the rest of the guild's schedule.

export const GUILD_TZ = 'America/New_York';

/** Minutes the zone is ahead of UTC at this instant (negative for the Americas). */
function zoneOffsetMinutes(at: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(at);
  const get = (t: string) => Number(parts.find(p => p.type === t)?.value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return Math.round((asUtc - at.getTime()) / 60000);
}

/**
 * Parse an Eastern-time raid night: "2026-12-10 20:00", "2026-12-10 8pm", "2026-12-10 8:30 pm".
 * Returns null when it doesn't look like one.
 */
export function parseRaidNight(input: string, timeZone = GUILD_TZ): Date | null {
  const m = input.trim().toLowerCase().match(/^(\d{4})-(\d{1,2})-(\d{1,2})[ t]+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/);
  if (!m) return null;
  const [, y, mo, d, hRaw, min = '0', ampm] = m;
  let h = Number(hRaw);
  if (ampm) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (ampm === 'pm' ? 12 : 0);
  }
  if (h > 23 || Number(min) > 59 || Number(mo) < 1 || Number(mo) > 12 || Number(d) < 1 || Number(d) > 31) return null;

  // Wall time as if it were UTC, then shift by the zone's offset (twice, to settle across a DST change).
  const wall = Date.UTC(Number(y), Number(mo) - 1, Number(d), h, Number(min));
  let utc = wall - zoneOffsetMinutes(new Date(wall), timeZone) * 60000;
  utc = wall - zoneOffsetMinutes(new Date(utc), timeZone) * 60000;
  const date = new Date(utc);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** "2026-12-10": the raid night's calendar day in Eastern time, used in lockout ids. */
export function guildDay(at: Date, timeZone = GUILD_TZ) {
  return at.toLocaleDateString('en-CA', { timeZone });
}

/** "Thu, Dec 10, 8:00 PM EST" */
export function formatRaidNight(iso: string, timeZone = GUILD_TZ) {
  return new Date(iso).toLocaleString('en-US', {
    weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone, timeZoneName: 'short',
  });
}

/** "Thu, Dec 10": short form for autocomplete labels. */
export function formatShortDay(iso: string, timeZone = GUILD_TZ) {
  return new Date(iso).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone });
}
