export const motionDebugEnabled =
  typeof document !== "undefined" &&
  document
    .querySelector('meta[name="motion-debug"]')
    ?.getAttribute("content") === "enabled";

export function motionDebug(
  event: string,
  details: Record<string, number | string | boolean | null>,
) {
  if (motionDebugEnabled) console.info(`[motion:${event}]`, details);
}
