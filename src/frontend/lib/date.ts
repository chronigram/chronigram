const longDate = new Intl.DateTimeFormat(undefined, {
  month: "long",
  day: "numeric",
  year: "numeric"
});

const absoluteDateTime = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit"
});

const monthYear = new Intl.DateTimeFormat(undefined, {
  month: "long",
  year: "numeric"
});

function dayKeyOf(date: Date): string {
  const month = `${date.getMonth() + 1}`.padStart(2, "0");
  const day = `${date.getDate()}`.padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

export function timelineDayKey(iso: string): string {
  return dayKeyOf(new Date(iso));
}

export function formatTimelineDate(
  iso: string,
  now: Date = new Date()
): string {
  const date = new Date(iso);
  if (dayKeyOf(date) === dayKeyOf(now)) return "Today";
  const yesterday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - 1
  );
  if (dayKeyOf(date) === dayKeyOf(yesterday)) return "Yesterday";
  return longDate.format(date);
}

export function formatRelativeTime(
  iso: string,
  now: Date = new Date()
): string {
  const seconds = Math.max(
    0,
    Math.floor((now.getTime() - new Date(iso).getTime()) / 1000)
  );
  if (!Number.isFinite(seconds)) return "";
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;
  if (days < 365) return `${Math.floor(days / 7)}w`;
  return `${Math.floor(days / 365)}y`;
}

export function formatAbsoluteDateTime(iso: string): string {
  return absoluteDateTime.format(new Date(iso));
}

export function formatMonthYear(iso: string): string {
  return monthYear.format(new Date(iso));
}
