// The setup page, GET /setup: a room is measured and laid out at the venue, not in a file
// beforehand. You type the room's width and depth, say which board sits in which corner, and the
// service uses it from the next second, saves it to rooms.json and republishes the plan for the
// dashboard. The live readings help tell the boards apart: stand next to one with a beacon and
// its bars climb. Plain HTML and a little script, served from memory; nothing to build.

export function setupPageHtml(): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Room setup</title>
<style>
  :root { color-scheme: light dark; font: 15px/1.45 system-ui, sans-serif; }
  body { margin: 0 auto; padding: 16px; max-width: 760px; }
  h1 { font-size: 1.4rem; margin: 0 0 4px; }
  h2 { font-size: 1.05rem; margin: 20px 0 8px; }
  .muted { opacity: .7; }
  .small { font-size: .9em; }
  fieldset { border: 1px solid #8884; border-radius: 8px; padding: 12px 14px; margin: 12px 0; }
  legend { padding: 0 6px; font-weight: 600; }
  label { display: block; margin: 8px 0 2px; }
  input, select { font: inherit; padding: 6px 8px; border-radius: 6px; border: 1px solid #8886; min-width: 9em; }
  input[type=number] { width: 7em; }
  .row { display: flex; gap: 14px; flex-wrap: wrap; align-items: end; }
  .corner { display: grid; grid-template-columns: 5em 1fr auto; gap: 10px; align-items: center; margin: 6px 0; }
  .bar { height: 10px; background: #8883; border-radius: 5px; overflow: hidden; }
  .bar > i { display: block; height: 100%; background: #3a7afe; width: 0; transition: width .3s; }
  .rssi { min-width: 7em; text-align: right; font-variant-numeric: tabular-nums; }
  button { font: inherit; padding: 8px 16px; border-radius: 6px; border: 1px solid #8886; cursor: pointer; }
  button.primary { background: #3a7afe; color: white; border-color: transparent; }
  .plan { width: 100%; max-width: 360px; aspect-ratio: 1; border: 1px solid #8886; border-radius: 6px; display: block; margin: 8px 0; }
  .msg { margin: 10px 0; min-height: 1.4em; }
  .ok { color: #2a8a3e; } .bad { color: #c0392b; }
  table { border-collapse: collapse; width: 100%; }
  td, th { text-align: left; padding: 4px 6px; border-bottom: 1px solid #8883; }
</style>
</head>
<body>
<h1>Room setup</h1>
<p class="muted">Measure the room, say which board is in which corner, and save. The service uses it straight away; the dashboard's plan follows within a few seconds.</p>
<div id="rooms"></div>

<h2>What the boards hear</h2>
<p class="muted small">Stand next to a board holding a beacon: its bar climbs. Signal is in dBm, closer to 0 is stronger.</p>
<div id="readings" class="muted">Waiting for the first report…</div>

<script>
const CORNERS = [
  { id: "front-left",  label: "Front left (origin)", x: 0, z: 0 },
  { id: "front-right", label: "Front right",         x: 1, z: 0 },
  { id: "back-right",  label: "Back right",          x: 1, z: 1 },
  { id: "back-left",   label: "Back left",           x: 0, z: 1 },
];
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

function cornerOf(r, bounds) {
  const w = bounds.maxX - bounds.minX, d = bounds.maxZ - bounds.minZ;
  const fx = (r.x - bounds.minX) / w, fz = (r.z - bounds.minZ) / d;
  let best = CORNERS[0], bestDist = Infinity;
  for (const c of CORNERS) { const dist = Math.hypot(fx - c.x, fz - c.z); if (dist < bestDist) { best = c; bestDist = dist; } }
  return best.id;
}

function roomForm(room) {
  const width = room.bounds.maxX - room.bounds.minX, depth = room.bounds.maxZ - room.bounds.minZ;
  const f = document.createElement("form");
  f.dataset.id = room.id;
  f.innerHTML = \`
    <fieldset>
      <legend>\${esc(room.name)} <span class="muted small">(\${esc(room.id)})</span></legend>
      <div class="row">
        <div><label>Room name</label><input name="name" value="\${esc(room.name)}" required></div>
        <div><label>Width, left to right (m)</label><input name="width" type="number" step="0.1" min="1" max="100" value="\${width}" required></div>
        <div><label>Depth, front to back (m)</label><input name="depth" type="number" step="0.1" min="1" max="100" value="\${depth}" required></div>
      </div>
      <p class="muted small">Stand in the doorway looking in: "front" is the wall you're standing at, "left" is on your left. The plan below is drawn as you'd see it from there.</p>
      <div class="corners">
        \${room.receivers.map((r) => \`
          <div class="corner" data-receiver="\${esc(r.id)}">
            <b>\${esc(r.id)}</b>
            <select name="corner-\${esc(r.id)}">
              \${CORNERS.map((c) => \`<option value="\${c.id}" \${cornerOf(r, room.bounds) === c.id ? "selected" : ""}>\${c.label}</option>\`).join("")}
            </select>
            <span class="rssi muted small" data-rssi="\${esc(r.id)}">—</span>
          </div>\`).join("")}
      </div>
      <svg class="plan" viewBox="0 0 100 100"></svg>
      <details>
        <summary>Signal model (only if positions are consistently off)</summary>
        <div class="row">
          <div><label>Reading 1 m from a beacon (dBm)</label><input name="powerAt1m" type="number" step="1" min="-100" max="-20" value="\${room.model.powerAt1m}" required></div>
          <div><label>Fade with distance (2 open air, 3 cluttered)</label><input name="exponent" type="number" step="0.1" min="1" max="6" value="\${room.model.exponent}" required></div>
        </div>
        <p class="muted small">If every tool shows too far from the boards, raise the 1 m reading a few dB (e.g. -64 to -60). If they bunch in the middle, lower the fade a little.</p>
      </details>
      <div class="row" style="margin-top:12px">
        <button type="submit" class="primary">Save and use this layout</button>
        <span class="msg" data-msg></span>
      </div>
    </fieldset>\`;

  const draw = () => {
    const width = Number(f.width.value) || 1, depth = Number(f.depth.value) || 1;
    const scale = 84 / Math.max(width, depth), w = width * scale, d = depth * scale, ox = (100 - w) / 2, oz = (100 - d) / 2;
    const used = new Map();
    let marks = "";
    for (const r of room.receivers) {
      const c = CORNERS.find((k) => k.id === f["corner-" + r.id].value);
      const clash = used.has(c.id); used.set(c.id, true);
      // Front is the bottom of the drawing, the way you see the room from the door.
      const px = ox + c.x * w, pz = oz + (1 - c.z) * d;
      marks += \`<circle cx="\${px}" cy="\${pz}" r="4" fill="\${clash ? "#c0392b" : "#3a7afe"}"/><text x="\${px + (c.x ? -6 : 6)}" y="\${pz + (c.z ? 9 : -5)}" font-size="6" text-anchor="\${c.x ? "end" : "start"}" fill="currentColor">\${esc(r.id)}</text>\`;
    }
    $(".plan", f).innerHTML = \`<rect x="\${ox}" y="\${oz}" width="\${w}" height="\${d}" fill="none" stroke="currentColor" stroke-width=".8"/>
      <text x="50" y="\${oz + d + 7}" font-size="5" text-anchor="middle" fill="currentColor" opacity=".7">front (door) · \${width} m</text>
      <text x="\${ox - 3}" y="50" font-size="5" text-anchor="middle" fill="currentColor" opacity=".7" transform="rotate(-90 \${ox - 3} 50)">\${depth} m</text>\${marks}\`;
  };
  f.addEventListener("input", draw);
  draw();

  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const msg = $("[data-msg]", f);
    const width = Number(f.width.value), depth = Number(f.depth.value);
    const chosen = new Set();
    const receivers = room.receivers.map((r) => {
      const c = CORNERS.find((k) => k.id === f["corner-" + r.id].value);
      chosen.add(c.id);
      return { id: r.id, x: c.x * width, z: c.z * depth };
    });
    if (chosen.size < receivers.length) { msg.className = "msg bad"; msg.textContent = "Two boards are in the same corner."; return; }
    const body = {
      name: f.name.value.trim(),
      bounds: { minX: 0, maxX: width, minZ: 0, maxZ: depth },
      receivers,
      model: { powerAt1m: Number(f.powerAt1m.value), exponent: Number(f.exponent.value) },
    };
    msg.className = "msg muted"; msg.textContent = "Saving…";
    const res = await fetch("/rooms/" + encodeURIComponent(room.id), { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const answer = await res.json().catch(() => ({}));
    if (res.ok) { msg.className = "msg ok"; msg.textContent = "Saved. Positions use this layout from now on."; Object.assign(room, answer); }
    else { msg.className = "msg bad"; msg.textContent = (answer.problems || [answer.error || "failed"]).join("; "); }
  });
  return f;
}

async function loadRooms() {
  const rooms = await (await fetch("/rooms")).json();
  const box = $("#rooms");
  box.replaceChildren(...rooms.map(roomForm));
  if (rooms.length === 0) box.innerHTML = '<p class="bad">No rooms in rooms.json.</p>';
}

async function refreshReadings() {
  try {
    const heard = await (await fetch("/readings")).json();
    const box = $("#readings");
    if (heard.length === 0) { box.textContent = "No beacon heard in the last few seconds."; return; }
    box.className = "";
    box.innerHTML = heard.map((h) => \`
      <table><caption class="muted small" style="text-align:left">Beacon \${esc(h.beacon.split(":").slice(1).join(":"))} in \${esc(h.room)}</caption>
      \${h.receivers.map((r) => \`<tr><th>\${esc(r.id)}</th><td style="width:50%"><div class="bar"><i style="width:\${Math.max(0, Math.min(100, (r.rssi + 100) * 1.6))}%"></i></div></td><td class="rssi">\${r.rssi} dBm</td><td class="muted small">\${(r.ageMs / 1000).toFixed(1)} s ago</td></tr>\`).join("")}
      </table>\`).join("");
    // The strongest beacon's reading next to each board's corner picker, so you can tell boards apart.
    const strongest = new Map();
    for (const h of heard) for (const r of h.receivers) if (!strongest.has(r.id) || strongest.get(r.id) < r.rssi) strongest.set(r.id, r.rssi);
    for (const el of document.querySelectorAll("[data-rssi]")) {
      const v = strongest.get(el.dataset.rssi);
      el.textContent = v === undefined ? "silent" : v + " dBm";
    }
  } catch { /* the service will be back */ }
}

loadRooms();
refreshReadings();
setInterval(refreshReadings, 1000);
</script>
</body>
</html>`;
}
