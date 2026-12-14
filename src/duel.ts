export type Side = -1 | 1;
export type Phase = "menu" | "intro" | "fight" | "paused" | "end";
export class Duel {
  phase: Phase = "menu";
  hp = 100;
  enemy = 100;
  time = 0;
  left = 0;
  right = 0;
  hits = 0;
  guards = 0;
  dodges = 0;
  pattern: Side[] = [];
  side: Side = 1;
  attack = 0;
  hurt = 0;
  recoil = 0;
  guard = false;
  evade = 0;
  direction = 1;
  next = 2;
  beat = 0;
  defended = -1;
  learned = 0;
  cover = 0;
  notice = "";
  fade = 0;
  impact = 0;
  sound = "";
  get bias() {
    const sum = this.pattern.reduce<number>((a, b) => a + b, 0);
    return Math.abs(sum) >= 3 ? Math.sign(sum) : 0;
  }
  start() {
    Object.assign(this, new Duel());
    this.phase = "intro";
  }
  strike(side: Side) {
    if (
      this.phase !== "fight" ||
      this.attack > 0 ||
      this.evade > 0 ||
      this.hurt > 0
    )
      return;
    this.guard = false;
    this.side = side;
    this.attack = 0.58;
    if (side === 1) this.right++;
    else this.left++;
    this.cover =
      this.bias === side &&
      (this.left + this.right) % 4 !== 1 &&
      this.next > 0.25 &&
      this.recoil <= 0
        ? side
        : 0;
    this.pattern.push(side);
    if (this.pattern.length > 5) this.pattern.shift();
    if (this.bias) this.learned = this.bias;
    this.sound = "swing";
  }
  dodge(side: Side | 0) {
    if (
      this.phase === "fight" &&
      this.attack <= 0 &&
      this.evade <= 0 &&
      this.hurt <= 0
    ) {
      this.direction = side;
      this.evade = 0.68;
      this.sound = "swing";
    }
  }
  event(label: string, hit: boolean) {
    this.notice = label;
    this.fade = 0.63;
    this.impact = hit ? 0.16 : 0.06;
    this.sound = hit ? "hit" : "block";
  }
  tick(dt: number, blocking: boolean) {
    if (this.phase === "intro") {
      this.time += dt;
      if (this.time >= 1.5) {
        this.phase = "fight";
        this.time = 0;
      }
      return;
    }
    if (this.phase !== "fight") return;
    this.time += dt;
    this.fade -= dt;
    this.impact -= dt;
    this.hurt -= dt;
    this.recoil -= dt;
    this.evade -= dt;
    this.guard =
      blocking && this.attack <= 0 && this.evade <= 0 && this.hurt <= 0;
    const old = this.attack;
    this.attack -= dt;
    if (old > 0.33 && this.attack <= 0.33) {
      if (this.cover) this.event("Deflected", false);
      else {
        const counter = this.beat > 0 && this.time - this.defended < 0.72;
        this.enemy = Math.max(0, this.enemy - (counter ? 21 : 12));
        this.recoil = 0.29;
        this.hits++;
        this.event(counter ? "Counter" : "Strike", true);
      }
    }
    if (this.attack <= 0) this.cover = 0;
    this.next -= dt;
    if (this.next <= 0 && this.enemy) {
      if (this.evade > 0.17) {
        this.defended = this.time;
        this.dodges++;
        this.event("Evaded", false);
      } else if (this.guard) {
        this.defended = this.time;
        this.guards++;
        this.event("Guarded", false);
      } else {
        this.hp = Math.max(0, this.hp - 20);
        this.hurt = 0.34;
        this.attack = 0;
        this.cover = 0;
        this.event("Hit", true);
      }
      this.next = [2.2, 1.75, 2.45, 1.9][this.beat++ % 4];
    }
    if (!this.hp || !this.enemy) this.phase = "end";
  }
  get advice() {
    if (this.learned && this.bias)
      return (
        "Alternate hands. The guardian learned to watch your " +
        (this.bias === 1 ? "right" : "left") +
        " side."
      );
    if (!this.hits)
      return "Wait for the warning, guard, then strike as the guardian pulls back.";
    if (this.beat > this.guards + this.dodges)
      return "Return to guard sooner. Leave room for recovery between strikes.";
    return "Keep that timing. Try slipping the next blow and answering with the opposite hand.";
  }
}
