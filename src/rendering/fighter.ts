import * as T from "three";
import { ARM_SMOOTHING_RATE, solveArm, type Hand, type Pair } from "./hands.ts";
import type { Duel } from "../gameplay/duel";
export function shadowTexture() {
  const shade = document.createElement("canvas");
  shade.width = shade.height = 128;
  const ctx = shade.getContext("2d")!;
  const radial = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  radial.addColorStop(0, "#02030b");
  radial.addColorStop(0.45, "#040714bc");
  radial.addColorStop(1, "#04071400");
  ctx.fillStyle = radial;
  ctx.fillRect(0, 0, 128, 128);
  return new T.CanvasTexture(shade);
}
export function fighter(
  scene: T.Object3D,
  rival: boolean,
  shadowMap: T.Texture | null = null,
) {
  function group(parent: T.Object3D, x = 0, y = 0, z = 0) {
    const g = new T.Group();
    parent.add(g);
    g.position.set(x, y, z);
    return g;
  }
  const root = group(scene),
    body = group(root, 0, 0.86),
    head = group(body, 0, 0.73, 0.04);
  const ink = "#131422",
    cloth = rival ? "#323046" : "#efe2bf",
    skin = "#bf7851",
    belt = rival ? "#d38d31" : "#a72817",
    hair = "#100f19";
  const ovalGeo = new T.DodecahedronGeometry();
  const boxGeo = new T.BoxGeometry(1, 1, 1);
  const cylinderCache = new Map<string, T.CylinderGeometry>();
  const materialCache = new Map<string, T.MeshStandardMaterial>();
  function material(c: string) {
    let m = materialCache.get(c);
    if (!m) {
      m = new T.MeshStandardMaterial({ color: c, flatShading: true });
      materialCache.set(c, m);
    }
    return m;
  }
  function add(
    g: T.Object3D,
    geo: T.BufferGeometry,
    c: string,
    x: number,
    y: number,
    z: number,
  ) {
    const m = new T.Mesh(geo, material(c));
    m.castShadow = true;
    m.position.set(x, y, z);
    g.add(m);
    return m;
  }
  function box(
    g: T.Object3D,
    c: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
  ) {
    const m = add(g, boxGeo, c, x, y, z);
    m.scale.set(w, h, d);
    return m;
  }
  function oval(
    g: T.Object3D,
    c: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
  ) {
    const m = add(g, ovalGeo, c, x, y, z);
    m.scale.set(w, h, d);
    return m;
  }
  function layer(
    g: T.Object3D,
    c: string,
    y: number,
    h: number,
    top: number,
    bottom: number,
    depth = 1,
  ) {
    const key = `${top.toFixed(4)}:${bottom.toFixed(4)}:${h.toFixed(4)}`;
    let geo = cylinderCache.get(key);
    if (!geo) {
      geo = new T.CylinderGeometry(top, bottom, h, 10);
      cylinderCache.set(key, geo);
    }
    const m = add(g, geo, c, 0, y, 0);
    m.scale.z = depth;
    return m;
  }
  layer(body, cloth, 0.31, 0.56, 0.292, 0.164, 0.63);
  layer(body, cloth, 0.01, 0.27, 0.173, 0.293, 0.68);
  layer(body, ink, 0.115, 0.15, 0.213, 0.221, 0.745);
  layer(body, belt, 0.14, 0.04, 0.218, 0.221, 0.76);
  layer(body, skin, 0.61, 0.22, 0.096, 0.102);
  head.scale.set(0.95, 0.99, 0.95);
  oval(head, skin, 0, 0.025, 0.02, 0.162, 0.207, 0.17);
  oval(head, hair, 0, 0.109, -0.028, 0.197, 0.204, 0.19);
  oval(head, hair, 0, 0.252, -0.111, 0.085, 0.118, 0.095);
  const tie = layer(head, belt, 0.211, 0.04, 0.085, 0.092);
  tie.position.z = -0.086;
  for (let j = -2; j <= 2; j++)
    oval(head, hair, j * 0.057, 0.035, -0.124, 0.068, 0.13, 0.063).rotation.z =
      j * 0.14;
  for (const sign of [-1, 1]) {
    oval(head, hair, sign * 0.143, 0.05, 0.063, 0.037, 0.119, 0.055);
    oval(
      head,
      ink,
      sign * 0.063,
      0.053,
      0.164,
      0.055,
      0.016,
      0.018,
    ).rotation.z = sign * 0.21;
    const lapel = oval(
      body,
      rival ? belt : "#887967",
      sign * 0.084,
      0.432,
      0.141,
      0.048,
      0.235,
      0.032,
    );
    lapel.rotation.z = -sign * 0.58;
  }
  oval(head, ink, 0, -0.055, 0.103, 0.145, 0.115, 0.103);
  for (const sign of [-1, 1]) {
    oval(head, "#faad4e", sign * 0.062, 0.043, 0.176, 0.024, 0.006, 0.005);
    for (let j = 0; j < 3; j++)
      oval(
        head,
        rival ? belt : "#674838",
        sign * (0.044 + j * 0.009),
        -0.047 - j * 0.024,
        0.19 - j * 0.003,
        0.034,
        0.005,
        0.008,
      ).rotation.z = sign * 0.38;
  }
  if (rival) {
    for (let i = 0; i < 24; i++) {
      const rib = group(head, 0, 0.162, 0);
      rib.rotation.y = (i * Math.PI) / 12;
      oval(rib, "#78523a", 0, 0, 0.215, 0.005, 0.006, 0.165).rotation.x = 0.32;
    }
    layer(head, ink, 0.158, 0.18, 0.085, 0.36);
    layer(head, belt, 0.076, 0.021, 0.344, 0.364);
  }
  for (let j = 0; j < 3; j++)
    oval(
      body,
      rival ? "#77172a" : "#d32a14",
      0,
      0.55 + j * 0.036,
      0,
      0.248 - j * 0.017,
      0.084,
      0.2,
    ).rotation.z = 0.22 - j * 0.17;
  const trim = rival ? belt : "#d49c4e";
  // Contrasting woven hem and a narrow obi cord.
  layer(body, ink, -0.1, 0.039, 0.277, 0.296, 0.7);
  layer(body, trim, -0.093, 0.008, 0.283, 0.286, 0.704);
  layer(body, trim, 0.159, 0.009, 0.221, 0.221, 0.77);
  layer(body, trim, 0.121, 0.008, 0.223, 0.223, 0.765);
  const brooch = box(body, trim, 0, 0.138, 0.175, 0.066, 0.066, 0.014);
  brooch.rotation.z = Math.PI / 4;
  box(body, ink, 0, 0.138, 0.184, 0.038, 0.038, 0.01).rotation.z = Math.PI / 4;
  for (const s of [-1, 1]) {
    oval(head, skin, s * 0.146, 0, 0.012, 0.032, 0.061, 0.033);
    oval(head, hair, s * 0.13, 0.115, 0.105, 0.034, 0.102, 0.032).rotation.z =
      -s * 0.28;
    // Second collar edge follows the crossed lapels.
    oval(body, ink, s * 0.113, 0.433, 0.135, 0.021, 0.197, 0.024).rotation.z =
      -s * 0.58;
  }
  // Stitched circular crest on the back
  const crest = add(
    body,
    new T.TorusGeometry(0.086, 0.009, 5, 32),
    ink,
    0,
    0.362,
    -0.154,
  );
  crest.rotation.x = -0.15;
  const piping = add(
    body,
    new T.TorusGeometry(0.102, 0.0035, 5, 32),
    trim,
    0,
    0.362,
    -0.154,
  );
  piping.rotation.x = crest.rotation.x;
  for (let i = 0; i < 3; i++)
    oval(
      body,
      ink,
      Math.sin(i * 2.094) * 0.042,
      0.36 + Math.cos(i * 2.094) * 0.042,
      -0.16,
      0.029,
      0.028,
      0.012,
    );
  layer(body, "#bc854a", 0.075, 0.014, 0.224, 0.226, 0.76);
  for (const s of [-1, 1]) {
    const end = group(body, s * 0.054, 0.13, -0.17);
    end.rotation.z = s * 0.32;
    end.rotation.x = 0.22;
    box(end, belt, 0, -0.13, 0, 0.067, 0.29, 0.024);
    box(end, "#ffd089", 0, -0.25, 0, 0.07, 0.011, 0.027);
    oval(body, belt, s * 0.048, 0.136, -0.17, 0.071, 0.055, 0.066);
  }
  const tails = [0, 1].map((i) => {
    const base = group(body, 0, 0.57, -0.165);
    let joint = base;
    return Array.from({ length: 12 }, (_, j) => {
      joint = group(joint, 0, 0, j ? -0.087 : 0);
      box(
        joint,
        i ? "#ff391a" : "#ae1917",
        0,
        0,
        -0.05,
        0.108 - j * 0.0035,
        0.018,
        0.104,
      );
      if (j === 9 || j === 11)
        box(joint, "#fbc567", 0, 0, -0.067, 0.11 - j * 0.0035, 0.019, 0.011);
      return joint;
    });
  });
  const arms = [-1, 1].map((s) => {
    const leg = group(root, s * 0.157, 0.85, -s * 0.074);
    leg.rotation.z = s * 0.26;
    leg.rotation.x = -s * 0.2;
    layer(leg, ink, -0.111, 0.18, 0.094, 0.141);
    layer(leg, ink, -0.33, 0.264, 0.141, 0.11);
    oval(leg, ink, 0, -0.38, 0, 0.144, 0.177, 0.143);
    for (const dir of [-1, 1]) {
      const fold = oval(
        leg,
        "#242236",
        s * 0.098,
        -0.255,
        dir * 0.073,
        0.034,
        0.164,
        0.035,
      );
      fold.rotation.z = -s * 0.08;
    }
    const knee = group(leg, 0, -0.38, 0);
    layer(knee, "#352932", -0.25, 0.34, 0.09, 0.073);
    for (let j = 0; j < 4; j++)
      layer(
        knee,
        "#79574a",
        -0.19 - j * 0.046,
        0.026,
        0.094 - j * 0.004,
        0.094 - j * 0.004,
      );
    oval(knee, ink, 0, -0.41, 0.057, 0.105, 0.095, 0.176);
    layer(knee, ink, -0.132, 0.056, 0.104, 0.095);
    layer(knee, trim, -0.149, 0.011, 0.101, 0.1);
    oval(knee, ink, 0, -0.239, 0.08, 0.046, 0.143, 0.02);
    oval(knee, trim, 0, -0.216, 0.099, 0.016, 0.022, 0.005);
    oval(knee, "#50352b", 0, -0.468, 0.056, 0.11, 0.035, 0.182);
    const arm = group(body, s * 0.259, 0.487);
    oval(arm, cloth, 0, -0.097, 0, 0.122, 0.2, 0.134);
    layer(arm, cloth, -0.21, 0.206, 0.109, 0.132);
    layer(arm, rival ? belt : "#aa987d", -0.301, 0.035, 0.136, 0.134);
    const fore = group(arm, 0, -0.337);
    layer(fore, skin, -0.138, 0.32, 0.084, 0.063);
    for (let j = 0; j < 6; j++)
      layer(
        fore,
        j % 2 ? "#59322a" : "#794735",
        -0.1 - j * 0.037,
        0.043,
        0.09 - j * 0.004,
        0.089 - j * 0.004,
      );
    oval(fore, skin, 0, -0.348, 0.018, 0.1, 0.11, 0.102);
    for (let n = -1.5; n < 2; n++)
      oval(fore, skin, n * 0.039, -0.401, 0.047, 0.026, 0.052, 0.052);
    oval(fore, skin, -s * 0.07, -0.346, 0.074, 0.045, 0.072, 0.038);
    layer(fore, belt, -0.273, 0.023, 0.075, 0.077);
    layer(arm, ink, -0.27, 0.016, 0.134, 0.134);
    layer(arm, trim, -0.247, 0.009, 0.132, 0.133);
    layer(fore, ink, -0.062, 0.038, 0.096, 0.097);
    layer(fore, trim, -0.084, 0.012, 0.094, 0.094);
    oval(fore, ink, 0, -0.325, -0.039, 0.099, 0.078, 0.071);
    box(fore, trim, 0, -0.334, -0.107, 0.039, 0.039, 0.009).rotation.z = 0.785;
    const streak = new T.Mesh(
      new T.ConeGeometry(0.085, 0.56, 12),
      new T.MeshBasicMaterial({
        color: rival ? 0xff6433 : 0xffd77e,
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
      }),
    );
    streak.position.y = -0.07;
    fore.add(streak);
    return {
      arm,
      fore,
      wrist: group(fore, 0, -0.35, 0),
      s,
      leg,
      knee,
      ankle: group(knee, 0, -0.41, 0),
      streak,
    };
  });
  const shadow = new T.Mesh(
    new T.PlaneGeometry(1.88, 1.88),
    new T.MeshBasicMaterial({
      map: shadowMap,
      depthWrite: false,
      transparent: true,
      opacity: 0.92,
    }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.scale.y = 0.56;
  shadow.position.y = 0.016;
  root.add(shadow);
  for (const sign of [-1, 1]) {
    const foot = shadow.clone();
    foot.position.set(0.359 * sign, 0.017, sign * 0.08);
    foot.scale.set(0.24, 0.36, 1);
    root.add(foot);
  }
  const shield = new T.Mesh(
    new T.TorusGeometry(0.24, 0.018, 8, 28, Math.PI * 1.15),
    new T.MeshBasicMaterial({
      color: rival ? 0xffb347 : 0x7dd3fc,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    }),
  );
  shield.position.set(0, 0.43, 0.34);
  shield.rotation.set(0.25, 0, -Math.PI * 0.075);
  shield.visible = false;
  body.add(shield);
  // Only the active arms should be visible from inside the player rig.
  if (!rival) {
    root.traverse((node) => node.layers.set(1));
    arms.forEach(({ arm }) => arm.traverse((node) => node.layers.set(0)));
  }
  const smooth = arms.map(() => ({
    target: { x: 0, y: -0.13, z: 0.39, roll: 0 },
    weight: 0,
  }));
  const crown = group(head, 0, 0.1, 0),
    mantle = group(body, 0, 0.56, 0);
  if (rival)
    for (const sign of [-1, 1]) {
      box(crown, belt, sign * 0.17, 0.14, 0.19, 0.055, 0.34, 0.045).rotation.z =
        -sign * 0.97;
      box(crown, belt, sign * 0.31, 0.29, 0.19, 0.035, 0.19, 0.045).rotation.z =
        -sign * 0.26;
      for (let i = 0; i < 3; i++)
        box(
          mantle,
          i === 2 ? belt : ink,
          sign * (0.217 + i * 0.015),
          -0.045 * i,
          0,
          0.205,
          0.045,
          0.31,
        ).rotation.z = -sign * 0.24;
    }
  let advance = 0,
    lean = 0,
    drop = 0;
  return {
    root,
    head,
    joints: { body, arms },
    costume(i: number) {
      crown.visible = i === 2;
      mantle.visible = i > 0;
      material(cloth).color.set(["#994135", "#1a565e", "#323046"][i]);
      material(belt).color.set(["#ffc479", "#abd9e5", "#d38d31"][i]);
    },
    reset() {
      advance = 0;
      lean = 0;
      drop = 0;
      for (const state of smooth) {
        state.weight = 0;
        state.target.x = 0;
        state.target.y = -0.13;
        state.target.z = 0.39;
        state.target.roll = 0;
      }
    },
    walk(cycle: number, speed: number) {
      for (const { arm, fore, leg, knee, s } of arms) {
        const stride = s * Math.sin(cycle) * speed;
        knee.rotation.x = Math.max(0, Math.cos(cycle) * s) * speed * 0.66;
        leg.rotation.set(-stride * 0.52 - knee.rotation.x * 0.54, 0, s * 0.12);
        arm.rotation.set(stride * 0.55 - 0.1, 0, s * 0.15);
        fore.rotation.x = -0.42 - speed * 0.28;
      }
      body.rotation.set(0.08 + speed * 0.12, Math.sin(cycle) * speed * 0.16, 0);
      body.position.y += 0.054 * speed * Math.abs(Math.sin(cycle));
      root.position.y = 0;
    },
    animate(
      t: number,
      d: Duel,
      mix: number,
      control?: {
        lean: number;
        drop: number;
        free: boolean;
        hands: Pair<Hand | null>;
      },
      dt = 1 / 60,
    ) {
      const blend = 1 - Math.exp(-dt * ARM_SMOOTHING_RATE);
      // Drop invalid tracker frames before they poison the smoothed joints.
      if (
        control &&
        (!Number.isFinite(control.lean) ||
          !Number.isFinite(control.drop) ||
          control.hands.some(
            (hand) =>
              hand &&
              ![hand.x, hand.y, hand.z, hand.roll].every(Number.isFinite),
          ))
      )
        control = undefined;
      lean += ((control?.lean ?? 0) - lean) * blend;
      drop += ((control?.drop ?? 0) - drop) * blend;
      // Follow measured reach independently of the combat cooldown.
      const reach = control?.free
        ? Math.max(control.hands[0]?.z ?? 0, control.hands[1]?.z ?? 0)
        : 0;
      advance += (T.MathUtils.smoothstep(reach, 0.46, 0.68) - advance) * blend;
      const playerStrike =
        d.attack <= 0
          ? 0
          : d.attack > 0.44
            ? 0
            : Math.pow(
                Math.max(0, 1 - Math.abs(d.attack - 0.33) / 0.165),
                0.72,
              );
      const playerChamber =
        !control?.free && d.attack > 0.44
          ? Math.sin(((0.58 - d.attack) / 0.14) * Math.PI)
          : 0;
      const strike = rival
        ? Math.max(0, 1 - Math.abs(d.next - 0.008) / 0.22, d.swing / 0.22)
        : playerStrike;
      const wind = rival
        ? Math.max(0, 1 - Math.abs(d.next - 0.38) / 0.34)
        : playerChamber;
      const slip = rival
        ? 0
        : Math.sin((Math.max(0, d.evade) * Math.PI) / 0.68);
      const hit = Math.max(0, rival ? d.recoil : d.hurt);
      const side = rival ? (d.swing > 0 ? d.swingSide : d.enemySide) : -d.side;
      const readBrace =
        rival &&
        d.phase === "fight" &&
        d.anticipatedSide !== 0 &&
        strike < 0.15 &&
        hit <= 0;
      const guard = rival
        ? (!!d.cover && d.attack < 0.48) ||
          (d.notice === "Deflected" && d.fade > 0.25)
        : d.guard;
      const anyGuard = rival ? guard : d.guard;
      const blockFlash =
        (rival && d.notice === "Deflected" && d.fade > 0.25) ||
        (!rival && d.notice === "Guarded" && d.fade > 0.25);
      shield.visible = mix > 0.5 && (anyGuard || blockFlash || readBrace);
      if (shield.visible) {
        shield.position.x =
          rival && d.anticipatedSide !== 0 ? -d.anticipatedSide * 0.14 : 0;
        const shieldScale = blockFlash
          ? 1.18
          : readBrace && !anyGuard
            ? 0.92 + 0.04 * Math.sin(t * 7)
            : 1 + 0.04 * Math.sin(t * 8);
        shield.scale.setScalar(shieldScale);
        (shield.material as T.MeshBasicMaterial).opacity = blockFlash
          ? 0.92
          : anyGuard
            ? 0.55
            : 0.32;
      }
      root.position.set(
        (rival ? 1 : -1) *
          (0.82 - Math.max(0.6 * strike, advance * 0.49) + hit * 0.68) +
          (1 - mix) * 0.19,
        0,
        (rival ? -2.5 : 0.98) * (1 - mix) + slip * d.direction * 0.48,
      );
      root.rotation.y =
        (rival ? -0.84 : 2.76) * (1 - mix) + (rival ? -1.49 : 1.63) * mix;
      body.position.y =
        0.86 +
        0.017 * Math.sin(3 * t + Number(rival)) -
        (anyGuard ? 0.065 : 0) -
        Math.max(0.19 * drop, (d.direction === 0 ? 0.28 : 0.18) * slip);
      const isRightCross = side === -1;
      const coilScale =
        rival && d.enemyReadReason !== "alternating" ? 0.72 : 0.55;
      const twist = control?.free
        ? T.MathUtils.clamp(
            ((control.hands[1]?.z ?? 0.39) - (control.hands[0]?.z ?? 0.39)) *
              0.7,
            -0.25,
            0.25,
          )
        : 0;
      const readYaw =
        twist * (1 - strike) +
        (readBrace && !anyGuard ? d.anticipatedSide * 0.14 : 0);
      body.rotation.set(
        0.08 +
          (anyGuard ? 0.14 : 0) +
          Math.max(drop, d.direction === 0 ? slip : 0) * 0.34 +
          strike * (isRightCross ? 0.38 : 0.3) +
          advance * 0.21 -
          hit * 1.85 -
          wind * 0.28,
        -side * strike * (isRightCross ? 0.46 : 0.34) +
          side * wind * coilScale +
          readYaw,
        0.02 * Math.sin(t * 2) + slip * d.direction * 0.18 + lean * 0.25,
      );
      arms.forEach(({ arm, fore, s, leg, knee, streak }, index) => {
        knee.rotation.x = 0.16 * advance + 0.12 * strike + 0.23 * hit;
        leg.rotation.set(
          -knee.rotation.x * 0.55 - s * 0.2 - strike * s * side * 0.19,
          0,
          s * (0.26 + strike * 0.11),
        );
        const reach = side === s ? strike : 0;
        streak.visible = reach > 0.12;
        streak.material.opacity = 0.56 * reach;
        streak.scale.set(reach, reach * 1.25, reach);
        const chamber = side === s ? wind : 0;
        const braceArm = readBrace && s === -d.anticipatedSide ? 0.38 : 0;
        const offGuard = guard || (side !== s && strike > 0.1);
        arm.rotation.set(
          -0.19 -
            mix * 0.44 -
            reach * (isRightCross ? 1.02 : 1.12) -
            (offGuard ? 0.68 : braceArm) +
            chamber * 0.72,
          reach * s * (isRightCross ? 0.22 : 0.06),
          s *
            (0.23 -
              0.33 * mix -
              0.26 * reach -
              (offGuard ? 0.28 : braceArm * 0.4)),
        );
        fore.rotation.x =
          -0.23 -
          mix * 1.35 +
          reach * 1.56 -
          (offGuard ? 0.46 : braceArm * 0.6) -
          chamber * 0.35;
        const tracked = control?.hands[s === 1 ? 0 : 1],
          state = smooth[index];
        state.weight += ((tracked ? 1 : 0) - state.weight) * blend;
        if (tracked)
          for (const key of ["x", "y", "z", "roll"] as const)
            state.target[key] += (tracked[key] - state.target[key]) * blend;
        if (state.weight > 0.001) {
          const pose = solveArm(
            {
              ...state.target,
              z: state.target.z + reach * 0.23,
              y: state.target.y + reach * 0.065,
            },
            s,
          );
          const influence =
            state.weight * (1 - 0.38 * reach - (guard ? 0.25 : 0));
          arm.quaternion.slerp(pose.upper, influence);
          fore.quaternion.slerp(pose.lower, influence);
        }
      });
      tails.forEach((tail, i) =>
        tail.forEach((j, k) => {
          j.rotation.y =
            k === 0
              ? -0.95 + i * 0.15
              : Math.sin(4 * t - k * 0.59 + i) * 0.09 +
                Math.sin(2.4 * t - k * 0.31) * 0.026;
          j.rotation.x =
            k === 0
              ? -0.17 - i * 0.163 + strike * 0.21
              : Math.cos(4 * t - k * 0.5 + i) * 0.076;
          j.rotation.z = k === 0 ? 0.54 : 0.05;
        }),
      );
    },
  };
}
