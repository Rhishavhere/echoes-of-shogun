import * as T from "three";

// One transparent decal over the paving keeps the tile seams visible through the inlay.
export function inlay(scene: T.Scene) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1536;
  const c = canvas.getContext("2d")!;
  c.translate(768, 768);
  c.strokeStyle = "#e8bf78";
  function ring(radius: number, w: number, x = 0, y = 0) {
    c.lineWidth = w;
    c.beginPath();
    c.arc(x, y, radius, 0, 2 * Math.PI);
    c.stroke();
  }
  ring(674, 2);
  ring(663, 6);
  ring(608, 3);
  ring(594, 2);
  for (let i = 0; i < 72; i++) {
    c.rotate(Math.PI / 36);
    c.save();
    c.translate(0, 635);
    if (i % 6 === 0) {
      c.rotate(Math.PI / 4);
      c.strokeRect(-13, -13, 26, 26);
      c.fillStyle = "#ffcd75";
      c.fillRect(-6, -6, 12, 12);
    } else {
      for (let j = 0; j < 3; j++) {
        c.beginPath();
        c.arc(0, 10, 12 + j * 7, Math.PI, 2 * Math.PI);
        c.stroke();
      }
    }
    c.restore();
  }
  ring(144, 4);
  ring(128, 2);
  for (let i = 0; i < 5; i++) {
    c.rotate((2 * Math.PI) / 5);
    c.beginPath();
    c.moveTo(0, -12);
    c.quadraticCurveTo(-68, -78, 0, -109);
    c.quadraticCurveTo(68, -78, 0, -12);
    c.moveTo(0, -38);
    c.lineTo(0, -81);
    c.stroke();
  }
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = 4;
  const m = new T.Mesh(
    new T.PlaneGeometry(5.65, 5.65),
    new T.MeshBasicMaterial({
      map: texture,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
    }),
  );
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.007;
  scene.add(m);
  for (const z of [21, 42]) {
    const seal = m.clone();
    seal.material = m.material.clone();
    seal.material.color.set(z === 21 ? 0xbaeaff : 0xffdb9d);
    seal.material.opacity = z === 21 ? 0.38 : 0.65;
    seal.position.z = z;
    scene.add(seal);
  }
}
