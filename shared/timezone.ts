export interface TimeZoneOption {
  id: string;
  label: string;
}

export const COMMON_TIMEZONES: TimeZoneOption[] = [
  { id: "UTC", label: "UTC (Coordinated Universal Time)" },
  { id: "America/New_York", label: "America / New York (Eastern)" },
  { id: "America/Chicago", label: "America / Chicago (Central)" },
  { id: "America/Denver", label: "America / Denver (Mountain)" },
  { id: "America/Los_Angeles", label: "America / Los Angeles (Pacific)" },
  { id: "America/Anchorage", label: "America / Anchorage (Alaska)" },
  { id: "Pacific/Honolulu", label: "Pacific / Honolulu (Hawaii)" },
  { id: "America/Toronto", label: "America / Toronto" },
  { id: "America/Sao_Paulo", label: "America / Sao Paulo" },
  { id: "America/Mexico_City", label: "America / Mexico City" },
  { id: "Europe/London", label: "Europe / London" },
  { id: "Europe/Paris", label: "Europe / Paris" },
  { id: "Europe/Berlin", label: "Europe / Berlin" },
  { id: "Europe/Madrid", label: "Europe / Madrid" },
  { id: "Europe/Amsterdam", label: "Europe / Amsterdam" },
  { id: "Europe/Warsaw", label: "Europe / Warsaw" },
  { id: "Europe/Athens", label: "Europe / Athens" },
  { id: "Europe/Istanbul", label: "Europe / Istanbul" },
  { id: "Europe/Moscow", label: "Europe / Moscow" },
  { id: "Africa/Cairo", label: "Africa / Cairo" },
  { id: "Africa/Johannesburg", label: "Africa / Johannesburg" },
  { id: "Asia/Dubai", label: "Asia / Dubai" },
  { id: "Asia/Kolkata", label: "Asia / Kolkata (India)" },
  { id: "Asia/Bangkok", label: "Asia / Bangkok (ICT)" },
  { id: "Asia/Jakarta", label: "Asia / Jakarta (WIB)" },
  { id: "Asia/Makassar", label: "Asia / Makassar (WITA)" },
  { id: "Asia/Jayapura", label: "Asia / Jayapura (WIT)" },
  { id: "Asia/Singapore", label: "Asia / Singapore" },
  { id: "Asia/Manila", label: "Asia / Manila" },
  { id: "Asia/Hong_Kong", label: "Asia / Hong Kong" },
  { id: "Asia/Shanghai", label: "Asia / Shanghai" },
  { id: "Asia/Taipei", label: "Asia / Taipei" },
  { id: "Asia/Seoul", label: "Asia / Seoul" },
  { id: "Asia/Tokyo", label: "Asia / Tokyo (JST)" },
  { id: "Australia/Perth", label: "Australia / Perth" },
  { id: "Australia/Sydney", label: "Australia / Sydney" },
  { id: "Pacific/Auckland", label: "Pacific / Auckland" },
];

export function isValidTimeZone(tz: string | null | undefined): boolean {
  const clean = (tz || "").trim();
  if (!clean || clean.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: clean }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

export function normalizeTimeZone(tz: string | null | undefined, fallback = "UTC"): string {
  const clean = (tz || "").trim();
  if (isValidTimeZone(clean)) return clean;
  return isValidTimeZone(fallback) ? fallback : "UTC";
}

export interface ZonedDateTimeParts {
  timeZone: string;
  year: number;
  month: number; // 1-12
  day: number; // 1-31
  hour: number; // 0-23
  minute: number; // 0-59
  second: number; // 0-59
  dateStr: string;
  timeStr: string;
  shortDateTime: string;
  monthKey: string; // YYYY-MM
  prevMonthKey: string; // YYYY-MM
}

export function getZonedDateTime(date: Date, timeZone?: string): ZonedDateTimeParts {
  const tz = normalizeTimeZone(timeZone);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(date);

  const map: Record<string, string> = {};
  for (const p of parts) {
    map[p.type] = p.value;
  }

  const year = Number(map.year) || date.getUTCFullYear();
  const month = Number(map.month) || date.getUTCMonth() + 1;
  const day = Number(map.day) || date.getUTCDate();
  const hourRaw = Number(map.hour);
  const hour = Number.isFinite(hourRaw) ? (hourRaw === 24 ? 0 : hourRaw) : date.getUTCHours();
  const minute = Number(map.minute) || 0;
  const second = Number(map.second) || 0;

  const dateStr = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    weekday: "short",
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(date);

  const timeStr = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    timeZoneName: "short",
  }).format(date);

  const shortDateTime = `${dateStr}, ${timeStr}`;
  const monthKey = `${year}-${String(month).padStart(2, "0")}`;
  const prevYear = month === 1 ? year - 1 : year;
  const prevMonth = month === 1 ? 12 : month - 1;
  const prevMonthKey = `${prevYear}-${String(prevMonth).padStart(2, "0")}`;

  return {
    timeZone: tz,
    year,
    month,
    day,
    hour,
    minute,
    second,
    dateStr,
    timeStr,
    shortDateTime,
    monthKey,
    prevMonthKey,
  };
}
