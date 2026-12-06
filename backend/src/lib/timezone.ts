function getTimePartsInTimezone(date: Date, timezone: string) {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });

  const parts = formatter.formatToParts(date);
  const map: Record<string, string> = {};
  for (const part of parts) {
    map[part.type] = part.value;
  }

  const weekdayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };

  const hourRaw = Number(map.hour ?? "0");
  return {
    year: Number(map.year ?? "2026"),
    month: Number(map.month ?? "1"),
    day: Number(map.day ?? "1"),
    hour: hourRaw === 24 ? 0 : hourRaw,
    minute: Number(map.minute ?? "0"),
    second: Number(map.second ?? "0"),
    dow: weekdayMap[map.weekday ?? "Sun"] ?? 0,
  };
}

export function isValidTimezone(timezone: string): boolean {
  try {
    Intl.DateTimeFormat("en-US", { timeZone: timezone }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

export function normalizeTimezone(
  timezone: string | null | undefined,
  fallback = "Asia/Kolkata"
): string {
  const candidate = timezone?.trim();
  if (candidate && isValidTimezone(candidate)) {
    return candidate;
  }
  return isValidTimezone(fallback) ? fallback : "Asia/Kolkata";
}

function matchesCronField(field: string, value: number, max: number): boolean {
  if (field === "*") return true;

  for (const segment of field.split(",")) {
    const trimmed = segment.trim();
    if (!trimmed) continue;

    if (trimmed.startsWith("*/")) {
      const step = Number(trimmed.slice(2));
      if (Number.isFinite(step) && step > 0 && value % step === 0) {
        return true;
      }
      continue;
    }

    if (trimmed.includes("-")) {
      const [startStr, endStr] = trimmed.split("-");
      const start = Number(startStr);
      const end = Number(endStr);
      if (
        Number.isFinite(start) &&
        Number.isFinite(end) &&
        value >= start &&
        value <= Math.min(end, max)
      ) {
        return true;
      }
      continue;
    }

    const exact = Number(trimmed);
    if (Number.isFinite(exact) && value === exact) {
      return true;
    }
  }

  return false;
}

export function getNextCronDate(
  cronPattern: string,
  timezone: string,
  fromDate = new Date()
): Date {
  const safeTz = normalizeTimezone(timezone);
  const fields = cronPattern.trim().split(/\s+/);
  if (fields.length !== 5) {
    // Default next top of hour
    const next = new Date(fromDate.getTime());
    next.setUTCMinutes(0, 0, 0);
    next.setUTCHours(next.getUTCHours() + 1);
    return next;
  }

  const [minExpr, hourExpr, domExpr, monthExpr, dowExpr] = fields;

  // Start checking from the next whole minute
  const cursor = new Date(fromDate.getTime());
  cursor.setUTCSeconds(0, 0);
  cursor.setUTCMinutes(cursor.getUTCMinutes() + 1);

  // Scan up to 48 hours minute-by-minute (supports half-hour timezones like Asia/Kolkata)
  for (let i = 0; i < 60 * 48; i++) {
    const parts = getTimePartsInTimezone(cursor, safeTz);
    const matches =
      matchesCronField(minExpr, parts.minute, 59) &&
      matchesCronField(hourExpr, parts.hour, 23) &&
      matchesCronField(domExpr, parts.day, 31) &&
      matchesCronField(monthExpr, parts.month, 12) &&
      matchesCronField(dowExpr, parts.dow, 6);

    if (matches) {
      return cursor;
    }
    cursor.setUTCMinutes(cursor.getUTCMinutes() + 1);
  }

  return new Date(fromDate.getTime() + 60 * 60 * 1000);
}

export function getStartOfDayInTimezone(
  timezone: string,
  reference = new Date()
): Date {
  const safeTz = normalizeTimezone(timezone);
  const target = getTimePartsInTimezone(reference, safeTz);

  // Start at approximate local midnight and adjust by minute deltas until local hour/min = 00:00
  const approx = new Date(reference.getTime());
  approx.setUTCSeconds(0, 0);
  let safety = 0;
  while (safety < 60 * 26) {
    const p = getTimePartsInTimezone(approx, safeTz);
    if (p.year === target.year && p.month === target.month && p.day === target.day && p.hour === 0 && p.minute === 0) {
      return approx;
    }
    approx.setUTCMinutes(approx.getUTCMinutes() - 1);
    safety += 1;
  }

  const fallback = new Date(reference);
  fallback.setHours(0, 0, 0, 0);
  return fallback;
}

export function formatCronFrequencyLabel(cronPattern: string): string {
  const normalized = cronPattern.trim().replace(/\s+/g, " ");
  if (normalized === "0 * * * *" || normalized === "0 */1 * * *") {
    return "Every 1 Hour";
  }
  const hourStep = /^0 \*\/(\d+) \* \* \*$/.exec(normalized);
  if (hourStep) {
    return `Every ${hourStep[1]} Hours`;
  }
  const minStep = /^\*\/(\d+) \* \* \* \*$/.exec(normalized);
  if (minStep) {
    return `Every ${minStep[1]} Minutes`;
  }
  return `Custom (${normalized})`;
}
