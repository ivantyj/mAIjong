// SQLite drops the UTC offset from the server's ISO timestamps.
export function localTime(timestamp: string, locale: string): string {
  const iso = timestamp.replace(/(\.\d{3})\d+/, "$1");
  const instant = new Date(/(?:Z|[+-]\d{2}:?\d{2})$/i.test(iso) ? iso : iso + "Z");
  if (Number.isNaN(instant.getTime())) return timestamp;
  return instant.toLocaleString(locale, {
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  });
}
