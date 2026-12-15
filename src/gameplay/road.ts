import { motion } from "../motion/practice";
export const chapters = [
  {
    z: 42,
    title: "The Moon Gate",
    foe: "The Gatekeeper",
    challenge: "Your sister left a token. Earn it.",
    line: "At dawn, the Shogun will burn your village. Your sister rode out with proof of its innocence. Only her horse returned.",
    after:
      "The gatekeeper opens his fist. Inside lies your sister’s hairpin. “She crossed the river alive. I swear it.”",
  },
  {
    z: 21,
    title: "Bridge of Ash",
    foe: "The Ferryman",
    challenge: "This letter cost me my crew. What will it cost you?",
    line: "A rider waits on the bridge. The red cord around his wrist once bound your sister’s letter.",
    after:
      "The ferryman gives you the letter. The order bears a false seal. “The marshal forged it. Your sister went to ring the shrine bell.”",
  },
  {
    z: 0,
    title: "The Silent Bell",
    foe: "The Marshal",
    challenge: "By dawn there will be no witnesses.",
    line: "Your sister is at the bell rope. The marshal bars the last steps. One peal will call the Shogun’s council.",
    after:
      "Your sister pulls the rope. Across the valley, the soldiers lower their torches. When the Shogun breaks the false seal, the first light finds your village still standing.",
  },
];
export const road = {
  active: false,
  index: 0,
  x: 0,
  z: 60,
  clock: 0,
  cycle: 0,
  speed: 0,
  heading: 0,
  fall: 0,
  keys: new Set<string>(),
  mouse: 0,
  pads: [
    [0, 0, 0],
    [0, 0, 0],
  ],
  get chapter() {
    return chapters[this.index];
  },
  get distance() {
    return Math.hypot(this.x, this.z - this.chapter.z);
  },
  get cinematic() {
    return this.clock < 6;
  },
  reset() {
    this.keys.clear();
    this.mouse = 0;
    this.pads = [
      [0, 0, 0],
      [0, 0, 0],
    ];
  },
  pad(i: number, v: number[]) {
    this.pads[i] = [...v, performance.now() + 240];
  },
  begin(i: number) {
    this.active = true;
    this.index = i;
    this.x = 0;
    this.z = i ? chapters[i - 1].z : 60;
    this.clock = this.speed = this.heading = this.fall = 0;
    this.reset();
  },
  tick(dt: number) {
    this.clock += dt;
    if (this.cinematic) return false;
    const down = (code: string) => Number(this.keys.has(code));
    let x = down("KeyD") - down("KeyA") + this.mouse,
      z = down("KeyS") - down("KeyW") - down("Mouse");
    let sprint = !!(down("ShiftLeft") || down("ShiftRight"));
    this.pads.forEach(([a, b, t], i) => {
      if (
        t > performance.now() &&
        (motion.selection === 2 || motion.selection === i) &&
        Math.hypot(a, b) > Math.hypot(x, z)
      ) {
        sprint = Math.hypot(a, b) > 0.88;
        x = a;
        z = b;
      }
    });
    const mag = Math.hypot(x, z),
      run = mag > 0.13 ? Math.min(1, mag) : 0;
    this.speed += (run - this.speed) * (1 - Math.exp(-dt * 14));
    if (run) {
      const target = Math.atan2(-x, -z),
        diff = target - this.heading;
      this.heading +=
        Math.atan2(Math.sin(diff), Math.cos(diff)) * (1 - Math.exp(-dt * 14));
      const step = (dt * (sprint ? 6.35 : 4.4) * run) / mag;
      this.x = Math.max(-2.45, Math.min(2.45, this.x + x * step));
      this.z = Math.min(61, Math.max(this.chapter.z, this.z + z * step));
    }
    this.cycle += dt * this.speed * (sprint ? 14 : 10);
    return this.distance < 1.55;
  },
};
