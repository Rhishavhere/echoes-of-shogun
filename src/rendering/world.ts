import { settings } from "../settings";
import * as T from "three";
import { inlay } from "./stone";
export function world(scene: T.Scene) {
  let seed = 72;
  const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  scene.background = new T.Color(0x86bed2);
  scene.fog = new T.FogExp2(0x4885a2, 0.047);
  scene.add(new T.HemisphereLight(0xbfeaff, 0x66506b, 1.65));
  const sun = new T.DirectionalLight(0xffedc1, 2.65);
  sun.position.set(4, 7, -6);
  scene.add(sun, sun.target);
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, {
    left: -6,
    right: 6,
    bottom: -6,
    top: 6,
    near: 0.5,
    far: 22,
  });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias = 0.012;
  sun.shadow.bias = -0.0003;
  const fill = new T.DirectionalLight(0xffc09a, 1.04);
  fill.position.set(-5, 4, 3);
  scene.add(fill);
  const box = new T.BoxGeometry(),
    rock = new T.DodecahedronGeometry(1),
    leaf = new T.OctahedronGeometry(),
    pole = new T.CylinderGeometry(0.46, 0.52, 1, 12);
  const batches = new Map<
    T.BufferGeometry,
    { matrix: T.Matrix4; color: T.Color }[]
  >();
  const dummy = new T.Object3D();
  function put(
    g: T.BufferGeometry,
    c: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    rz = 0,
    ry = 0,
    rx = 0,
  ) {
    dummy.position.set(x, y, z);
    dummy.rotation.set(rx, ry, rz);
    dummy.scale.set(w, h, d);
    dummy.updateMatrix();
    if (!batches.has(g)) batches.set(g, []);
    batches
      .get(g)!
      .push({ matrix: dummy.matrix.clone(), color: new T.Color(c) });
  }
  function beam(c: string, a: T.Vector3, b: T.Vector3, width: number) {
    const v = b.clone().sub(a),
      p = a.clone().lerp(b, 0.5);
    const e = new T.Euler().setFromQuaternion(
      new T.Quaternion().setFromUnitVectors(
        new T.Vector3(0, 1, 0),
        v.clone().normalize(),
      ),
    );
    put(
      pole,
      c,
      p.x,
      p.y,
      p.z,
      width,
      v.length() + width * 0.32,
      width,
      e.z,
      e.y,
      e.x,
    );
  }
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext("2d")!,
    grad = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [p, a] of [
    [0, 1],
    [0.1, 0.66],
    [0.3, 0.23],
    [1, 0],
  ])
    grad.addColorStop(p, "rgba(255,255,255," + a + ")");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const map = new T.CanvasTexture(canvas);
  function glow(
    x: number,
    y: number,
    z: number,
    size: number,
    color: string,
    opacity: number,
  ) {
    const s = new T.Sprite(
      new T.SpriteMaterial({
        map,
        color,
        transparent: true,
        opacity,
        depthWrite: false,
        blending: T.AdditiveBlending,
        fog: false,
      }),
    );
    s.position.set(x, y, z);
    s.scale.setScalar(size);
    scene.add(s);
    return s;
  }
  const moon = new T.Mesh(
    new T.CircleGeometry(3.2, 72),
    new T.MeshBasicMaterial({ color: 0xfff6d6, fog: false }),
  );
  moon.position.set(13, 10, -35);
  scene.add(moon);
  const haloLight = glow(13, 10, -34, 23, "#ffe8bb", 0.95);
  const petal = new T.Shape();
  petal.moveTo(0, -0.3);
  for (const s of [1, -1]) {
    const points = [
      [0.12, -0.24],
      [0.74, -0.29],
      [0.53, -0.07],
      [1, 0.37],
      [0.51, 0.31],
      [0.49, 0.62],
      [0.21, 0.4],
      [0, 1.25],
    ];
    if (s === -1) points.reverse();
    for (const [x, y] of points) petal.lineTo(x * s, y);
  }
  petal.closePath();
  const maples = new T.InstancedMesh(
    new T.ShapeGeometry(petal),
    new T.MeshBasicMaterial({ side: T.DoubleSide }),
    52,
  );
  maples.frustumCulled = false;
  for (let n = 0; n < 52; n++)
    maples.setColorAt(
      n,
      new T.Color([0xf04c20, 0xa21913, 0xff952c, 0xe13409][n % 4]),
    );
  scene.add(maples);
  const rim = new T.DirectionalLight(0xff8137, 3);
  rim.position.set(2, 2, -4);
  scene.add(rim);
  const dark = "#231a25",
    red = "#ff421d",
    gold = "#f8ac4a",
    roof = "#153242";
  put(box, "#172634", 0, -0.32, 0, 90, 0.5, 100);
  for (let j = -17; j <= 6; j++)
    for (let i = -6; i <= 6; i++) {
      put(
        box,
        ["#465766", "#52646b", "#405266", "#485769"][Math.floor(r() * 4)],
        i * 1.28 + (j % 2) * 0.64,
        -0.105 + r() * 0.01,
        j * 0.81,
        1.268,
        0.2,
        0.798,
      );
    }
  for (let i = 0; i < 10; i++)
    put(box, "#566471", 0.32, i * 0.105, -3.8 - i * 0.37, 5.5, 0.16, 0.39);
  function gate(x: number, y: number, z: number, s: number) {
    function part(
      c: string,
      a: number,
      b: number,
      w: number,
      h: number,
      d: number,
      tilt = 0,
      depth = 0,
    ) {
      put(
        box,
        c,
        x + a * s,
        y + b * s,
        z + depth * s,
        w * s,
        h * s,
        d * s,
        tilt,
      );
    }
    for (const sign of [-1, 1]) {
      put(
        pole,
        red,
        x + sign * 1.83 * s,
        y + 1.93 * s,
        z,
        0.42 * s,
        3.9 * s,
        0.42 * s,
        sign * 0.045,
      );
      for (const [b, w, h, c] of [
        [0.32, 0.5, 0.7, dark],
        [0.69, 0.5, 0.05, gold],
        [3.68, 0.56, 0.14, dark],
        [3.55, 0.47, 0.05, gold],
      ] as const)
        put(
          pole,
          c,
          x + sign * (1.92 - b * 0.045) * s,
          y + b * s,
          z,
          w * s,
          h * s,
          w * s,
        );
    }
    part(red, 0, 3, 5.48, 0.22, 0.24);
    part(red, 0, 3.83, 6.2, 0.27, 0.45);
    part(dark, 0, 3.58, 0.65, 1.02, 0.32);
    part(gold, 0, 3.58, 0.56, 0.88, 0.36);
    part(dark, 0, 3.58, 0.5, 0.82, 0.38);
    for (let i = -1; i <= 1; i++)
      part(gold, 0, 3.58 + i * 0.21, 0.115, 0.115, 0.4, 0.78);
    for (let i = -16; i <= 16; i++) {
      let a = i * 0.207,
        b = 4.09 + 0.39 * (i / 16) ** 4;
      part(roof, a, b, 0.23, 0.28, 0.89, 0.44 * (i / 16) ** 3);
      part(dark, a, b - 0.14, 0.23, 0.09, 0.95, 0.44 * (i / 16) ** 3);
      part("#47818a", a, b + 0.15, 0.22, 0.055, 0.9, 0.44 * (i / 16) ** 3);
    }
    for (let i = -16; i <= 16; i++) {
      const b = 2.47 + 0.39 * (i / 16) ** 2;
      part("#b99863", i * 0.11, b, 0.13, 0.052, 0.06, i * 0.027);
      if (i % 4 === 0)
        for (let j = 0; j < 3; j++)
          part(
            "#ffefd6",
            i * 0.11 + j * 0.028,
            b - 0.085 - j * 0.093,
            0.085,
            0.126,
            0.02,
            j === 1 ? -0.48 : 0.32,
          );
    }
  }
  gate(0.32, 1, -7, 0.92);
  gate(0.32, 0.2, -13, 0.91);
  gate(0.32, 0.2, -18, 0.9);
  const lampMat = new T.MeshBasicMaterial({ color: 0xffda80 });
  const lanternRoof = new T.CylinderGeometry(0.13, 0.52, 0.23, 4);
  function lantern(x: number, y: number, z: number) {
    put(box, dark, x, y + 0.52, z, 0.14, 1.04, 0.14);
    put(box, "#43414a", x, y + 0.15, z, 0.45, 0.3, 0.45);
    for (const a of [-1, 1]) {
      put(box, dark, x, y + 1.23 + a * 0.29, z, 0.59, 0.075, 0.59);
      for (const b of [-1, 1])
        put(
          box,
          dark,
          x + a * 0.196,
          y + 1.23,
          z + b * 0.196,
          0.037,
          0.54,
          0.037,
        );
    }
    put(lanternRoof, roof, x, y + 1.66, z, 1, 1, 1, 0, 0.785);
    put(rock, dark, x, y + 1.82, z, 0.08, 0.12, 0.08);
    const light = new T.Mesh(box, lampMat);
    light.scale.set(0.37, 0.51, 0.37);
    light.position.set(x, y + 1.23, z);
    scene.add(light);
    glow(x, y + 1.23, z + 0.26, 2.9, "#ff761d", 0.94);
    if (z > -7 && z < 5) {
      const l = new T.PointLight(0xff7520, 8, 4);
      l.position.set(x, y + 1.18, z);
      scene.add(l);
    }
  }
  for (const a of [-1, 1]) {
    lantern(a * 3, 0, -1.7);
    lantern(0.32 + a * 2.48, 0.48, -5.35);
    lantern(0.32 + a * 2.41, 1, -7.6);
    lantern(0.32 + a * 1.6, 0, -10);
  }
  for (let i = 0; i < 470; i++) {
    const x = r() * 50 - 24,
      z = -r() * 33;
    if (Math.abs(x - 1) < 3.6 || (z > -4 && Math.abs(x) < 6)) continue;
    const w = 0.16 + r() * 0.59;
    put(pole, "#132334", x, 6, z, w, 15, w, r() * 0.16 - 0.08);
    for (let j = 0; j < 6; j++)
      put(
        rock,
        "#143447",
        x + r() * 3 - 1,
        6 + r() * 7,
        z,
        1 + r() * 2,
        0.6 + r(),
        1.8,
        r() * 0.56,
      );
  }
  function branch(
    a: T.Vector3,
    angle: number,
    len: number,
    w: number,
    depth: number,
  ) {
    const b = a
      .clone()
      .add(
        new T.Vector3(Math.sin(angle) * len, Math.cos(angle) * len, r() - 0.5),
      );
    if (Math.abs(b.x - 1) < 2.98 && b.y < 5.9) b.y = 5.9;
    beam("#221925", a, b, w);
    if (depth > 0) {
      for (const t of [-1, 1])
        branch(
          b,
          angle + t * (0.25 + r() * 0.66),
          len * 0.74,
          w * 0.63,
          depth - 1,
        );
    } else {
      for (let j = 0; j < 240; j++) {
        const n = r() * 6.28,
          d = Math.sqrt(r()) * 1.25;
        put(
          leaf,
          ["#a20c14", "#ff360c", "#f6531b", "#a30f21"][j % 4],
          b.x + Math.cos(n) * d,
          b.y + r() * 0.54 - d * 0.42,
          b.z + Math.sin(n) * d,
          0.05 + r() * 0.15,
          0.025,
          0.11,
          r() * 1.6 - 0.8,
          n,
          r(),
        );
      }
    }
  }
  branch(new T.Vector3(6.65, 0, -4.4), -0.28, 2.8, 0.7, 4);
  branch(new T.Vector3(-5.4, 0, -4.3), 0.36, 2.65, 0.73, 4);
  branch(new T.Vector3(-5.8, 0, -9), 0.3, 2.1, 0.55, 3);
  for (let i = 0; i < 380; i++) {
    const z = 2 - r() * 16,
      x = (r() < 0.5 ? -1 : 1) * (3.65 + r() * 5) + (z < -4 ? 1 : 0);
    const s = 0.15 + r() * 0.93;
    put(rock, "#223448", x, 0.05, z, s, s * 0.69, s, 0.3, r() * 6);
    for (let j = 0; j < 12; j++)
      put(
        leaf,
        j % 2 ? "#29716a" : "#456649",
        x + r() * 1.4 - 0.7,
        0.18,
        z + r(),
        0.062,
        0.2 + r() * 0.36,
        0.07,
        r() * 1.8 - 0.9,
        r() * 6,
      );
  }
  for (let i = 0; i < 550; i++)
    put(
      leaf,
      i % 2 ? "#cf381a" : "#fa8a35",
      r() * 10 - 5,
      0.011,
      r() * 8 - 5,
      0.03 + r() * 0.065,
      0.008,
      0.035,
      0,
      r() * 6,
    );
  inlay(scene);
  // Moss along the stair edges and clusters of five-petalled wildflowers.
  for (const side of [-1, 1]) {
    for (let j = 0; j < 10; j++) {
      for (let k = 0; k < 14; k++) {
        const x = 0.32 + side * (2.85 - r() ** 3 * 1.13);
        put(
          rock,
          k % 3 ? "#507541" : "#334c32",
          x,
          j * 0.105 + 0.056,
          -3.8 - j * 0.37 + r() * 0.33,
          0.11 + r() * 0.26,
          0.042 + r() * 0.08,
          0.14,
        );
      }
    }
    for (let i = 0; i < 65; i++) {
      const x = side * (2.95 + r() * 1.62),
        z = 1 - r() * 6;
      const y = 0.24 + r() * 0.4;
      const color = i % 4 ? "#dd997b" : "#ffe8a7";
      for (let j = 0; j < 6; j++) {
        const a = j * 1.257,
          px = x + r() * 0.42,
          pz = z + r() * 0.4,
          py = y + r() * 0.23;
        put(
          leaf,
          "#304f42",
          px,
          py * 0.22,
          pz,
          0.054,
          py * 0.44,
          0.067,
          a * 0.14,
          a,
        );
        put(pole, "#506932", px, py * 0.5, pz, 0.01, py, 0.01);
        put(
          leaf,
          "#718949",
          px + 0.054,
          py - 0.11,
          pz,
          0.105,
          0.034,
          0.05,
          0.54,
          a,
        );
        for (let k = 0; k < 5; k++) {
          const b = k * 1.257;
          put(
            leaf,
            color,
            px + 0.036 * Math.cos(b),
            py,
            pz + 0.036 * Math.sin(b),
            0.034,
            0.021,
            0.024,
            0.33,
            -b,
          );
        }
        put(rock, "#ffc03f", px, py + 0.012, pz, 0.024, 0.023, 0.024);
      }
    }
    for (let j = 0; j < 9; j++) {
      const x = side * (4.1 + r() * 2),
        z = -r() * 7;
      put(pole, "#273b3e", x, 1.72, z, 0.08, 3.45, 0.08);
      for (let i = 0; i < 10; i++) {
        put(
          leaf,
          i % 2 ? "#587753" : "#4e8057",
          x + r() - 0.5,
          1.2 + r() * 2.3,
          z,
          0.067,
          0.38,
          0.08,
          r() * 2 - 1,
          r() * 6,
        );
      }
    }
  }
  // Extend the tree line into the first-person camera's side-view sightline.
  for (let i = 0; i < 96; i++) {
    const x = 6 + r() * 21;
    const z = 16 * r();
    const w = 0.25 + r() * 0.75;
    put(pole, "#132334", x, 5, z, w, 12, w, r() * 0.14 - 0.07);
    put(rock, "#143447", x, 5 + r() * 3, z, 2, 1.2, 2);
    put(rock, "#223448", x, 0, z, 1.2, r(), 1.2);
  }
  // The upper road, cedar groves and river crossing.
  gate(0, 0, 38, 1.87);
  gate(0, 0, 55, 1.8);
  put(box, "#214957", 0, -0.33, 35, 86, 0.43, 64);
  for (let i = 0; i < 120; i++) {
    const z = 5.46 + i * 0.5,
      bridge = z > 13 && z < 30;
    if (bridge)
      put(box, i % 3 ? "#854937" : "#773f32", 0, -0.075, z, 6.48, 0.15, 0.486);
    else
      for (let j = -2; j <= 2; j++)
        put(
          box,
          ["#465766", "#52646b", "#405266", "#485769"][Math.floor(r() * 4)],
          j * 1.32,
          -0.076,
          z,
          1.305,
          0.15,
          0.493,
        );
    for (const a of [-1, 1]) {
      if (bridge) {
        if (i % 4 === 0) {
          put(box, red, 3.15 * a, 0.48, z, 0.18, 1.18, 0.18);
          put(pole, gold, 3.15 * a, 1.12, z, 0.24, 0.14, 0.24);
        }
        for (const h of [0.4, 0.91])
          put(box, red, 3.15 * a, h, z, 0.115, 0.13, 0.505);
        put(
          box,
          "#84ada3",
          a * (3.4 + r() * 12),
          -0.105,
          z,
          0.1 + r() * 2,
          0.01,
          0.054,
        );
      } else {
        const x = a * (4.3 + r() * 4);
        put(rock, "#26474a", x, 0.1, z, 1 + r(), 0.26 + r(), 1.1);
        if (i % 4 === 0) {
          put(pole, dark, x, 3.8, z, 0.42, 8, 0.48, a * 0.13);
          for (let n = 0; n < 10; n++)
            put(
              rock,
              ["#881f2b", "#d74224", "#ee7624", "#a53227"][n % 4],
              x - a * 0.5 + r() * 3 - 1.5,
              5 + r() * 2,
              z + r() * 2,
              1 + r(),
              0.5 + r() * 0.6,
              1 + r(),
            );
        }
      }
      if (i % 2 === 0) {
        const x = a * (10 + r() * 14);
        put(pole, "#1b303e", x, 6, z, 0.64, 14, 0.64);
        put(rock, "#153147", x, 6 + r() * 4, z, 3, 4, 3);
      }
      for (let j = 0; j < 3; j++)
        put(
          leaf,
          j ? "#ef6e27" : "#ffd883",
          a * (1.5 + r() * 1.56),
          0.01,
          z + r(),
          0.084,
          0.013,
          0.045,
          0,
          r() * 6,
        );
    }
  }
  for (const sign of [-1, 1])
    for (const z of [8, 13, 18, 25, 30, 36, 45, 52, 59])
      lantern(sign * 3.26, 0, z);
  for (let i = 0; i < 5; i++) {
    const w = 5.6 - i * 0.72,
      y = 1 + i * 2.2;
    put(box, dark, -10, y, 14, w, 2.2, w);
    for (let j = -2; j <= 2; j++)
      put(
        box,
        gold,
        -10 + j * w * 0.155,
        y,
        14 + w * 0.502,
        w * 0.09,
        0.81,
        0.06,
      );
    for (let j = 0; j < 5; j++)
      put(
        box,
        roof,
        -10,
        y + 0.81 + j * 0.16,
        14,
        w + 2 - j * 0.5,
        0.19,
        w + 2 - j * 0.5,
      );
  }

  // Moon Gate garden. Keep the low planting outside the walking corridor.
  const paper = new T.SphereGeometry(0.5, 12, 8);
  const bulbs: { x: number; y: number; z: number; size: number }[] = [];
  function chochin(x: number, y: number, z: number, size: number) {
    bulbs.push({ x, y, z, size });
    for (const a of [-1, 1])
      put(
        pole,
        dark,
        x,
        y + a * 0.47 * size,
        z,
        size * 0.56,
        size * 0.14,
        size * 0.56,
      );
    put(pole, gold, x, y - 0.65 * size, z, 0.04, size * 0.25, 0.04);
    put(pole, red, x, y - 0.88 * size, z, 0.055, size * 0.29, 0.055);
  }
  for (const side of [-1, 1]) {
    for (const z of [36.3, 40.1, 48, 53]) {
      branch(new T.Vector3(side * 4.9, 0, z), -side * 0.57, 1.85, 0.45, 2);
    }
    for (let k = 0; k <= 14; k++) {
      const x = side * 4.15,
        z = 32 + k * 2;
      put(box, "#73231b", x, 0.57, z, 0.15, 1.3, 0.15);
      put(box, gold, x, 1.18, z, 0.2, 0.1, 0.2);
      if (k < 14) {
        for (const y of [0.38, 0.94])
          put(box, "#aa3420", x, y, z + 1, 0.12, 0.115, 2);
        put(box, dark, x, 1.025, z + 1, 0.16, 0.058, 2);
        for (let j = 1; j <= 7; j++)
          put(box, "#802220", x, 0.63, z + j * 0.25, 0.05, 0.61, 0.066);
      }
    }
    for (let j = 0; j < 116; j++) {
      const z = 32 + j * 0.24,
        x = side * (3.22 + r() * 0.56),
        h = 0.13 + r() * 0.28;
      put(rock, "#42484d", x, 0.04, z, 0.48, h, 0.56);
      put(
        rock,
        j % 3 ? "#69772d" : "#888738",
        x,
        h * 0.78,
        z,
        0.42,
        h * 0.46,
        0.42,
      );
      for (let k = 0; k < 5; k++) {
        const vx = x - side * (0.16 + r() * 0.48),
          vy = 0.16 + r() * 0.32;
        put(
          leaf,
          "#809641",
          vx,
          vy * 0.5,
          z,
          0.036,
          vy * 0.75,
          0.044,
          r() - 0.5,
          r() * 3,
        );
        if (k % 2 === 0)
          put(
            leaf,
            j % 2 ? "#ffd677" : "#f7401e",
            vx,
            vy,
            z,
            0.052,
            0.098,
            0.05,
            r() - 0.5,
          );
      }
    }
    for (const z of [34, 40, 46, 52]) {
      const x = side * 3.9;
      put(pole, dark, x, 1.65, z, 0.095, 3.4, 0.095);
      put(rock, gold, x, 3.39, z, 0.085, 0.115, 0.085);
      let prev = new T.Vector3(x, 3.24, z);
      for (let k = 1; k <= 12; k++) {
        const p = new T.Vector3(
          x,
          3.24 - 0.85 * Math.sin((Math.PI * k) / 12),
          z + k / 2,
        );
        beam(dark, prev, p, 0.035);
        if (k % 3 === 1) chochin(x, p.y - 0.25, p.z, 0.44);
        prev = p;
      }
    }
  }
  // Ash river district. Deep eaves, glowing shoji and gold roof ridges.
  const windows: T.Matrix4[] = [];
  function inn(x: number, z: number, width: number, floors: number) {
    for (let n = 0; n < floors; n++) {
      const y = n * 1.82 + 0.86,
        w = width - n * 0.24;
      put(box, "#381f28", x, y, z, w, 1.88, w);
      for (const side of [-1, 1]) {
        for (let j = -2; j <= 2; j++) {
          const offset = j * w * 0.178;
          for (const across of [false, true]) {
            const dx = across ? side * w * 0.505 : offset,
              dz = across ? offset : side * w * 0.505;
            dummy.position.set(x + dx, y, z + dz);
            dummy.rotation.set(0, 0, 0);
            dummy.scale.set(
              across ? 0.04 : w * 0.148,
              0.86,
              across ? w * 0.148 : 0.04,
            );
            dummy.updateMatrix();
            windows.push(dummy.matrix.clone());
            put(
              box,
              dark,
              x + dx * 1.015,
              y,
              z + dz * 1.015,
              across ? 0.05 : 0.026,
              0.89,
              across ? 0.026 : 0.05,
            );
          }
        }
        for (const dy of [-0.51, 0.16, 0.5]) {
          put(box, dark, x, y + dy, z + side * w * 0.52, w, 0.055, 0.08);
          put(box, dark, x + side * w * 0.52, y + dy, z, 0.08, 0.055, w);
        }
        for (const corner of [-1, 1]) {
          put(
            pole,
            red,
            x + corner * w * 0.49,
            y,
            z + side * w * 0.49,
            0.14,
            1.9,
            0.14,
          );
        }
      }
      for (let k = 0; k < 5; k++) {
        const edge = w + 1.32 - k * 0.46;
        put(
          box,
          k === 0 ? "#182032" : roof,
          x,
          y + 0.77 + k * 0.1,
          z,
          edge,
          0.13,
          edge,
        );
      }
      put(box, gold, x, y + 0.684, z, w + 1.23, 0.036, w + 1.23);
    }
  }
  for (const sign of [-1, 1]) {
    inn(sign * 6.9, 17.7, 3.7, 2);
    inn(sign * 8.1, 23.3, 4.1, 1);
    inn(sign * 7.4, 11, 4.1, 3);
    for (let j = 0; j < 9; j++) {
      const z = 13.45 + j * 2;
      put(box, dark, sign * 3.15, 0.94, z, 0.26, 0.15, 0.26);
      for (const height of [0.24, 0.69])
        put(box, "#6d2528", sign * 3.15, height, z, 0.16, 0.08, 0.16);
      if (j % 3 === 0) {
        put(pole, dark, sign * 3.15, 1.46, z, 0.09, 1.45, 0.09);
        put(box, dark, sign * 3.15, 2.18, z, 0.13, 0.09, 1.25);
        chochin(sign * 3.15, 1.9, z + 0.48, 0.45);
        chochin(sign * 3.15, 1.9, z - 0.48, 0.45);
      }
    }
    for (const x of [1.61, 2.88]) {
      put(box, "#38202a", sign * x, 0.003, 21.52, 0.122, 0.008, 17);
      for (let j = 0; j < 34; j++)
        put(
          pole,
          "#bb814a",
          sign * x,
          0.01,
          13.46 + j * 0.5,
          0.056,
          0.012,
          0.056,
        );
    }
  }
  const panes = new T.InstancedMesh(
    box,
    new T.MeshBasicMaterial({ color: 0xffb459 }),
    windows.length,
  );
  windows.forEach((matrix, i) => {
    panes.setMatrixAt(i, matrix);
    panes.setColorAt(
      i,
      new T.Color(i % 7 === 1 ? 0x453237 : i % 3 ? 0xffefcf : 0xff9761),
    );
  });
  scene.add(panes);
  const silk = document.createElement("canvas");
  silk.width = 16;
  silk.height = 128;
  const paint = silk.getContext("2d")!,
    wash = paint.createLinearGradient(0, 0, 0, 128);
  for (const [v, tint] of [
    [0, "#4e1914"],
    [0.25, "#ff873a"],
    [0.5, "#fff3b5"],
    [0.75, "#ff873a"],
    [1, "#4e1914"],
  ] as const)
    wash.addColorStop(v, tint);
  paint.fillStyle = wash;
  paint.fillRect(0, 0, 16, 128);
  paint.fillStyle = "#511e2277";
  for (let row = 0; row < 128; row += 8) paint.fillRect(0, row, 16, 1);
  const ribs = new T.CanvasTexture(silk);
  ribs.colorSpace = T.SRGBColorSpace;
  const lamps = new T.InstancedMesh(
    paper,
    new T.MeshBasicMaterial({ map: ribs }),
    bulbs.length,
  );
  bulbs.forEach(({ x, y, z, size }, i) => {
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(size * 0.83, size, size * 0.83);
    dummy.updateMatrix();
    lamps.setMatrixAt(i, dummy.matrix);
    lamps.setColorAt(i, new T.Color(i % 2 ? 0xff9958 : 0xfff1c8));
  });
  scene.add(lamps);
  const reflections = new T.InstancedMesh(
    box,
    new T.MeshBasicMaterial({
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    }),
    280,
  );
  for (let k = 0; k < reflections.count; k++)
    reflections.setColorAt(k, new T.Color(k % 3 ? 0xffb465 : 0xbcd8ed));
  scene.add(reflections);
  const ripple = new T.InstancedMesh(
    new T.RingGeometry(0.93, 1, 22),
    new T.MeshBasicMaterial({
      color: 0xbeddf4,
      blending: T.AdditiveBlending,
      transparent: true,
      opacity: 0.29,
      depthWrite: false,
    }),
    100,
  );
  scene.add(ripple);
  const marker = new T.Group();
  scene.add(marker);
  for (const size of [0.18, 0.28]) {
    const ring = new T.Mesh(
      new T.TorusGeometry(size, 0.014, 5, 4),
      new T.MeshBasicMaterial({ color: 0xffde83, fog: false }),
    );
    marker.add(ring);
  }
  const halo = new T.Mesh(
    new T.RingGeometry(1.39, 1.43, 64),
    new T.MeshBasicMaterial({ color: 0xffce64, side: T.DoubleSide }),
  );
  halo.rotation.x = -Math.PI / 2;
  halo.position.y = 0.017;
  scene.add(halo);
  const mat = new T.MeshLambertMaterial({
    flatShading: true,
  });
  for (const [g, items] of batches) {
    const m = new T.InstancedMesh(g, mat, items.length);
    items.forEach(({ matrix, color }, i) => {
      m.setMatrixAt(i, matrix);
      m.setColorAt(i, color);
    });
    m.receiveShadow = true;
    scene.add(m);
  }
  const drift = new T.InstancedMesh(leaf, new T.MeshBasicMaterial(), 210);
  const seeds = Array.from({ length: 210 }, (_, i) => {
    drift.setColorAt(i, new T.Color(i % 3 ? "#ffce79" : "#ef421b"));
    return [r() * 14 - 7, r() * 8, r() * 10 - 8, 0.5 + r()];
  });
  scene.add(drift);

  const drops = new T.BufferGeometry(),
    coords = new T.BufferAttribute(new Float32Array(6 * 860), 3);
  drops.setAttribute("position", coords);
  const rain = new T.LineSegments(
    drops,
    new T.LineBasicMaterial({
      color: 0xc2e2ff,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    }),
  );
  rain.frustumCulled = false;
  scene.add(rain);
  const motes = new T.BufferGeometry(),
    glints = new T.BufferAttribute(new Float32Array(3 * 95), 3);
  motes.setAttribute("position", glints);
  const fireflies = new T.Points(
    motes,
    new T.PointsMaterial({
      size: 0.045,
      blending: T.AdditiveBlending,
      color: 0xffd46a,
      transparent: true,
      depthWrite: false,
    }),
  );
  fireflies.frustumCulled = false;
  scene.add(fireflies);
  const lightBlue = new T.Color();
  const fog = scene.fog as T.FogExp2,
    sky = scene.background as T.Color;
  return (
    t: number,
    zFocus = 0,
    goal?: number,
    chapter = -1,
    flash = 0,
    title = false,
  ) => {
    const low = settings.quality === "Performance";
    sun.castShadow = settings.quality === "High";
    sun.position.z = zFocus - 6;
    sun.target.position.z = zFocus;
    const i = chapter + 1;
    sky.setHex([0x86bed2, 0xffbc72, 0x657790, 0x18284c][i]);
    fog.color.setHex([0x4885a2, 0xc97a56, 0x495d78, 0x264069][i]);
    fog.density = [0.047, 0.041, 0.069, 0.05][i];
    sun.color.setHex([0xffedc1, 0xffac57, 0xc4ddff, 0x96caff][i]);
    sun.intensity = [2.65, 3.4, 1.95, 2.1][i] + flash * 3;
    fill.color.setHex(chapter === 1 ? 0x94bbeb : 0xffc09a);
    fog.color.lerp(sun.color, 0.34 * flash);
    sky.lerp(sun.color, 0.55 * flash);
    lamps.visible = chapter < 2 && chapter >= 0;
    panes.visible = chapter === 1 || chapter === 0;
    ripple.visible = reflections.visible = chapter === 1;
    if (chapter === 1) {
      dummy.rotation.set(0, 0, 0);
      for (let k = 0; k < reflections.count; k++) {
        const side = k % 2 ? 1 : -1;
        dummy.position.set(
          side * (3.22 + ((k * 1.341) % 2.8)),
          -0.055,
          13 + ((k * 1.437) % 16) + 0.06 * Math.sin(t * 3 + k),
        );
        dummy.scale.set(0.03, 0.006, 0.1 + 0.32 * (1 + Math.sin(k + t * 2)));
        dummy.updateMatrix();
        reflections.setMatrixAt(k, dummy.matrix);
      }
      reflections.instanceMatrix.needsUpdate = true;
      dummy.rotation.set(-Math.PI / 2, 0, 0);
      for (let k = 0; k < ripple.count; k++) {
        const p = (t * 1.9 + k * 0.391) % 1;
        dummy.position.set(
          ((k * 2.33) % 6) - 3,
          0.021,
          13 + ((k * 3.411) % 16),
        );
        dummy.scale.setScalar(0.18 * p);
        dummy.updateMatrix();
        ripple.setMatrixAt(k, dummy.matrix);
        ripple.setColorAt(k, lightBlue.setScalar(0.8 * (1 - p)));
      }
      ripple.instanceMatrix.needsUpdate = true;
      if (ripple.instanceColor) ripple.instanceColor.needsUpdate = true;
    }
    rain.visible = chapter === 1;
    fireflies.visible = chapter === 2;
    drift.visible = chapter < 1;
    drift.count = low ? 90 : 210;
    if (rain.visible) {
      rain.position.z = zFocus;
      const count = low ? 320 : 860;
      drops.setDrawRange(0, count * 2);
      for (let k = 0; k < count; k++) {
        const y = 9 - ((t * (8 + (k % 5)) + k * 0.379) % 9);
        const x = ((k * 7.395) % 18) - 9 + 0.24 * y;
        const z = ((k * 3.3247) % 18) - 14;
        coords.setXYZ(2 * k, x, y, z);
        coords.setXYZ(2 * k + 1, x + 0.06, y + 0.25, z);
      }
      coords.needsUpdate = true;
    }
    if (fireflies.visible) {
      fireflies.position.z = zFocus;
      fireflies.material.opacity = 0.75 + 0.22 * Math.sin(3 * t);
      for (let k = 0; k < 95; k++)
        glints.setXYZ(
          k,
          Math.sin(k * 3.7) * 6 + Math.sin(t * 0.5 + k),
          1.45 + Math.cos(t * 0.65 + k * 2.31) + 0.4 * Math.sin(k + t),
          (-k % 13) + Math.cos(k + t * 0.4),
        );
      glints.needsUpdate = true;
    }

    marker.visible = halo.visible = goal !== undefined;
    marker.position.set(0, 1.7 + 0.12 * Math.sin(t * 3), goal ?? 0);
    halo.position.z = goal ?? 0;
    marker.children[0].rotation.z = t;
    drift.position.z = zFocus;
    maples.visible = rim.visible = title;
    if (title) {
      sky.setHex(0xefa167);
      fog.color.setHex(0x784754);
      fog.density = 0.076;
      sun.color.setHex(0xffba72);
      moon.position.set(0.56, 4.1, -9);
      moon.scale.setScalar(0.58);
      moon.material.color.setHex(0xffd18a);
      haloLight.position.set(0.56, 4.1, -8.8);
      haloLight.scale.setScalar(14);
      haloLight.material.color.setHex(0xff6731);
      for (let j = 0; j < 52; j++) {
        const z = -4.3 + ((j * 3.73) % 6.4);
        const p = (t * (0.12 + (j % 7) * 0.008) + j * 0.37) % 1;
        dummy.position.set(
          -4 + ((j * 1.837 + t * 0.45) % 8) + 0.34 * Math.sin(t + j),
          4.1 - 4.6 * p,
          z,
        );
        dummy.rotation.set(t + j * 0.42, j + t * 0.84, t * 0.51 + j);
        dummy.scale.setScalar(0.019 + (j % 6) * 0.006);
        dummy.updateMatrix();
        maples.setMatrixAt(j, dummy.matrix);
      }
      maples.instanceMatrix.needsUpdate = true;
    } else {
      moon.position.set(8, 7, zFocus - 35);
      moon.scale.setScalar(1);
      moon.material.color.setHex(0xfff6d6);
      haloLight.position.set(13, 10, -34);
      haloLight.scale.setScalar(23);
      haloLight.material.color.setHex(0xffe8bb);
    }
    if (!drift.visible) return;

    for (let i = 0; i < seeds.length; i++) {
      const seedRow = seeds[i];
      const x = seedRow[0],
        y = seedRow[1],
        z = seedRow[2],
        v = seedRow[3];
      dummy.position.set(
        x + Math.sin(t * v + y),
        8 - ((y + t * v * 0.49) % 8),
        z,
      );
      dummy.rotation.set(t * v, i, t * 0.7 + i);
      dummy.scale.setScalar(i % 3 ? 0.011 : 0.065);
      dummy.scale.y *= 0.3;
      dummy.updateMatrix();
      drift.setMatrixAt(i, dummy.matrix);
    }
    drift.instanceMatrix.needsUpdate = true;
  };
}
