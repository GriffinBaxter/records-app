function isDatePart(value: string): boolean {
  if (/^[0-9]{4}$/.test(value)) {
    return Number(value) > 0;
  }

  const match = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/.exec(value);
  if (!match) {
    return false;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || month < 1 || month > 12) {
    return false;
  }

  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [
    31,
    leapYear ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31,
  ][month - 1];
  return day >= 1 && day <= daysInMonth;
}

export function isValidDateValue(value: string): boolean {
  const parts = value.split("/");
  return parts.length <= 2 && parts.every(isDatePart);
}

export function isFullDateValue(value: string): boolean {
  return /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value) && isValidDateValue(value);
}

function datePartOrder(
  value: string,
  rangeEndpoint: "start" | "end",
): number | null {
  if (/^[0-9]{4}$/.test(value)) {
    const year = Number(value);
    return year * 10000 + (rangeEndpoint === "start" ? 101 : 1231);
  }
  const match = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/.exec(value);
  if (!match) {
    return null;
  }
  return Number(match[1]) * 10000 + Number(match[2]) * 100 + Number(match[3]);
}

export function dateOrder(
  value: string | undefined,
  rangeEndpoint: "start" | "end" = "start",
): number | null {
  const parts = value?.split("/");
  const part = parts?.[rangeEndpoint === "start" ? 0 : parts.length - 1];
  return part ? datePartOrder(part, rangeEndpoint) : null;
}
