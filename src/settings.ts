export const settings = {
  volume: 0.8,
  sensitivity: 1,
  shake: true,
  feed: true,
  quality: "Balanced",
  checkpoint: 0,
  storySide: null as boolean | null,
};
const key = "shogun.options.1";
try {
  const saved = JSON.parse(localStorage.getItem(key) || "{}");
  for (const name of ["feed", "shake"] as const)
    if (typeof saved[name] === "boolean") settings[name] = saved[name];
  if (["Performance", "Balanced", "High"].includes(saved.quality))
    settings.quality = saved.quality;
  if (typeof saved.storySide === "boolean")
    settings.storySide = saved.storySide;
  if ([0, 1, 2].includes(saved.checkpoint))
    settings.checkpoint = saved.checkpoint;
  if (Number.isFinite(saved.volume) && saved.volume >= 0 && saved.volume <= 1)
    settings.volume = saved.volume;
  if (
    Number.isFinite(saved.sensitivity) &&
    saved.sensitivity >= 0.5 &&
    saved.sensitivity <= 2
  )
    settings.sensitivity = saved.sensitivity;
} catch {
  /* Defaults when storage is disabled */
}
export function save(patch: Partial<typeof settings>) {
  Object.assign(settings, patch);
  try {
    localStorage.setItem(key, JSON.stringify(settings));
  } catch {
    /* session only */
  }
}
