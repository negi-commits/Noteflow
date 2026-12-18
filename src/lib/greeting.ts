// Greeting based on Indian Standard Time (Asia/Kolkata), whatever time zone
// the phone or browser happens to be set to.
//
//   5:00 – 11:59  Good morning
//  12:00 – 16:59  Good afternoon
//  17:00 –  4:59  Good evening

export const INDIA_TZ = "Asia/Kolkata";

/** Current hour (0–23) in India. */
export function indiaHour(date: Date = new Date()): number {
  const h = new Intl.DateTimeFormat("en-GB", {
    timeZone: INDIA_TZ,
    hour: "2-digit",
    hourCycle: "h23",
  }).format(date);
  return Number(h) % 24;
}

export function indianGreeting(date: Date = new Date()): string {
  const h = indiaHour(date);
  if (h >= 5 && h < 12) return "Good morning";
  if (h >= 12 && h < 17) return "Good afternoon";
  return "Good evening";
}
