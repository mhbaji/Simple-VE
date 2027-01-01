const two = (n: number) => String(n).padStart(2, "0");

/** 00:01:12 */
export function timecode(seconds: number): string {
  const s = Math.floor(seconds);
  return `${two(Math.floor(s / 3600))}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
}

/** 2:45 */
export function short(seconds: number): string {
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${two(s % 60)}`;
}

export function relativeDay(ms: number): string {
  const day = (t: number) => new Date(t).setHours(0, 0, 0, 0);
  const days = Math.round((day(Date.now()) - day(ms)) / 86_400_000);
  if (days <= 0) return "hari ini";
  if (days === 1) return "kemarin";
  if (days < 7) return `${days} hari lalu`;
  return new Date(ms).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" });
}
