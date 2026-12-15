import * as T from "three";
import { Reflector } from "three/addons/objects/Reflector.js";
import { inlay } from "./stone";
import { settings } from "../settings";

export function sanctuary(reflections: boolean) {
  const scene = new T.Scene();
  scene.background = new T.Color(0x151733);
  scene.fog = new T.FogExp2(0x433055, 0.042);
  const key = new T.DirectionalLight(0xffddbb, 2.25),
    rim = new T.DirectionalLight(0xff5351, 3.8);
  key.position.set(4, 7, 4);
  rim.position.set(-3, 4, -6);
  scene.add(key, rim, new T.HemisphereLight(0xc4dfff, 0x835688, 1.65));
  let seed = 318;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const dummy = new T.Object3D(),
    box = new T.BoxGeometry(),
    rock = new T.DodecahedronGeometry(1),
    orb = new T.OctahedronGeometry(),
    post = new T.CylinderGeometry(0.44, 0.54, 1, 10);
  const batches = new Map<
    T.BufferGeometry,
    { matrix: T.Matrix4; color: T.Color }[]
  >();
  function put(
    g: T.BufferGeometry,
    c: number,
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
    dummy.scale.set(w, h, d);
    dummy.rotation.set(rx, ry, rz);
    dummy.updateMatrix();
    if (!batches.has(g)) batches.set(g, []);
    batches
      .get(g)!
      .push({ matrix: dummy.matrix.clone(), color: new T.Color(c) });
  }
  const lamp = new T.CylinderGeometry(0.46, 0.46, 1, 10);
  const windowPane = new T.BoxGeometry();
  // Layered silhouettes, valley lights and a distant illuminated moon.
  const paint = document.createElement("canvas");
  paint.width = paint.height = 1024;
  const ctx = paint.getContext("2d")!;
  const glow = ctx.createRadialGradient(512, 512, 0, 512, 512, 512);
  for (const [n, c] of [
    [0, "#ffaf6c"],
    [0.22, "#ff6642"],
    [0.32, "#ff332e"],
    [0.324, "#ff4e38bb"],
    [0.45, "#c7243b77"],
    [1, "#91104000"],
  ] as const)
    glow.addColorStop(n, c);
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 1024, 1024);
  ctx.beginPath();
  ctx.arc(512, 512, 164, 0, Math.PI * 2);
  ctx.clip();
  for (let k = 0; k < 1300; k++) {
    ctx.fillStyle = rand() < 0.5 ? "#fffbd709" : "#8c082809";
    ctx.beginPath();
    ctx.ellipse(
      345 + rand() * 332,
      345 + rand() * 332,
      rand() * 33,
      rand() * 11,
      0,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }
  const moonMap = new T.CanvasTexture(paint);
  moonMap.colorSpace = T.SRGBColorSpace;
  const moon = new T.Sprite(
    new T.SpriteMaterial({
      map: moonMap,
      transparent: true,
      fog: false,
      depthWrite: false,
    }),
  );
  moon.scale.setScalar(34);
  scene.add(moon);
  const sky = new T.Mesh(
    new T.SphereGeometry(61, 48, 32),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      vertexShader:
        "varying float h;void main(){h=position.y/61.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
      fragmentShader: `varying float h; void main(){gl_FragColor=vec4(mix(vec3(.48,.097,.145),vec3(.004,.009,.049),smoothstep(-.12,.30,h)),1.);
 #include <colorspace_fragment>
 }`,
    }),
  );
  sky.renderOrder = -2;
  scene.add(sky);
  for (let i = 0; i < 66; i++) {
    const a = i * 2.4,
      r = 19 + rand() * 16,
      h = 3 + rand() * 8;
    put(
      rock,
      0x151227,
      r * Math.sin(a),
      -h * 0.65,
      r * Math.cos(a),
      3 + rand() * 4,
      h,
      4,
      rand() * 0.38,
      a,
    );
  }
  function tower(x: number, z: number, floors: number, s: number) {
    for (let i = 0; i < floors; i++) {
      const w = s * (3.4 - i * 0.31),
        y = i * 1.52 * s;
      put(box, 0x491d30, x, y + 0.65 * s, z, w * 0.74, 1.35 * s, w * 0.74);
      for (let j = -2; j <= 2; j++)
        put(
          windowPane,
          0xff9550,
          x + j * w * 0.126,
          y + 0.78 * s,
          z + w * 0.375,
          0.082 * w,
          0.56 * s,
          0.05,
        );
      put(box, 0x9d3930, x, y + 1.17 * s, z, w * 1.15, 0.12 * s, w * 1.15);
      for (let k = 0; k < 5; k++)
        put(
          box,
          0x171a31,
          x,
          y + (1.25 + k * 0.12) * s,
          z,
          w * (1.25 - k * 0.17),
          0.14 * s,
          w * (1.25 - k * 0.17),
        );
      for (const side of [-1, 1])
        put(
          box,
          0x202039,
          x + side * w * 0.595,
          y + 1.43 * s,
          z,
          w * 0.19,
          0.11 * s,
          w * 1.25,
          side * 0.45,
        );
    }
    put(post, 0xdea45b, x, s * (floors * 1.52 + 0.68), z, 0.1, 1.65 * s, 0.1);
  }
  tower(-12, -8, 5, 1.07);
  tower(6, -12, 4, 1.08);
  tower(10, 6, 4, 1);
  tower(-8, 8, 3, 1);
  // A stone terrace with lacquered rails, gilded posts and small votive lamps.
  const floor = new T.Mesh(
    new T.PlaneGeometry(12, 12),
    new T.MeshStandardMaterial({ color: 0x202139, roughness: 0.48 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.035;
  scene.add(floor);
  const mirror = new Reflector(new T.PlaneGeometry(11.99, 11.99), {
    textureWidth: 512,
    textureHeight: 288,
    multisample: 0,
    color: 0x777796,
    clipBias: 0.004,
  });
  mirror.rotation.x = -Math.PI / 2;
  mirror.position.y = -0.023;
  mirror.camera.layers.enable(1);
  scene.add(mirror);
  const stone = new T.InstancedMesh(
    box,
    new T.MeshStandardMaterial({
      transparent: true,
      opacity: 0.77,
      roughness: 0.51,
      metalness: 0.27,
    }),
    144,
  );
  for (let i = 0; i < 144; i++) {
    dummy.position.set((i % 12) - 5.5, -0.01, Math.floor(i / 12) - 5.5);
    dummy.scale.set(0.993, 0.02, 0.993);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    stone.setMatrixAt(i, dummy.matrix);
    stone.setColorAt(
      i,
      new T.Color(0x383651).multiplyScalar(0.73 + rand() * 0.4),
    );
  }
  scene.add(stone);
  inlay(scene);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2,
      cs = Math.cos(a),
      sn = Math.sin(a);
    for (let k = -6; k <= 6; k++) {
      const x = cs * k - sn * 5.85,
        z = sn * k + cs * 5.85;
      put(post, 0x902334, x, 0.42, z, 0.13, 0.87, 0.13);
      put(post, 0xe0a457, x, 0.86, z, 0.15, 0.09, 0.15);
      if (k % 2 === 0) {
        put(lamp, 0xffad55, x, 1.12, z, 0.29, 0.45, 0.29);
        put(box, 0x321429, x, 0.914, z, 0.34, 0.06, 0.34);
        for (const side of [-1, 1])
          put(post, 0x66262a, x + 0.13 * side, 1.12, z, 0.024, 0.42, 0.024);
        put(box, 0x27182c, x, 1.37, z, 0.4, 0.065, 0.4);
      }
    }
    for (const h of [0.27, 0.72])
      put(box, 0xa22833, -sn * 5.85, h, cs * 5.85, 12, 0.07, 0.075, 0, -a);
  }
  // Torii gate with upward sweeping eaves.
  for (const s of [-1, 1]) {
    put(post, 0xb82825, s * 2.23, 2.5, -8, 0.48, 5, 0.48, s * 0.042);
    put(post, 0x251b29, s * 2.32, 0.46, -8, 0.55, 1, 0.55);
    for (const y of [1.02, 3.86, 4.55])
      put(post, 0xf3a752, s * 2.2, y, -8, 0.54, 0.065, 0.54);
    for (let j = 0; j < 4; j++)
      put(
        box,
        0x241727,
        s * (2.9 + j * 0.34),
        5.04 + j * j * 0.04,
        -8,
        0.4,
        0.31,
        0.55,
        s * j * 0.19,
      );
  }
  put(box, 0xb32929, 0, 4, -8, 6.1, 0.19, 0.24);
  put(box, 0xc62f24, 0, 4.78, -8, 7.4, 0.36, 0.44);
  put(box, 0x1d1926, 0, 5.06, -8, 6, 0.32, 0.56);
  put(box, 0xd99338, 0, 4.35, -7.89, 0.62, 0.9, 0.15);
  put(box, 0x241729, 0, 4.35, -7.79, 0.51, 0.79, 0.1);
  function cherry(x: number, z: number, s: number) {
    const sign = x < 0 ? 1 : -1;
    put(
      post,
      0x24142b,
      x,
      1.45 * s,
      z,
      0.48 * s,
      3.5 * s,
      0.46 * s,
      sign * 0.16,
    );
    for (let j = 0; j < 10; j++) {
      const a = j * 2.4,
        span = (0.8 + rand() * 1.95) * s;
      const dx = Math.cos(a) * span,
        dz = Math.sin(a) * span,
        y = (2.85 + rand() * 1.45) * s;
      const from = new T.Vector3(x, 1.7 * s, z),
        to = new T.Vector3(x + dx, y, z + dz),
        mid = from.clone().lerp(to, 0.5);
      const rot = new T.Euler().setFromQuaternion(
        new T.Quaternion().setFromUnitVectors(
          new T.Vector3(0, 1, 0),
          to.clone().sub(from).normalize(),
        ),
      );
      put(
        post,
        0x26172a,
        mid.x,
        mid.y,
        mid.z,
        0.16 * s,
        from.distanceTo(to),
        0.16 * s,
        rot.z,
        rot.y,
        rot.x,
      );
      for (let k = 0; k < 23; k++) {
        const u = (rand() - 0.5) * s,
          v = (rand() - 0.5) * s;
        put(
          rock,
          [0xa62a57, 0xe14d74, 0xfa8791, 0xffb2b5][k % 4],
          to.x + u * 1.8,
          y + rand() * 0.55 * s,
          to.z + v * 1.8,
          0.22 * s + rand() * 0.33,
          0.22 * s,
          0.36 * s,
          u,
          a,
        );
      }
    }
  }
  cherry(-5.9, -2.45, 1.12);
  cherry(5, -4, 1.03);
  cherry(-7, 3, 1.2);
  cherry(6, 5, 1.16);
  for (let i = 0; i < 430; i++) {
    const a = rand() * 6.28,
      r = 2 + rand() * 4;
    put(
      orb,
      0xfa8285,
      r * Math.sin(a),
      0.018,
      r * Math.cos(a),
      0.041,
      0.008,
      0.023,
      0,
      a,
    );
  }
  for (const [g, b] of batches) {
    const mat =
      g === lamp || g === windowPane
        ? new T.MeshBasicMaterial()
        : new T.MeshStandardMaterial({ flatShading: true });
    const mesh = new T.InstancedMesh(g, mat, b.length);
    b.forEach((v, i) => {
      mesh.setMatrixAt(i, v.matrix);
      mesh.setColorAt(i, v.color);
    });
    scene.add(mesh);
  }
  const lights = new T.InstancedMesh(
    lamp,
    new T.MeshBasicMaterial({ color: 0xffb259 }),
    52,
  );
  const rims = new T.InstancedMesh(
    box,
    new T.MeshBasicMaterial({ color: 0x8d2a25 }),
    104,
  );
  const petals = new T.InstancedMesh(
    orb,
    new T.MeshBasicMaterial({ color: 0xff99ac, side: T.DoubleSide }),
    185,
  );
  const sparks = new T.InstancedMesh(
    orb,
    new T.MeshBasicMaterial({ color: 0xffdf75 }),
    93,
  );
  const falls = new T.InstancedMesh(
    box,
    new T.MeshBasicMaterial({
      color: 0x86d7ff,
      transparent: true,
      opacity: 0.33,
      depthWrite: false,
    }),
    96,
  );
  const grass = new T.InstancedMesh(
    orb,
    new T.MeshStandardMaterial({ color: 0x44908c }),
    460,
  );
  const haze = document.createElement("canvas");
  haze.width = haze.height = 128;
  const brush = haze.getContext("2d")!,
    radial = brush.createRadialGradient(64, 64, 0, 64, 64, 64);
  radial.addColorStop(0, "#fff");
  radial.addColorStop(1, "#ffffff00");
  brush.fillStyle = radial;
  brush.fillRect(0, 0, 128, 128);
  const soft = new T.CanvasTexture(haze);
  function sprite(color: number, opacity: number) {
    const o = new T.Sprite(
      new T.SpriteMaterial({
        map: soft,
        color,
        opacity,
        depthWrite: false,
        blending: T.AdditiveBlending,
      }),
    );
    scene.add(o);
    return o;
  }
  const mist = Array.from({ length: 12 }, () => sprite(0xa291d8, 0.21));
  const halos = Array.from({ length: 32 }, () => sprite(0xff651f, 0.54));
  for (const obj of [lights, rims, petals, sparks, falls, grass]) {
    obj.frustumCulled = false;
    scene.add(obj);
  }
  function set(
    mesh: T.InstancedMesh,
    i: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    rz = 0,
    ry = 0,
  ) {
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, ry, rz);
    dummy.scale.set(w, h, d);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
  return {
    scene,
    mirror,
    animate(t: number) {
      const low = !reflections || settings.quality === "Performance";
      mirror.visible = !low;
      stone.material.opacity = low ? 1 : 0.76;
      moon.position.set(-18, 3.3, -28);
      for (let i = 0; i < lights.count; i++) {
        const a = i * 2.4,
          r = 6.5 + (i % 7) * 0.88,
          x = r * Math.sin(a) + Math.sin(t * 0.4 + i) * 0.28,
          z = r * Math.cos(a);
        const y = 1.2 + ((i * 2.471 + t * 0.23) % 9),
          s = 0.23 + (i % 5) * 0.031;
        set(lights, i, x, y, z, s, s * 1.36, s);
        for (let j = 0; j < 2; j++)
          set(rims, i * 2 + j, x, y + (j - 0.5) * s * 1.36, z, s, 0.048, s);
        if (i < halos.length) {
          halos[i].position.set(x, y, z);
          halos[i].scale.setScalar(s * 5.3);
        }
      }
      for (let i = 0; i < petals.count; i++) {
        const y = 6 - ((i * 0.349 + t * 0.68) % 6);
        set(
          petals,
          i,
          Math.sin(i * 6.134) * 5 + 0.52 * Math.sin(t + i),
          y,
          Math.cos(i * 1.54) * 5,
          0.039,
          0.01,
          0.023,
          t + i,
          i + t * 0.8,
        );
      }
      for (let i = 0; i < sparks.count; i++)
        set(
          sparks,
          i,
          Math.sin(i * 3.25) * 5 + 0.35 * Math.sin(t + i),
          1.25 + Math.sin(i + t * 0.43),
          Math.cos(i * 2.23) * 5,
          0.012,
          0.014,
          0.013,
        );
      for (let i = 0; i < falls.count; i++) {
        const x = -14 + (i % 4) * 3.3 + 0.72 * Math.sin(i * 3.678);
        set(
          falls,
          i,
          x,
          2.5 - ((i * 0.47 + t * 4) % 6),
          -13 + Math.cos(i) * 0.2,
          0.12,
          1.2 + (i % 4),
          0.06,
        );
      }
      for (let i = 0; i < grass.count; i++) {
        const a = i * 2.4,
          r = 5.32 + 0.29 * Math.cos(i * 0.8);
        set(
          grass,
          i,
          r * Math.sin(a),
          0.18,
          r * Math.cos(a),
          0.036,
          0.18 + 0.13 * Math.sin(i),
          0.023,
          0.52 * Math.sin(t * 2 + i * 0.43),
        );
      }
      for (const m of [lights, rims, petals, sparks, falls, grass])
        m.instanceMatrix.needsUpdate = true;
      mist.forEach((o, i) => {
        o.position.set(
          ((i % 6) - 3) * 4 + 2 * Math.sin(t * 0.34 + i),
          0.43 + 0.4 * Math.cos(t * 0.37 + i),
          i < 6 ? -6 : -11,
        );
        o.scale.set(12, 2.6, 1);
      });
    },
  };
}
