import { createServer } from "node:http";
import { networkInterfaces } from "node:os";
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import QRCode from "qrcode-terminal/vendor/QRCode/index.js";
import levels from "qrcode-terminal/vendor/QRCode/QRErrorCorrectLevel.js";

const addresses = Object.values(networkInterfaces())
  .flat()
  .filter(
    (n) =>
      n &&
      !n.internal &&
      n.family === "IPv4" &&
      /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(n.address),
  )
  .map((n) => n.address);
const host = process.argv[2] ?? addresses[0];
if (!addresses.includes(host) && host !== "127.0.0.1")
  throw Error(
    "Join a private Wi-Fi network and select its local IPv4 address.",
  );
function qr(url) {
  const code = new QRCode(-1, levels.M);
  code.addData(url);
  code.make();
  const size = code.modules.length + 8;
  let d = "";
  code.modules.forEach((row, y) =>
    row.forEach((black, x) => {
      if (black) d += "M" + (x + 4) + " " + (y + 4) + "h1v1h-1z";
    }),
  );
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' +
    size +
    " " +
    size +
    '" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="white"/><path d="' +
    d +
    '"/></svg>'
  );
}
import { createServer as secureServer } from "node:https";
import { WebSocketServer } from "ws";

const game = readFileSync("dist/Shrine-Duel.html", "utf8");
const mobile = readFileSync("controller.html", "utf8");
import { credentials } from "./tls.mjs";
import { validSample } from "./src/packet.mjs";
const origin = "https://" + host + ":4192";
const local = "http://127.0.0.1:4193";
const hub = new WebSocketServer({ noServer: true, maxPayload: 256 });
const roles = ["left", "right"];
let desktop;
const slots = [{}, {}];
function send(o) {
  if (desktop?.readyState === 1) desktop.send(JSON.stringify(o));
}
function invite(i) {
  const token = randomBytes(16).toString("hex");
  slots[i] = { token, expires: Date.now() + 120000 };
  const svg = qr(origin + "/" + roles[i] + "#" + token);
  send({
    i,
    code: "data:image/svg+xml;base64," + Buffer.from(svg).toString("base64"),
  });
}
function page(req, res, data) {
  if (req.method !== "GET" || !data) {
    res.writeHead(404);
    res.end();
    return;
  }
  res.writeHead(200, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
    "X-Frame-Options": "DENY",
  });
  res.end(data);
}
const serve = (req, res) =>
  page(
    req,
    res,
    req.headers.host === host + ":4192" &&
      roles.some((r) => req.url === "/" + r)
      ? mobile
      : null,
  );
const phone = secureServer(credentials(host), serve);
const pc = createServer((req, res) =>
  page(
    req,
    res,
    req.url === "/" && req.headers.host === "127.0.0.1:4193"
      ? game.replace(
          "<head>",
          '<head><meta name="hand-relay" content="enabled">',
        )
      : null,
  ),
);
pc.on("upgrade", (req, socket, head) => {
  if (
    req.headers.origin !== local ||
    req.url !== "/hands" ||
    req.headers.host !== "127.0.0.1:4193"
  )
    return socket.destroy();
  hub.handleUpgrade(req, socket, head, (ws) => {
    desktop?.terminate();
    desktop = ws;
    ws.on("error", () => ws.terminate());
    for (let i = 0; i < 2; i++) {
      slots[i].ws?.terminate();
      invite(i);
    }
    ws.on("close", () => {
      if (desktop !== ws) return;
      desktop = null;
      for (const s of slots) {
        s.ws?.terminate();
        s.token = null;
      }
    });
  });
});
phone.on("upgrade", (req, socket, head) => {
  const i = slots.findIndex(
    (s, n) => s.token && req.url === "/" + roles[n] + "/" + s.token,
  );
  if (
    !desktop ||
    i < 0 ||
    req.headers.origin !== origin ||
    req.headers.host !== host + ":4192" ||
    Date.now() > slots[i].expires
  )
    return socket.destroy();
  hub.handleUpgrade(req, socket, head, (ws) => {
    const slot = slots[i];
    slot.token = null;
    slot.ws = ws;
    slot.last = Date.now();
    send({ i, connected: true });
    ws.on("error", () => ws.terminate());
    ws.on("message", (data, binary) => {
      if (slot !== slots[i]) return;
      let values;
      try {
        values = JSON.parse(data.toString());
      } catch {
        ws.close(1008);
        return;
      }
      if (!binary && Array.isArray(values) && values.length === 0) {
        slot.last = Date.now();
        return;
      }
      if (binary || !validSample(values)) {
        ws.close(1008);
        return;
      }
      if (values[1] <= (slot.time ?? -1) || values[0] < (slot.epoch ?? 0))
        return;
      const now = Date.now();
      if (now - (slot.sent ?? 0) < 10) return;
      slot.last = slot.sent = now;
      slot.time = values[1];
      slot.epoch = values[0];
      send({ i, values });
    });
    ws.on("close", () => {
      if (desktop && slot === slots[i]) invite(i);
    });
  });
});
setInterval(() => {
  if (!desktop) return;
  slots.forEach((s, i) => {
    if (s.ws) {
      if (Date.now() - s.last > 3000) s.ws.terminate();
    } else if (Date.now() > s.expires) invite(i);
  });
}, 500);
for (const s of [pc, phone])
  s.on("error", (e) => {
    console.error(e.message);
    process.exit(1);
  });
phone.listen(4192, host, () =>
  console.log(
    "Phone controllers",
    origin,
    "Available interfaces",
    addresses.join(", "),
  ),
);
pc.listen(4193, "127.0.0.1", () =>
  console.log("Open", local, "and choose Character. Ctrl+C stops the relay."),
);
