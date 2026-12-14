/** Bounded, session-local timings measured from the WebView navigation time
 * origin, not from the Android launcher. Contains no account or title data. */
let firstHomeFrameMs: number | null = null;
let firstHomeDataFrameMs: number | null = null;
export function noteHomeFrame(dataReady: boolean, now: number) {
  if (!Number.isFinite(now) || now < 0) return;
  firstHomeFrameMs ??= Math.round(now);
  if (dataReady) firstHomeDataFrameMs ??= Math.round(now);
}
export function startupStats() {
  return { webviewHomeFirstFrameMs: firstHomeFrameMs, webviewHomeDataFrameMs: firstHomeDataFrameMs };
}
