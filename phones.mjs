import { createServer } from "node:http";
import { networkInterfaces } from "node:os";
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { performance } from "node:perf_hooks";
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
const bundled = process.env.SHOGUN_DESKTOP === "1";
const host = bundled
  ? (addresses[0] ?? "127.0.0.1")
  : (process.argv[2] ?? addresses[0]);
const pcPort = bundled ? Number(process.env.SHOGUN_PC_PORT) || 4283 : 4193,
  phonePort = bundled ? Number(process.env.SHOGUN_PHONE_PORT) || 4282 : 4192,
  posePort = Number(process.env.SHOGUN_POSE_PORT) || 4284;
const diagnostics = process.env.MOTION_DEBUG === "1";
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

const game = readFileSync(
  new URL("./dist/Shrine-Duel.html", import.meta.url),
  "utf8",
);
const mobile = readFileSync(
  new URL("./controller.html", import.meta.url),
  "utf8",
);
import { credentials } from "./tls.mjs";
import { validSample } from "./src/motion/packet.mjs";
import { createRelayCoalescer } from "./src/motion/relay-coalescer.mjs";
const origin = "https://" + host + ":" + phonePort;
export const local = "http://127.0.0.1:" + pcPort;
const hub = new WebSocketServer({ noServer: true, maxPayload: 256 });
const roles = ["left", "right"];
let desktop;
const slots = [{}, {}];
const relayStats = diagnostics
  ? roles.map(() => ({
      forwarded: 0,
      heartbeats: 0,
      malformed: 0,
      invalid: 0,
      stale: 0,
      rateCapped: 0,
      lastReceiveAt: 0,
      maxReceiveIntervalMs: 0,
      lastPhoneIntervalMs: 0,
      totalRelayMs: 0,
      maxRelayMs: 0,
    }))
  : null;
function send(o) {
  if (desktop?.readyState === 1) desktop.send(JSON.stringify(o));
}
function invite(i) {
  const token = randomBytes(16).toString("hex");
  slots[i] = { token, expires: Date.now() + 120000 };
  const debugQuery = diagnostics ? "?motionDebug=1" : "";
  const svg = qr(origin + "/" + roles[i] + debugQuery + "#" + token);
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
    req.headers.host === host + ":" + phonePort &&
      roles.some((r) => req.url.split("?")[0] === "/" + r)
      ? mobile
      : null,
  );
const phone = secureServer(credentials(host), serve);
const pc = createServer((req, res) =>
  page(
    req,
    res,
    req.url === "/" && req.headers.host === "127.0.0.1:" + pcPort
      ? game.replace(
          "<head>",
          '<head><meta name="hand-relay" content="enabled">' +
            (bundled
              ? '<meta name="pose-worker" content="' + posePort + '">'
              : "") +
            (diagnostics ? '<meta name="motion-debug" content="enabled">' : ""),
        )
      : null,
  ),
);
pc.on("upgrade", (req, socket, head) => {
  if (
    req.headers.origin !== local ||
    req.url !== "/hands" ||
    req.headers.host !== "127.0.0.1:" + pcPort
  )
    return socket.destroy();
  hub.handleUpgrade(req, socket, head, (ws) => {
    desktop?.terminate();
    desktop = ws;
    ws.on("message", (data, binary) => {
      if (binary || desktop !== ws) return;
      const command = data.toString();
      if (command.startsWith("menu:") || command.startsWith("hud:")) {
        for (const { ws: phone } of slots)
          if (phone?.readyState === 1) phone.send(command);
        return;
      }
      if (command === "center") {
        for (const { ws: phone } of slots)
          if (phone?.readyState === 1) phone.send("center");
        return;
      }
      const feedback =
        /^(Swing|Strike|Counter|Deflected|Raise|Guarded|Perfect guard|Evaded|Dodge|Clipped|Hit)([01])$/.exec(
          command,
        );
      if (!feedback) return;
      const phone = slots[Number(feedback[2])].ws;
      if (phone?.readyState === 1) phone.send(feedback[1]);
    });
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
    req.headers.host !== host + ":" + phonePort ||
    Date.now() > slots[i].expires
  )
    return socket.destroy();
  hub.handleUpgrade(req, socket, head, (ws) => {
    const slot = slots[i];
    slot.token = null;
    slot.ws = ws;
    slot.last = Date.now();
    slot.coalescer?.clear();
    let prevSampleTime;
    const coalescer = createRelayCoalescer({
      minIntervalMs: 10,
      onCoalesce: () => {
        if (diagnostics) relayStats[i].rateCapped++;
      },
      onForward: (values, receivedAt) => {
        if (slot !== slots[i] || ws.readyState !== 1) return;
        const stats = diagnostics ? relayStats[i] : null;
        if (diagnostics) {
          const receiveInterval = stats.lastReceiveAt
            ? receivedAt - stats.lastReceiveAt
            : 0;
          stats.lastPhoneIntervalMs =
            prevSampleTime === undefined ? 0 : values[1] - prevSampleTime;
          stats.maxReceiveIntervalMs = Math.max(
            stats.maxReceiveIntervalMs,
            receiveInterval,
          );
          stats.lastReceiveAt = receivedAt;
        }
        prevSampleTime = values[1];
        slot.last = Date.now();
        if (diagnostics) {
          const forwardedAt = performance.now();
          const relayMs = forwardedAt - receivedAt;
          stats.forwarded++;
          stats.totalRelayMs += relayMs;
          stats.maxRelayMs = Math.max(stats.maxRelayMs, relayMs);
          send({ i, values, relayDiag: { receivedAt, forwardedAt } });
        } else send({ i, values });
      },
    });
    slot.coalescer = coalescer;
    if (diagnostics) {
      relayStats[i].lastReceiveAt = 0;
      relayStats[i].maxReceiveIntervalMs = 0;
      relayStats[i].lastPhoneIntervalMs = 0;
    }
    send({ i, connected: true });
    ws.on("error", () => {
      coalescer.clear();
      ws.terminate();
    });
    ws.on("message", (data, binary) => {
      const receivedAt = diagnostics ? performance.now() : 0;
      const stats = diagnostics ? relayStats[i] : null;
      if (slot !== slots[i]) return;
      let values;
      try {
        values = JSON.parse(data.toString());
      } catch {
        if (diagnostics) stats.malformed++;
        ws.close(1008);
        return;
      }
      if (!binary && Array.isArray(values) && values.length === 0) {
        slot.last = Date.now();
        if (diagnostics) stats.heartbeats++;
        return;
      }
      if (
        !binary &&
        Array.isArray(values?.walk) &&
        values.walk.length === 2 &&
        values.walk.every((n) => Number.isFinite(n) && Math.abs(n) <= 1)
      ) {
        slot.last = Date.now();
        if (
          !slot.padTime ||
          slot.last - slot.padTime >= 30 ||
          values.walk.every((n) => n === 0)
        ) {
          send({ i, walk: values.walk });
          slot.padTime = slot.last;
        }
        return;
      }
      if (
        !binary &&
        typeof values?.tap === "string" &&
        /^\d{1,9}:\d$/.test(values.tap)
      ) {
        const now = Date.now();
        if (!slot.lastTap || now - slot.lastTap > 150) {
          slot.lastTap = slot.last = now;
          send({ i, tap: values.tap });
        }
        return;
      }
      if (binary || !validSample(values)) {
        if (diagnostics) stats.invalid++;
        ws.close(1008);
        return;
      }
      const status = coalescer.push(values, receivedAt);
      if (status === "stale") {
        if (diagnostics) stats.stale++;
      }
    });
    ws.on("close", () => {
      coalescer.clear();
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

if (diagnostics)
  setInterval(() => {
    relayStats.forEach((stats, i) => {
      console.info("[motion:relay]", {
        hand: roles[i],
        forwarded: stats.forwarded,
        phoneSampleIntervalMs: Number(stats.lastPhoneIntervalMs.toFixed(1)),
        maxPcReceiveIntervalMs: Number(stats.maxReceiveIntervalMs.toFixed(1)),
        meanRelayHandlingMs: stats.forwarded
          ? Number((stats.totalRelayMs / stats.forwarded).toFixed(3))
          : 0,
        maxRelayHandlingMs: Number(stats.maxRelayMs.toFixed(3)),
        heartbeats: stats.heartbeats,
        malformed: stats.malformed,
        invalid: stats.invalid,
        outOfOrder: stats.stale,
        rateCapped: stats.rateCapped,
      });
      Object.assign(stats, {
        forwarded: 0,
        heartbeats: 0,
        malformed: 0,
        invalid: 0,
        stale: 0,
        rateCapped: 0,
        maxReceiveIntervalMs: 0,
        totalRelayMs: 0,
        maxRelayMs: 0,
        lastPhoneIntervalMs: 0,
      });
    });
  }, 5000);
function listen(server, port, ip) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, ip, resolve);
  });
}
await listen(pc, pcPort, "127.0.0.1");
try {
  await listen(phone, phonePort, host);
} catch (e) {
  console.error(e.message);
  if (!bundled || process.env.SHOGUN_LAUNCH) process.exit(1);
}
console.log("Open", local, "and choose Character. Phone controllers", origin);
