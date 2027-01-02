// Background music from the original game's recovered soundtrack. Crossfades
// between tracks; unlocks on first user interaction (autoplay policy).
let current: HTMLAudioElement | null = null;
let currentName = "";
let unlocked = false;
let muted = false;
const VOL = 0.32;        // the music's full-volume level (slider 100%)
let musicScale = 1;      // 0..1 user music-volume fraction (× VOL), set from saved settings

/** Set the music volume as a 0..1 fraction (the Options slider). */
export function setMusicVolume(frac: number) {
  musicScale = Math.max(0, Math.min(1, frac));
  if (current && !muted) current.volume = musicScale * VOL;
}
export function getMusicVolume(): number { return musicScale; }

function fade(a: HTMLAudioElement, to: number, ms: number, done?: () => void) {
  const from = a.volume;
  const start = performance.now();
  const step = (t: number) => {
    const k = Math.min(1, (t - start) / ms);
    a.volume = Math.max(0, Math.min(1, from + (to - from) * k));
    if (k < 1) requestAnimationFrame(step); else done?.();
  };
  requestAnimationFrame(step);
}

function swap(name: string) {
  const next = new Audio(`/audio/${name}.m4a`);
  next.loop = true;
  next.volume = 0;
  next.dataset.music = name;
  document.body.appendChild(next);
  next.play().catch(() => {});
  const old = current;
  current = next;
  if (!muted) fade(next, musicScale * VOL, 700);
  if (old) fade(old, 0, 700, () => { old.pause(); old.remove(); });
}

export function playMusic(name: string) {
  if (name === currentName) return;
  currentName = name;
  if (unlocked && !muted) swap(name);
}

export function stopMusic() {
  currentName = "";
  if (current) { const o = current; current = null; fade(o, 0, 400, () => o.pause()); }
}

export function toggleMute(): boolean {
  muted = !muted;
  if (muted) { if (current) fade(current, 0, 200); }
  else if (currentName) { if (!current) swap(currentName); else fade(current, musicScale * VOL, 300); }
  return muted;
}

function unlock() {
  if (unlocked) return;
  unlocked = true;
  if (currentName && !muted) swap(currentName);
}
if (typeof window !== "undefined") {
  const h = () => { unlock(); window.removeEventListener("keydown", h); window.removeEventListener("pointerdown", h); };
  window.addEventListener("keydown", h);
  window.addEventListener("pointerdown", h);
}

/** Pick an area track from the (only Kanto so far) recovered soundtrack. */
export function areaTrack(name: string): string {
  if (/forest|woods/i.test(name)) return "forest";
  if (/lavender/i.test(name)) return "lavender-town";
  if (/elite|champion/i.test(name)) return "elite-4";
  return /route|road|sea|ocean|path|cycling/i.test(name) ? "kanto-road" : "kanto-town";
}
