// Graph 的 since/until 給日期字串時用哪個時區解讀沒有明確保證，所以一律換成我們自己算的 epoch 秒，
// 並把時區與 epoch 一起寫進結果，parity 比對時口徑才對得起來。

function localDate(utcMs: number, timeZone: string): string {
  // en-CA 的日期格式就是 YYYY-MM-DD，可以直接拿來比大小。
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(utcMs));
}

// 一天的起點＝當地日期第一次 >= date 的那一秒。用二分搜尋而不是「UTC 午夜減 offset」：
// 有些時區在日光節約切換時整個跳過當地 00:00（例：America/Santiago），減 offset 會落到前一天。
export function dayStartEpoch(date: string, timeZone: string): number {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const utcMidnight = Date.UTC(y, m - 1, d);
  // 世界時區 offset 介於 -12h 到 +14h，答案一定落在這個範圍內。
  let lo = Math.floor((utcMidnight - 15 * 3600_000) / 1000);
  let hi = Math.floor((utcMidnight + 13 * 3600_000) / 1000);
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (localDate(mid * 1000, timeZone) >= date) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

// Zod 的 refine 在 regex 失敗後仍會執行，所以這裡要自己先擋掉非 YYYY-MM-DD 的字串。
export function isCalendarDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10) === date;
}

export function nextDay(date: string): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

export function reportTimezone(tz: string | undefined): string {
  const zone = tz || "UTC";
  // 時區打錯要在這裡就失敗，不然會默默用錯的整天邊界去比數字。
  new Intl.DateTimeFormat("en-US", { timeZone: zone });
  return zone;
}
