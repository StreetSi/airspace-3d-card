import { fleet, classify } from './models.js';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';

const FT = 0.3048, KT = 0.514444, M_LAT = 111320;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let NUM_LOC, NUM_GROUP = true;
/* Number format from the user's Home Assistant profile (language, system, 1,234.5 / 1.234,5 / 1 234,5 / none). */
export function setNumberFormat(loc) {
  const f = loc?.number_format, lang = loc?.language;
  NUM_GROUP = f !== 'none';
  NUM_LOC = f === 'comma_decimal' ? 'en-US' : f === 'decimal_comma' ? 'de' : f === 'space_comma' ? 'fr' : f === 'system' ? undefined : lang || undefined;
}
const fmt = (n, d = 0) => { try { return Number(n).toLocaleString(NUM_LOC, { maximumFractionDigits: d, minimumFractionDigits: d, useGrouping: NUM_GROUP }); } catch { return Number(n).toFixed(d); } };
const UNIT = { mi: 1609.344, km: 1000, nm: 1852 };

/* Drawn placeholder pictures for demo traffic. Real traffic uses the photo URL supplied by the data source. */
const DEMO_ART = {
  jet: '<path d="M70 158C74 140 96 132 130 130L470 130C505 130 532 140 548 156C534 170 506 178 470 178L130 178C100 178 78 172 70 158Z"/><path d="M440 130L498 52L528 52L506 130"/><path d="M452 152L540 140L548 150L470 164"/><path d="M236 172L330 236L372 236L318 172"/><path d="M262 206C262 196 300 196 300 206C300 216 262 216 262 206Z" fill="#0a1a1d"/><path d="M84 150L108 142L118 150"/><path d="M142 148.500H432" stroke-dasharray="6 7" stroke-width="5"/>',
  prop: '<path d="M112 160C114 140 150 128 200 126L300 126C380 128 470 146 520 152L520 160C460 168 380 182 300 184L200 184C150 184 116 178 112 160Z"/><path d="M104 104L104 216"/><path d="M196 110L324 110L324 122L196 122Z"/><path d="M252 122L232 182"/><path d="M214 134L290 134L298 154L208 154Z"/><path d="M470 148L512 84L534 84L522 152"/><path d="M486 150L548 146L548 154L492 158"/><path d="M232 184L224 212M152 182L148 210"/><circle cx="224" cy="222" r="10"/><circle cx="148" cy="219" r="9"/>',
  heli: '<path d="M150 152C150 120 190 106 240 106L300 106C330 106 350 122 356 142L520 152L520 162L350 170C340 192 310 202 270 202L200 202C170 202 150 182 150 152Z"/><path d="M168 152C170 128 196 116 232 116L232 152Z"/><path d="M262 106L262 84M92 84L436 84"/><path d="M506 152L526 110L540 110L528 158"/><circle cx="532" cy="130" r="22"/><path d="M186 202L178 228M300 202L308 228M150 230L342 230"/>'
};
const DEMO_KIND = { C172: 'prop', PC12: 'prop', SR22: 'prop', EC35: 'heli' };
const demoPhoto = code => 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 300"><rect width="600" height="300" fill="#0a1a1d"/><path d="M46 0V300M92 0V300M138 0V300M184 0V300M230 0V300M276 0V300M322 0V300M368 0V300M414 0V300M460 0V300M506 0V300M552 0V300M0 46H600M0 92H600M0 138H600M0 184H600M0 230H600M0 276H600" stroke="#12343a"/><g fill="none" stroke="#5fe3cf" stroke-width="3" stroke-linejoin="round" stroke-linecap="round">' + DEMO_ART[DEMO_KIND[code] || 'jet'] + '</g><text x="20" y="282" fill="#6fa59d" font-family="monospace" font-size="15" letter-spacing="2">DEMO AIRCRAFT · PLACEHOLDER PICTURE</text></svg>');

export const HTML = `
<canvas class="scope"></canvas>
<canvas class="atc" hidden></canvas>
<div class="labels"></div>
<div class="hud tl"><h1></h1><div class="sub"></div><div class="status" data-state="wait"><span class="dot"></span><span class="status-text">Starting</span></div></div>
<aside class="card" hidden aria-live="polite"></aside>
<div class="pop" hidden role="dialog" aria-label="Traffic: tags, filter and watched flights">
  <div class="prow"><span class="cap">Tags</span><button data-b="tg-on" aria-pressed="true">On</button><button data-b="tg-off" aria-pressed="false">Off</button><span class="sp"></span><button data-b="pop-close">Close</button></div>
  <div class="prow"><span class="cap">Show</span><button data-b="fc-all" aria-pressed="true">All</button><button data-b="fc-hl" aria-pressed="false">Watched</button></div>
  <div class="cap wcap">Watched flights</div>
  <form class="add"><input type="text" maxlength="24" placeholder="Flight no, callsign or tail no" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="Flight to watch"><button type="submit">Add</button></form>
  <div class="note" aria-live="polite"></div>
  <div class="wl"></div>
</div>
<div class="help" hidden role="dialog" aria-label="Help"><div class="marks"></div><div class="key"></div></div>
<div class="bot"><div class="ticker" aria-label="Nearest aircraft"></div>
<nav class="bar" aria-label="View controls">
  <div class="grp" role="group" aria-label="View"><button data-b="v-orbit" aria-pressed="true">Orbit</button><button data-b="v-house" aria-pressed="false">From home</button><button data-b="v-top" aria-pressed="false">Top</button><button data-b="v-atc" aria-pressed="false" hidden title="Radar-style plan view">ATC</button></div>
  <div class="grp" role="group" aria-label="Vertical scale"><button data-b="x1" title="True scale">×1</button><button data-b="xa" title="Vertical scale set from the land in view">Auto</button><button data-b="x2a" title="Twice the auto scale">Auto ×2</button></div>
  <div class="grp" role="group" aria-label="Terrain style"><button data-b="s-contour">Contour</button><button data-b="s-grid">Grid</button></div>
  <div class="grp area" role="group" aria-label="Terrain area" hidden><button data-b="a-small" aria-pressed="false"></button><button data-b="a-wide" aria-pressed="false"></button></div>
  <div class="grp" role="group" aria-label="Traffic"><button data-b="t-labels" aria-pressed="false" aria-haspopup="dialog" aria-expanded="false">Traffic</button><button data-b="help" class="qm" aria-pressed="false" aria-haspopup="dialog" aria-expanded="false" aria-label="Help: what the controls do" title="Help">?</button></div>
  <a class="credit" href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank" rel="noopener">Terrain: Mapzen Terrain Tiles</a>
  <a class="credit ap" hidden href="https://ourairports.com/data/" target="_blank" rel="noopener">Airports: OurAirports · not for navigation</a>
</nav></div>`;

export const CSS = `
:host{display:block}
:host([grid]){height:100%}
.wrap{display:block;position:relative;overflow:hidden;border:0;box-sizing:border-box;height:var(--a3d-height,70vh);min-height:320px;background:var(--a3d-bg);color:var(--a3d-text);font-family:var(--a3d-font-ui);border-radius:var(--ha-card-border-radius,12px);
--a3d-bg:#071012;--a3d-grid:#5fe3cf;--a3d-grid-dim:#2a6f68;--a3d-amber:#ffb547;--a3d-white:#eafff9;--a3d-text:#bfeee6;--a3d-muted:#6fa59d;--a3d-panel:rgba(7,16,18,.86);--a3d-line:rgba(95,227,207,.28);--a3d-warn:#ff7a59;
--a3d-font-ui:"B612",var(--ha-font-family-body,system-ui),sans-serif;--a3d-font-data:"B612 Mono",ui-monospace,Consolas,monospace}
.wrap.panel{border-radius:0}
.scope{position:absolute;inset:0;display:block;width:100%;height:100%;touch-action:none;cursor:crosshair}
.labels{position:absolute;inset:0;pointer-events:none;overflow:hidden}
.atc{position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none}
.atc[hidden]{display:none}
.wrap.atcon .scope{opacity:0}
.lbl .rt{color:var(--a3d-muted)}
.card .hb{display:flex;gap:6px;flex:none}
.card button.wb{background:none;border:1px solid var(--a3d-hl);color:var(--a3d-hl);font:inherit;font-size:11px;padding:2px 8px;cursor:pointer}
.card button.wb:disabled{opacity:.6;cursor:default}
.lbl{position:absolute;left:0;top:0;font-family:var(--a3d-font-data);font-size:11px;line-height:1.15;white-space:nowrap;color:var(--a3d-amber);text-shadow:0 0 4px rgba(0,0,0,.9);pointer-events:auto;cursor:pointer;padding:2px 4px}
.lbl .alt{color:var(--a3d-text)}
.lbl.sel{color:var(--a3d-white);outline:1px solid var(--a3d-white);background:rgba(7,16,18,.6)}
.lbl.hl{color:var(--a3d-hl);font-weight:700}
.lbl.hl.sel{color:var(--a3d-white);outline-color:var(--a3d-hl)}
.lbl.masked{opacity:.38}.lbl.stale{opacity:.45}
.place{position:absolute;left:0;top:0;font-size:10px;letter-spacing:.12em;text-transform:uppercase;color:var(--a3d-muted);white-space:nowrap;text-shadow:0 0 3px #000}
.place.home{color:var(--a3d-white);font-weight:700}
.place.ring{color:var(--a3d-grid-dim);letter-spacing:.06em}
.hud{position:absolute;font-size:11px;letter-spacing:.08em;text-transform:uppercase}
.tl{top:12px;left:16px;display:grid;gap:4px;max-width:calc(100% - 32px)}
.tl h1{margin:0;font-size:15px;font-weight:700;letter-spacing:.22em;color:var(--a3d-white)}
.tl .sub{color:var(--a3d-muted);font-family:var(--a3d-font-data);letter-spacing:.04em;font-variant-numeric:tabular-nums}
.status{display:flex;align-items:baseline;gap:8px;font-family:var(--a3d-font-data);letter-spacing:.04em;flex-wrap:wrap}
.status .dot{width:7px;height:7px;border-radius:50%;background:var(--a3d-muted);flex:none;align-self:center}
.status[data-state=live] .dot{background:var(--a3d-grid);box-shadow:0 0 8px var(--a3d-grid)}
.status[data-state=demo] .dot{background:var(--a3d-amber)}
.status[data-state=stale] .dot,.status[data-state=error] .dot{background:var(--a3d-warn)}
.bot{position:absolute;left:16px;right:16px;bottom:12px;display:grid;gap:8px;pointer-events:none;font-size:11px;letter-spacing:.08em;text-transform:uppercase;min-width:0}
.ticker{display:flex;gap:6px;overflow-x:auto;scrollbar-width:none;min-width:0}
.ticker::-webkit-scrollbar{display:none}
.ticker:empty{display:none}
.ticker button{flex:none;pointer-events:auto;font-family:var(--a3d-font-data);font-size:11px;letter-spacing:.03em;color:var(--a3d-text);background:rgba(7,16,18,.78);border:1px solid var(--a3d-line);border-left:3px solid var(--a3d-amber);padding:4px 9px;cursor:pointer;white-space:nowrap;text-align:left;font-variant-numeric:tabular-nums}
.ticker button.hl{border-left-color:var(--a3d-hl)}
.ticker button.hl .cs{color:var(--a3d-hl)}
.ticker button.sel{border-color:var(--a3d-white);color:var(--a3d-white)}
.ticker .cs{color:var(--a3d-amber);font-weight:700}
.ticker button.sel .cs{color:var(--a3d-white)}
.ticker .k{color:var(--a3d-muted)}
.pop{position:absolute;left:16px;width:320px;max-width:calc(100% - 32px);max-height:60%;overflow:auto;box-sizing:border-box;background:var(--a3d-panel);border:1px solid var(--a3d-line);padding:10px 12px;font-size:11px;letter-spacing:.06em;z-index:3;display:grid;gap:8px}
.pop[hidden]{display:none}
.pop .cap{color:var(--a3d-muted);font-size:10px;letter-spacing:.14em;text-transform:uppercase}
.pop .prow{display:flex;gap:4px;align-items:center}
.pop .prow .cap{margin-right:6px}
.pop .sp{flex:1}
.pop button{font-family:var(--a3d-font-ui);font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:var(--a3d-text);background:rgba(7,16,18,.72);border:1px solid var(--a3d-line);padding:5px 9px;cursor:pointer}
.pop button[aria-pressed=true]{color:var(--a3d-bg);background:var(--a3d-grid);border-color:var(--a3d-grid)}
.pop form.add{display:flex;gap:4px}
.pop form.add[hidden]{display:none}
.pop input{flex:1;min-width:0;font-family:var(--a3d-font-data);font-size:13px;color:var(--a3d-white);background:rgba(7,16,18,.9);border:1px solid var(--a3d-line);padding:5px 8px;text-transform:uppercase;outline:none}
.pop input:focus{border-color:var(--a3d-hl)}
.pop input::placeholder{color:var(--a3d-muted);text-transform:none;font-size:11px}
.pop .note{color:var(--a3d-muted);font-size:10px;letter-spacing:.03em;text-transform:none}
.pop .note:empty{display:none}
.pop .wl{display:grid;gap:4px}
.pop .w{display:flex;gap:4px;align-items:stretch}
.pop .w .wsel{flex:1;min-width:0;text-align:left;text-transform:none;letter-spacing:.03em;font-family:var(--a3d-font-data);border-left:3px solid var(--a3d-hl);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pop .w .wsel b{color:var(--a3d-hl);font-weight:700}
.pop .w .wsel .k,.pop .k{color:var(--a3d-muted)}
.pop .w .fx{align-self:center;font-size:9px;letter-spacing:.1em;text-transform:uppercase;padding:0 4px}
.pop .w .wx{padding:5px 10px}
.bar{display:flex;flex-wrap:wrap;gap:6px 14px;align-items:center;pointer-events:none}
.bar .grp{display:flex;gap:4px;pointer-events:auto;align-items:center}
.bar .grp[hidden]{display:none}
.bar .cap{color:var(--a3d-muted);font-size:10px;letter-spacing:.14em;margin-right:2px}
.bar .credit{margin-left:auto;pointer-events:auto;font-size:9px;letter-spacing:.06em;color:var(--a3d-muted);opacity:.7;text-decoration:none;text-shadow:0 0 3px #000}
.bar .credit[hidden]{display:none}
.bar .credit.ap{margin-left:10px}
.bar button{font-family:var(--a3d-font-ui);font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:var(--a3d-text);background:rgba(7,16,18,.72);border:1px solid var(--a3d-line);padding:6px 10px;cursor:pointer}
.bar button[aria-pressed=true]{color:var(--a3d-bg);background:var(--a3d-grid);border-color:var(--a3d-grid)}
button:focus-visible,.lbl:focus-visible{outline:2px solid var(--a3d-white);outline-offset:2px}
.card{position:absolute;right:16px;top:12px;width:300px;max-width:calc(100% - 32px);max-height:calc(100% - 120px);overflow:auto;background:var(--a3d-panel);border:1px solid var(--a3d-line);padding:12px 14px;font-size:12px;box-sizing:border-box}
.card header{display:flex;justify-content:space-between;align-items:baseline;gap:8px}
.card h2{margin:0;font-family:var(--a3d-font-data);font-size:18px;color:var(--a3d-white);letter-spacing:.04em}
.card .type{color:var(--a3d-muted);font-size:11px;margin-top:2px}
.card button.x{background:none;border:1px solid var(--a3d-line);color:var(--a3d-text);font:inherit;font-size:11px;padding:2px 8px;cursor:pointer}
.card img{width:100%;margin-top:8px;border:1px solid var(--a3d-line);display:block}
.card dl{display:grid;grid-template-columns:auto 1fr;gap:3px 12px;margin:10px 0 0;font-variant-numeric:tabular-nums}
.card dt{color:var(--a3d-muted);font-size:10px;letter-spacing:.1em;text-transform:uppercase;align-self:center}
.card dd{margin:0;font-family:var(--a3d-font-data);text-align:right;min-width:0;overflow-wrap:anywhere}
.card .look{color:var(--a3d-white)}
.card .links{display:flex;gap:12px;margin-top:10px;font-size:11px}
.card a{color:var(--a3d-grid)}
.wrap.narrow .card{top:auto;left:16px;width:auto;bottom:104px;max-height:44%}
.wrap.narrow .bar{gap:6px 8px}.wrap.narrow .bar .cap{display:none}.wrap.narrow .bar button{padding:6px 8px;font-size:10px}
.wrap.narrow .tl h1{font-size:13px}
.bar .qm{min-width:30px;padding:6px 0;font-weight:700;letter-spacing:0}
.help{position:absolute;inset:0;z-index:5;background:rgba(3,8,9,.55)}
.help[hidden]{display:none}
.help .box{position:absolute;border:1px dashed var(--a3d-white);border-radius:3px;pointer-events:none;box-sizing:border-box}
.help .n{position:absolute;width:18px;height:18px;border-radius:50%;background:var(--a3d-white);color:var(--a3d-bg);font:700 11px/18px var(--a3d-font-data);text-align:center;pointer-events:none;box-shadow:0 0 0 2px var(--a3d-bg)}
.help .key{position:absolute;right:16px;top:12px;width:360px;max-width:calc(100% - 32px);max-height:calc(100% - 150px);overflow:auto;box-sizing:border-box;background:var(--a3d-panel);border:1px solid var(--a3d-line);padding:10px 14px 12px;font-size:12px;line-height:1.4;color:var(--a3d-text)}
.help .key header{display:flex;justify-content:space-between;align-items:center;margin-bottom:6px}
.help .key h2{margin:0;font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:var(--a3d-white)}
.help .key h3{margin:10px 0 4px;font-size:10px;letter-spacing:.14em;text-transform:uppercase;color:var(--a3d-muted);font-weight:400}
.help .key ol,.help .key ul{margin:0;padding:0;list-style:none;display:grid;gap:5px}
.help .key li{display:grid;grid-template-columns:20px 1fr;gap:6px;align-items:start}
.help .key ul li{grid-template-columns:118px 1fr}
.help .key li i{font-style:normal;width:16px;height:16px;border-radius:50%;background:var(--a3d-white);color:var(--a3d-bg);font:700 10px/16px var(--a3d-font-data);text-align:center;margin-top:1px}
.help .key b{color:var(--a3d-white);font-weight:400}
.help .key code{font-family:var(--a3d-font-data);color:var(--a3d-amber);font-size:11px}
.help .key a{color:var(--a3d-grid)}
.help .key button{font-family:var(--a3d-font-ui);font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:var(--a3d-text);background:none;border:1px solid var(--a3d-line);padding:3px 8px;cursor:pointer}
.wrap.narrow .help .key{left:12px;right:12px;width:auto;max-width:none;top:64px;max-height:calc(100% - 64px - 150px)}
`;

export function createScene(root, o) {
  const { dem, n: N, step: STEP, half: HALF, lat0: LAT0, lon0: LON0 } = o;
  const M_LON = M_LAT * Math.cos(LAT0 * Math.PI / 180);
  const q = s => root.querySelector(s), B = id => root.querySelector(`[data-b="${id}"]`);
  const elevAt = (i, j) => Math.max(0, dem[j * N + i]);
  const HOME_ELEV = Math.max(0, dem[((N - 1) / 2) * N + (N - 1) / 2]);
  let MAX_E = 1, MIN_E = 1e9; for (let k = 0; k < dem.length; k++) { const e = dem[k]; if (e > MAX_E) MAX_E = e; if (e > 0 && e < MIN_E) MIN_E = e; }
  if (MIN_E > MAX_E) MIN_E = 0;
  const RELIEF = MAX_E - MIN_E;   // metres between the lowest and highest land in view
  const toXZ = (lat, lon) => ({ x: (lon - LON0) * M_LON, z: -(lat - LAT0) * M_LAT });
  function groundM(x, z) {
    const fi = (x + HALF) / STEP, fj = (z + HALF) / STEP;
    if (fi < 0 || fj < 0 || fi > N - 1 || fj > N - 1) return 0;
    const i = Math.min(N - 2, Math.floor(fi)), j = Math.min(N - 2, Math.floor(fj)), a = fi - i, b = fj - j;
    return elevAt(i, j) * (1 - a) * (1 - b) + elevAt(i + 1, j) * a * (1 - b) + elevAt(i, j + 1) * (1 - a) * b + elevAt(i + 1, j + 1) * a * b;
  }
  /* Auto vertical scale: the same apparent steepness everywhere. Relief x scale / area width is about 6 %, rounded to 0.5, from 1 to 10. */
  const AUTO_E = o.exaggeration || Math.min(10, Math.max(1, Math.round(2 * 0.06 * 2 * HALF / Math.max(RELIEF, 1)) / 2));
  const V_OF = { x1: 1, xa: AUTO_E, x2a: Math.min(20, AUTO_E * 2), flat: 0.001 };
  let vmode = V_OF[o.vmode] && o.vmode !== 'flat' ? o.vmode : 'xa', EXAG = V_OF[vmode];
  const prefersReduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const C_HL = new THREE.Color('#ff5fd2'); try { if (o.highlightColor) C_HL.set(o.highlightColor); } catch { }
  const C_HL_DROP = C_HL.clone().multiplyScalar(0.42);
  root.style.setProperty('--a3d-hl', '#' + C_HL.getHexString());
  const R_E = 6371008.8, D2R = Math.PI / 180, FAR_M = 150000;
  /* Great-circle distance and bearing from home, for aircraft far outside the local flat frame. */
  function gc(x, z) {
    const p1 = LAT0 * D2R, p2 = (LAT0 - z / M_LAT) * D2R, dl = (x / M_LON) * D2R;
    const h = Math.sin((p2 - p1) / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
    return { d: 2 * R_E * Math.asin(Math.min(1, Math.sqrt(h))), brg: (Math.atan2(Math.sin(dl) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl)) / D2R + 360) % 360 };
  }
  const VH = o.viewHalf || HALF;   // camera and marker scale: stays the same when the terrain area changes
  q('h1').textContent = o.title;

  const canvas = q('.scope');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: !!o.preserve });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const BG = new THREE.Color('#071012');
  renderer.setClearColor(BG);
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(BG, 20000, 80000);
  const camera = new THREE.PerspectiveCamera(50, 1, 5, 250000 + HALF * 4);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true; controls.dampingFactor = 0.08;

  /* Terrain */
  const pos = new Float32Array(N * N * 3), col = new Float32Array(N * N * 3);
  const cLow = new THREE.Color('#1c5a54'), cHigh = new THREE.Color('#8ffff0'), cSea = new THREE.Color('#123a4a');
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const k = j * N + i, e = dem[k], c = new THREE.Color();
    if (e <= 0) c.copy(cSea); else c.copy(cLow).lerp(cHigh, Math.pow(Math.min(1, e / MAX_E), 0.8));
    pos[k * 3] = -HALF + i * STEP; pos[k * 3 + 2] = -HALF + j * STEP;
    col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
  }
  const posAttr = new THREE.BufferAttribute(pos, 3);
  function applyHeights() { for (let k = 0; k < N * N; k++) pos[k * 3 + 1] = Math.max(0, dem[k]) * EXAG; posAttr.needsUpdate = true; }
  applyHeights();
  const tri = new Uint32Array((N - 1) * (N - 1) * 6); let ti = 0;
  for (let j = 0; j < N - 1; j++) for (let i = 0; i < N - 1; i++) { const a = j * N + i, b = a + 1, c = a + N, d = c + 1; tri[ti++] = a; tri[ti++] = c; tri[ti++] = b; tri[ti++] = b; tri[ti++] = c; tri[ti++] = d; }
  const solidGeo = new THREE.BufferGeometry(); solidGeo.setAttribute('position', posAttr); solidGeo.setIndex(new THREE.BufferAttribute(tri, 1));
  scene.add(new THREE.Mesh(solidGeo, new THREE.MeshBasicMaterial({ color: BG, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 })));

  const segLand = [], segSea = [], S = Math.max(1, Math.round(400 / STEP)), SEA_S = S * 4;
  const isSea = k => dem[k] <= 0;
  for (let j = 0; j < N; j++) for (let i = 0; i < N - 1; i++) { const a = j * N + i, b = a + 1; if (isSea(a) && isSea(b)) { if (j % SEA_S === 0) segSea.push(a, b); } else if (j % S === 0) segLand.push(a, b); }
  for (let i = 0; i < N; i++) for (let j = 0; j < N - 1; j++) { const a = j * N + i, b = a + N; if (isSea(a) && isSea(b)) { if (i % SEA_S === 0) segSea.push(a, b); } else if (i % S === 0) segLand.push(a, b); }
  const colAttr = new THREE.BufferAttribute(col, 3);
  const gridMat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9, fog: true });
  const lineGeo = new THREE.BufferGeometry(); lineGeo.setAttribute('position', posAttr); lineGeo.setAttribute('color', colAttr); lineGeo.setIndex(segLand);
  const landGrid = new THREE.LineSegments(lineGeo, gridMat); scene.add(landGrid);
  const seaGeo = new THREE.BufferGeometry(); seaGeo.setAttribute('position', posAttr); seaGeo.setAttribute('color', colAttr); seaGeo.setIndex(segSea);
  scene.add(new THREE.LineSegments(seaGeo, gridMat));

  /* Contours: marching squares. Interval and index from config (default 250 ft, index every 4th). Coastline at 2 m. */
  /* Auto contour interval: from the relief in view (not the highest peak), at most about 28 lines.
     Each interval has a matching index step so the bright lines fall on round heights. */
  const CI_SET = [[10, 5], [20, 5], [25, 4], [50, 4], [100, 5], [200, 5], [250, 4], [500, 4], [1000, 5], [2000, 5]];
  const ciAuto = CI_SET.find(([ft]) => RELIEF / FT / ft <= 28) || CI_SET[CI_SET.length - 1];
  const CI_FT = o.contourIntervalFt || ciAuto[0];
  const CI = CI_FT * FT, IDXN = o.contourIndexEvery || (o.contourIntervalFt ? 4 : ciAuto[1]);
  const cPos = [], cCol = [], cLev = [], cIdx = [];
  const C_IDX = new THREE.Color('#a8fff4'), C_MIN = new THREE.Color('#27958a'), C_COAST = new THREE.Color('#7fe9ff');
  const v = [0, 0, 0, 0], cx = [0, 0, 0, 0], cz = [0, 0, 0, 0], pts = [];
  function cell(L, c, isIdx) {
    pts.length = 0;
    for (let e = 0; e < 4; e++) { const a = e, b = (e + 1) % 4, va = v[a], vb = v[b]; if ((va < L) !== (vb < L)) { const t = (L - va) / (vb - va); pts.push(cx[a] + (cx[b] - cx[a]) * t, cz[a] + (cz[b] - cz[a]) * t); } }
    for (let k = 0; k + 3 < pts.length; k += 4) { cPos.push(pts[k], 0, pts[k + 1], pts[k + 2], 0, pts[k + 3]); cCol.push(c.r, c.g, c.b, c.r, c.g, c.b); cLev.push(L, L); cIdx.push(isIdx, isIdx); }
  }
  for (let j = 0; j < N - 1; j++) for (let i = 0; i < N - 1; i++) {
    v[0] = Math.max(0, dem[j * N + i]); v[1] = Math.max(0, dem[j * N + i + 1]); v[2] = Math.max(0, dem[(j + 1) * N + i + 1]); v[3] = Math.max(0, dem[(j + 1) * N + i]);
    const lo = Math.min(v[0], v[1], v[2], v[3]), hi = Math.max(v[0], v[1], v[2], v[3]); if (hi < 2) continue;
    cx[0] = cx[3] = -HALF + i * STEP; cx[1] = cx[2] = cx[0] + STEP; cz[0] = cz[1] = -HALF + j * STEP; cz[2] = cz[3] = cz[0] + STEP;
    if (lo < 2 && hi >= 2) cell(2, C_COAST, 1);
    for (let k = Math.max(1, Math.floor(lo / CI) + 1); k * CI <= hi; k++) { const L = k * CI; if (L > lo) cell(L, k % IDXN === 0 ? C_IDX : C_MIN, k % IDXN === 0 ? 1 : 0); }
  }
  const contourPos = new Float32Array(cPos), contourGeo = new THREE.BufferGeometry();
  contourGeo.setAttribute('position', new THREE.BufferAttribute(contourPos, 3)); contourGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(cCol), 3));
  function applyContourHeights() { for (let k = 0; k < cLev.length; k++) contourPos[k * 3 + 1] = cLev[k] * EXAG + 4; contourGeo.attributes.position.needsUpdate = true; contourGeo.computeBoundingSphere(); }
  applyContourHeights();
  const contours = new THREE.LineSegments(contourGeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.95, fog: true })); scene.add(contours);
  const glowSel = []; for (let k = 0; k < cLev.length; k += 2) if (cIdx[k]) glowSel.push(k);
  const glowMats = [];
  function glowLayer(width, opacity) { const m = new LineMaterial({ color: 0x5fe3cf, linewidth: width, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }); glowMats.push(m); const l = new LineSegments2(new LineSegmentsGeometry(), m); l.frustumCulled = false; scene.add(l); return l; }
  const glowWide = glowLayer(7, 0.10), glowMid = glowLayer(3, 0.22);
  function applyGlow() {
    const arr = new Float32Array(glowSel.length * 6);
    glowSel.forEach((k, m) => { arr.set(contourPos.subarray(k * 3, k * 3 + 6), m * 6); });
    for (const l of [glowWide, glowMid]) { l.geometry.dispose(); l.geometry = new LineSegmentsGeometry(); if (arr.length) l.geometry.setPositions(arr); }
  }
  applyGlow();
  const DS = Math.max(1, Math.round(1000 / STEP)), dotIdx = []; for (let j = 0; j < N; j += DS) for (let i = 0; i < N; i += DS) if (dem[j * N + i] > 0) dotIdx.push(j * N + i);
  const dotGeo = new THREE.BufferGeometry(); dotGeo.setAttribute('position', posAttr); dotGeo.setIndex(dotIdx);
  const dots = new THREE.Points(dotGeo, new THREE.PointsMaterial({ color: '#6ff5e4', size: 2, sizeAttenuation: false, transparent: true, opacity: 0.55, fog: true })); scene.add(dots);
  let tStyle = 'contour';
  function setTerrainStyle(t) { tStyle = t; landGrid.visible = t === 'grid'; contours.visible = dots.visible = glowWide.visible = glowMid.visible = t === 'contour'; press(['s-contour', 's-grid'], 's-' + t); }

  /* Range rings */
  const RINGS = o.rings;
  const ringObjs = RINGS.map(R => {
    const g = new THREE.BufferGeometry(), arr = new Float32Array(361 * 3); g.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    scene.add(new THREE.Line(g, new THREE.LineBasicMaterial({ color: R.c, transparent: true, opacity: R.o }))); return { R, arr, g };
  });
  function drapeRings() {
    for (const { R, arr, g } of ringObjs) {
      for (let a = 0; a <= 360; a++) { const t = a * Math.PI / 180, x = Math.sin(t) * R.r, z = -Math.cos(t) * R.r; arr[a * 3] = x; arr[a * 3 + 1] = groundM(x, z) * EXAG + 25; arr[a * 3 + 2] = z; }
      g.attributes.position.needsUpdate = true; g.computeBoundingSphere();
    }
  }
  drapeRings();

  /* Home marker, scaled to grid size */
  const HS = VH / 24000;
  const home = new THREE.Group(); scene.add(home);
  const hp = [[0, 0], [0, 450], [-90, 450], [0, 540], [0, 540], [90, 450], [90, 450], [0, 360], [0, 360], [-90, 450]].map(([x, y]) => new THREE.Vector3(x * HS, y * HS, 0));
  home.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(hp), new THREE.LineBasicMaterial({ color: '#eafff9' })));
  const homeY = () => HOME_ELEV * EXAG;
  function placeHome() { home.position.set(0, homeY(), 0); }
  placeHome();

  const PLACES = (o.places || []).map(p => ({ name: p.name, ...toXZ(+p.lat, +p.lon) }));
  const labelsEl = q('.labels');
  const mk = (cls, txt) => { const d = document.createElement('div'); d.className = cls; d.textContent = txt; labelsEl.appendChild(d); return d; };
  const placeEls = PLACES.map(p => mk('place', p.name));
  const homeEl = mk('place home', o.homeLabel);
  const ringEls = RINGS.map(R => mk('place ring', R.t));

  /* Traffic */
  const traffic = new Map();
  let selectedId = null, showTags = o.showTags !== false, source = 'wait', pendingSel = o.selectId ?? null;
  const MAXA = 400;
  const ptsGeo = new THREE.BufferGeometry();
  const ptsPos = new Float32Array(MAXA * 3), ptsCol = new Float32Array(MAXA * 3);
  ptsGeo.setAttribute('position', new THREE.BufferAttribute(ptsPos, 3)); ptsGeo.setAttribute('color', new THREE.BufferAttribute(ptsCol, 3));
  const tex = draw => { const c = document.createElement('canvas'); c.width = c.height = draw.s; draw(c.getContext('2d')); return new THREE.CanvasTexture(c); };
  const dotTex = tex(Object.assign(g => { g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath(); g.arc(16, 16, 9, 0, Math.PI * 2); g.stroke(); g.fillStyle = '#fff'; g.beginPath(); g.arc(16, 16, 3.5, 0, Math.PI * 2); g.fill(); }, { s: 32 }));
  const ptsObj = new THREE.Points(ptsGeo, new THREE.PointsMaterial({ size: 15, sizeAttenuation: false, map: dotTex, vertexColors: true, transparent: true, depthWrite: false, fog: false }));
  ptsObj.frustumCulled = false; scene.add(ptsObj);
  const models = o.aircraft_models ? fleet(scene, MAXA, o) : null;
  ptsObj.visible = !models;
  const depthProbe = new THREE.Vector3();
  const modelScale = o.model_scale ?? 1;
  const modelOffset = 'translate(' + Math.ceil(24 * modelScale) + 'px,-50%)';
  const vecGeo = new THREE.BufferGeometry(); const vecPos = new Float32Array(MAXA * 4 * 3), vecCol = new Float32Array(MAXA * 4 * 3);
  vecGeo.setAttribute('position', new THREE.BufferAttribute(vecPos, 3)); vecGeo.setAttribute('color', new THREE.BufferAttribute(vecCol, 3));
  const vecObj = new THREE.LineSegments(vecGeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.85, fog: false })); vecObj.frustumCulled = false; scene.add(vecObj);
  const ringTex = tex(Object.assign(g => { g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath(); g.arc(32, 32, 19, 0, Math.PI * 2); g.stroke();
    for (const [x1, y1, x2, y2] of [[32, 2, 32, 10], [32, 54, 32, 62], [2, 32, 10, 32], [54, 32, 62, 32]]) { g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); } }, { s: 64 }));
  const selPtGeo = new THREE.BufferGeometry(); selPtGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3));
  const selPtMat = new THREE.PointsMaterial({ size: 34, sizeAttenuation: false, map: ringTex, color: '#eafff9', transparent: true, depthWrite: false, depthTest: false, fog: false });
  const selPt = new THREE.Points(selPtGeo, selPtMat); selPt.visible = false; selPt.frustumCulled = false; scene.add(selPt);
  const lineMats = [];
  function boldLine(color, width, opacity) { const m = new LineMaterial({ color, linewidth: width, transparent: true, opacity, fog: false }); lineMats.push(m); const l = new Line2(new LineGeometry(), m); l.visible = false; l.frustumCulled = false; scene.add(l); return l; }
  const selTrack = boldLine(0xffb547, 1.5, 0.45), selAir = boldLine(0xffb547, 4, 0.95), selLead = boldLine(0xeafff9, 2.5, 0.95);
  /* Watched aircraft: a thin trail at altitude, always on, in the highlight colour. */
  const MAXHL = 12, HLN = 360;
  const hlGeo = new THREE.BufferGeometry(), hlPos = new Float32Array(MAXHL * HLN * 2 * 3); hlGeo.setAttribute('position', new THREE.BufferAttribute(hlPos, 3));
  /* Watched aircraft also get a soft halo that grows and fades, like a radar ping. */
  const haloTex = tex(Object.assign(g => { g.strokeStyle = '#fff'; g.lineWidth = 4; g.beginPath(); g.arc(32, 32, 27, 0, Math.PI * 2); g.stroke(); }, { s: 64 }));
  const haloGeo = new THREE.BufferGeometry(), haloPos = new Float32Array(MAXHL * 3); haloGeo.setAttribute('position', new THREE.BufferAttribute(haloPos, 3)); haloGeo.setDrawRange(0, 0);
  const haloMat = new THREE.PointsMaterial({ size: 26, sizeAttenuation: false, map: haloTex, color: C_HL, transparent: true, depthWrite: false, depthTest: false, fog: false });
  const halo = new THREE.Points(haloGeo, haloMat); halo.frustumCulled = false; scene.add(halo);
  const hlTrail = new THREE.LineSegments(hlGeo, new THREE.LineBasicMaterial({ color: C_HL, transparent: true, opacity: 0.8, fog: false })); hlTrail.frustumCulled = false; hlGeo.setDrawRange(0, 0); scene.add(hlTrail);
  const curtGeo = new THREE.BufferGeometry(); const curtPos = new Float32Array(361 * 2 * 3); curtGeo.setAttribute('position', new THREE.BufferAttribute(curtPos, 3));
  const curtain = new THREE.LineSegments(curtGeo, new THREE.LineBasicMaterial({ color: '#ffb547', transparent: true, opacity: 0.28, fog: false })); curtain.frustumCulled = false; curtain.visible = false; scene.add(curtain);
  function setLine(l, arr) { if (arr.length < 6) { l.visible = false; return; } l.geometry.dispose(); l.geometry = new LineGeometry(); l.geometry.setPositions(arr); l.visible = true; }
  function drape(path) {
    const out = [];
    for (let k = 0; k < path.length; k++) {
      const P = path[k];
      if (k === 0) { out.push(P.x, groundM(P.x, P.z) * EXAG + 50, P.z); continue; }
      const A = path[k - 1], m = Math.max(1, Math.ceil(Math.hypot(P.x - A.x, P.z - A.z) / 150));
      for (let t = 1; t <= m; t++) { const x = A.x + (P.x - A.x) * t / m, z = A.z + (P.z - A.z) * t / m; out.push(x, groundM(x, z) * EXAG + 50, z); }
    }
    return out;
  }
  let selTrackKey = '', selTrackAt = 0;
  const C_AMBER = new THREE.Color('#ffb547'), C_WHITE = new THREE.Color('#eafff9'), C_DIM = new THREE.Color('#7a6a4f'), C_DROP = new THREE.Color('#5a4a2a');

  function upsert(f, t0, demo = false) {
    const lat = +f.latitude, lon = +f.longitude; if (!isFinite(lat) || !isFinite(lon)) return null;
    let a = traffic.get(f.id);
    const { x, z } = toXZ(lat, lon);
    if (!a) {
      a = { id: f.id, el: null, vis: null, hist: [] };
      a.el = document.createElement('div'); a.el.className = 'lbl'; a.el.tabIndex = 0; a.el.setAttribute('role', 'button');
      a.el.addEventListener('click', e => { e.stopPropagation(); select(a.id); });
      a.el.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(a.id); } });
      labelsEl.appendChild(a.el); traffic.set(f.id, a);
    } else if (a.vis) { a.blendFrom = a.vis.clone(); a.blendStart = performance.now(); }
    if (!demo) { const last = a.hist[a.hist.length - 1], alt = +f.altitude || 0;
      if (!last || last.x !== x || last.z !== z || last.altFt !== alt) { a.hist.push({ x, z, altFt: alt, g: !!f.on_ground || !(alt > 0) }); if (a.hist.length > 360) a.hist.shift(); } }
    Object.assign(a, { kind: models ? classify(f) : null, raw: f, demo, t0: f._t0 || t0, hl: !!f._hl, x0: x, z0: z, altFt: +f.altitude || 0, gs: +f.ground_speed || 0, trk: +f.heading || 0, vs: +f.vertical_speed || 0, onGround: !!f.on_ground || !(+f.altitude > 0), seen: true });
    a.cs = (f.callsign || f.aircraft_registration || f.flight_number || 'UNKNOWN').toString().trim();
    a.trail = Array.isArray(f.coordinates) ? f.coordinates.filter(p => Array.isArray(p) && p.length >= 2).map(([la, lo]) => toXZ(+la, +lo)) : [];
    return a;
  }
  function ingest(flights, t0, demo = false) {
    for (const a of traffic.values()) a.seen = false;
    for (const f of flights) if (f && f.id != null) upsert(f, t0, demo);
    for (const [id, a] of traffic) if (!a.seen) { a.el.remove(); traffic.delete(id); if (selectedId === id) select(null); }
  }
  function stateNow(a, now) {
    const dt = a.demo ? (now - a.t0) / 1000 : Math.min(90, Math.max(0, (now - a.t0) / 1000));
    const d = a.gs * KT * dt, r = a.trk * Math.PI / 180;
    return { x: a.x0 + Math.sin(r) * d, z: a.z0 - Math.cos(r) * d, altFt: a.onGround ? 0 : Math.max(0, a.altFt + a.vs * dt / 60), dt };
  }

  /* Demo traffic: used when demo: true or the entity is missing */
  const DEMO = [
    ['DEMO01', 'B738', 'Boeing 737-800', 140, 320, 11000, 290, -1200], ['DEMO02', 'A320', 'Airbus A320', 170, 345, 14000, 300, -800],
    ['DEMO03', 'C172', 'Cessna 172', 250, 70, 3500, 105, 0], ['DEMO04', 'B77W', 'Boeing 777-300ER', 330, 150, 33000, 470, 0],
    ['DEMO05', 'PC12', 'Pilatus PC-12', 60, 230, 8500, 220, 300], ['DEMO06', 'EC35', 'Airbus H135', 200, 20, 4200, 120, 0],
    ['DEMO07', 'E75L', 'Embraer 175', 100, 285, 18000, 330, 1500], ['DEMO08', 'SR22', 'Cirrus SR22', 15, 195, 6500, 160, -300]
  ];
  function demoFlights(phase = 0) {
    return DEMO.map(([cs, code, model, brg, trk, alt, gs, vs], m) => {
      const R = HALF * (0.92 - ((phase * 37 + m * 2900) % 18000) / 24000), b = brg * Math.PI / 180, x = Math.sin(b) * R, z = -Math.cos(b) * R;
      return { id: 'demo-' + m, callsign: cs, aircraft_code: code, aircraft_model: model + ' (demo)', latitude: LAT0 - z / M_LAT, longitude: LON0 + x / M_LON, altitude: alt, ground_speed: gs, heading: trk, vertical_speed: vs, on_ground: 0, airline: 'Demo traffic', aircraft_photo_medium: demoPhoto(code) };
    });
  }
  function startDemo(text) {
    if (source !== 'demo') { for (const a of traffic.values()) a.el.remove(); traffic.clear(); select(null); ingest(demoFlights(0), Date.now(), true); source = 'demo'; reselect(); }
    setStatus('demo', text || 'Demo traffic');
  }
  function recycleDemo(now) {
    for (const a of traffic.values()) {
      if (!a.demo) continue;
      const s = stateNow(a, now);
      if (Math.hypot(s.x, s.z) > HALF * 1.12) { const f = demoFlights(Math.floor(now / 1000))[+a.id.split('-')[1]]; const b = upsert(f, now, true); if (b) b.blendFrom = null; }
    }
  }

  const statusEl = q('.status'), statusText = q('.status-text');
  function setStatus(state, text) { statusEl.dataset.state = state; statusText.textContent = text; }
  function live(flights, t, label) {
    if (source === 'demo') { for (const [id, a] of traffic) if (a.demo) { a.el.remove(); traffic.delete(id); } if (selectedId?.startsWith?.('demo-')) select(null); }
    ingest(flights, t, false); source = 'live'; reselect();
    setStatus('live', 'Live · ' + label + ' · fix ' + new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
  }

  function reselect() { if (pendingSel !== null && traffic.has(pendingSel)) select(pendingSel); pendingSel = null; }

  /* Selection card */
  const card = q('.card');
  function select(id) { selectedId = id; lastTick = 0; renderCard(true); }
  const TICK = o.ticker | 0, tickerEl = q('.ticker'); let lastTick = 0, tickKey = '';
  tickerEl.addEventListener('click', e => { const b = e.target.closest('button[data-id]'); if (!b) return; for (const a of traffic.values()) if (String(a.id) === b.dataset.id) { select(a.id === selectedId ? null : a.id); break; } });
  const C8 = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  function renderTicker(near) {
    near.sort((p, r) => (r[1].hl - p[1].hl) || (p[0] - r[0]));   // watched first, then nearest
    const U = o.distUnit, UM = UNIT[U], nHl = near.filter(n => n[1].hl).length;
    const h = near.slice(0, Math.max(TICK, Math.min(nHl, TICK + 3))).map(([d, a, s]) => {
      const far = d > FAR_M, g = far ? gc(s.x, s.z) : null;
      const az = far ? g.brg : (Math.atan2(s.x, -s.z) * 180 / Math.PI + 360) % 360, el = Math.atan2(s.altFt * FT - HOME_ELEV, Math.max(d, 1)) * 180 / Math.PI;
      const arrow = a.vs > 300 ? ' ↑' : a.vs < -300 ? ' ↓' : '';
      const name = a.hl && a.raw.flight_number && a.raw.flight_number !== a.cs ? `${a.raw.flight_number} ${a.cs}` : a.cs;
      const cls = [a.id === selectedId ? 'sel' : '', a.hl ? 'hl' : ''].filter(Boolean).join(' ');
      return `<button data-id="${esc(a.id)}"${cls ? ` class="${cls}"` : ''}><span class="cs">${esc(name)}</span> <span class="k">${esc(a.raw.aircraft_code || '')}</span> ${far ? fmt(g.d / UM) : fmt(d / UM, 1)} ${U} ${C8[Math.round(az / 45) % 8]} · ${a.onGround ? 'on ground' : fmt(Math.round(s.altFt / 100) * 100) + ' ft' + arrow}${far || a.onGround ? '' : ` <span class="k">el ${fmt(el)}°</span>`}</button>`;
    }).join('');
    if (h !== tickKey) { tickKey = h; tickerEl.innerHTML = h; }
  }
  let cardKey = '';
  function renderCard(force) {
    const a = selectedId && traffic.get(selectedId);
    if (!a) { card.hidden = true; cardKey = ''; return; }
    const now = Date.now(), s = stateNow(a, now), f = a.raw;
    const hz = Math.hypot(s.x, s.z), altM = s.altFt * FT, above = altM - HOME_ELEV;
    const az = (Math.atan2(s.x, -s.z) * 180 / Math.PI + 360) % 360, el = Math.atan2(above, Math.max(hz, 1)) * 180 / Math.PI;
    const far = hz > FAR_M, g = far ? gc(s.x, s.z) : null, outside = Math.abs(s.x) > HALF || Math.abs(s.z) > HALF;
    const c8 = C8[Math.round((far ? g.brg : az) / 45) % 8], U = o.distUnit, UM = UNIT[U];
    const eta = +f.time_estimated_arrival > 0 ? new Date(+f.time_estimated_arrival * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
    const rows = [
      ['Look', far ? `<span class="look">Bearing ${fmt(g.brg)}° ${c8} · below horizon</span>` : `<span class="look">AZ ${fmt(az)}° ${c8} · EL ${fmt(el, 1)}°</span>`],
      ['Range', far ? `${fmt(g.d / UM)} ${U}` : `${fmt(hz / UM, 1)} ${U} · slant ${fmt(Math.hypot(hz, Math.max(above, 0)) / UM, 1)} ${U}`],
      ['Above home', a.onGround ? 'On ground' : `${fmt(above / FT)} ft`],
      ['Altitude', a.onGround ? '—' : `${fmt(s.altFt)} ft baro`],
      ['Speed', `${fmt(a.gs)} kt · ${fmt(a.gs * 1.15078)} mph`],
      ['Vertical', `${a.vs > 0 ? '+' : ''}${fmt(a.vs)} fpm`],
      ['Track', `${fmt(a.trk)}°`],
      ['Ground', outside ? 'outside the terrain area' : `${fmt(groundM(s.x, s.z) / FT)} ft terrain below`],
      ['Reg / hex', [f.aircraft_registration, f.aircraft_icao_24bit].filter(Boolean).map(esc).join(' / ') || '—'],
      ['Operator', esc(f.airline || f.airline_short || '—')],
      ['From', esc([f.airport_origin_code_iata, f.airport_origin_city].filter(Boolean).join(' · ') || '—')],
      ['To', esc([f.airport_destination_code_iata, f.airport_destination_city].filter(Boolean).join(' · ') || '—')],
      ...(eta ? [['ETA', esc(eta)]] : []),
      ['Fix age', a.demo ? 'demo' : `${fmt(s.dt)} s${s.dt >= 90 ? ' (stale)' : ''}`]
    ];
    /* Watch button: add this aircraft to the integration's watch list, or remove it. */
    const we = watch.find(w => w.id === a.id), wq = f.flight_number || f.aircraft_registration || f.callsign || '';
    const wState = a.demo ? '' : a.hl ? (we && !we.fixed && o.watch?.onRemove ? 'unwatch' : 'watched') : (o.watch?.canAdd && wq ? 'watch' : '');
    const key = a.id + '|' + (f.aircraft_photo_medium || '') + '|' + wState;
    if (force || key !== cardKey) {
      const wBtn = wState === 'watch' ? `<button class="wb" title="Add ${esc(wq)} to the watch list">Watch</button>` : wState === 'unwatch' ? `<button class="wb" title="Remove from the watch list">Unwatch</button>` : wState === 'watched' ? `<button class="wb" disabled title="Watched from the card config">Watched</button>` : '';
      card.innerHTML = `<header><div><h2>${esc(a.cs)}</h2><div class="type">${esc([f.aircraft_model, f.aircraft_code].filter(Boolean).join(' · '))}</div></div><span class="hb">${wBtn}<button class="x" aria-label="Close">Close</button></span></header>`
        + (f.aircraft_photo_medium ? `<img alt="Photo of ${esc(a.cs)}" src="${esc(f.aircraft_photo_medium)}">` : '')
        + `<dl></dl>`
        + (a.demo ? '' : `<div class="links"><a href="https://www.flightradar24.com/${encodeURIComponent(a.cs)}/${encodeURIComponent(a.id)}" target="_blank" rel="noopener">Flightradar24</a>${f.aircraft_icao_24bit ? `<a href="https://globe.adsbexchange.com/?icao=${encodeURIComponent(String(f.aircraft_icao_24bit).toLowerCase())}" target="_blank" rel="noopener">ADS-B Exchange</a>` : ''}</div>`);
      card.querySelector('button.x').addEventListener('click', () => select(null));
      const wb = card.querySelector('button.wb:not(:disabled)');
      if (wb) wb.addEventListener('click', () => { if (wState === 'watch') o.watch.onAdd(wq.toUpperCase()); else if (we) o.watch.onRemove(we.query); wb.disabled = true; wb.textContent = 'Sent'; });
      cardKey = key; card.hidden = false;
    }
    card.querySelector('dl').innerHTML = rows.map(([k, val]) => `<dt>${k}</dt><dd>${val}</dd>`).join('');
  }

  /* Views */
  let mode = 'orbit';
  const EYE_M = o.eyeHeightM;
  function press(group, on) { group.forEach(id => B(id).setAttribute('aria-pressed', String(id === on))); }
  function setMode(m, rotate) {
    if (m !== 'top' && atc) setAtc(false);
    B('v-atc').hidden = m !== 'top';
    mode = m; press(['v-orbit', 'v-house', 'v-top'], 'v-' + m);
    controls.enableZoom = controls.enablePan = controls.enableRotate = true; controls.minDistance = 50; controls.maxDistance = HALF * 6;
    controls.minPolarAngle = 0; controls.maxPolarAngle = Math.PI * 0.495; controls.autoRotate = false; camera.fov = 50;
    const k = VH / 24000, kTop = HALF / 24000;
    if (m === 'orbit') { controls.target.set(0, homeY(), 0); camera.position.set(9000 * k, homeY() + 15000 * k, 27000 * k); controls.autoRotate = !prefersReduced && o.autoRotate && rotate !== false; controls.autoRotateSpeed = 0.35; }
    else if (m === 'top') { controls.target.set(0, 0, 0); camera.position.set(0, 62000 * kTop, 1); controls.enableRotate = false; }
    else {
      if (vmode !== 'x1') setExag('x1');
      const eye = homeY() + EYE_M;
      camera.position.set(0, eye, 0); controls.target.set(0, eye + 0.6 * Math.tan(4 * Math.PI / 180), -0.6);
      controls.enableZoom = false; controls.enablePan = false; controls.minDistance = 0.01; controls.maxDistance = 2; controls.minPolarAngle = 0.05; controls.maxPolarAngle = Math.PI * 0.62;
      controls.rotateSpeed = 0.35; camera.fov = 60;
    }
    if (m !== 'house') controls.rotateSpeed = 1;
    home.visible = m !== 'house'; homeEl.hidden = m === 'house'; ringEls.forEach(e => { e.hidden = m === 'house'; });
    camera.updateProjectionMatrix(); controls.update();
  }
  function setExag(vm, keepCam) {
    const x = V_OF[vm], ratio = keepCam ? 1 : x / EXAG, dir = controls.target.clone().sub(camera.position); vmode = vm; EXAG = x; press(['x1', 'xa', 'x2a'], vm);
    applyHeights(); applyContourHeights(); applyGlow(); solidGeo.computeBoundingSphere(); lineGeo.computeBoundingSphere(); seaGeo.computeBoundingSphere(); drapeRings(); placeHome();
    if (mode === 'house') { camera.position.y = homeY() + EYE_M; controls.target.copy(camera.position).add(dir); }
    else { controls.target.y *= ratio; camera.position.y *= ratio; }
    controls.update();
  }
  /* ATC view: flat plan view drawn in 2D, Top mode only. Heights go flat; the 3D canvas stays for touch input. */
  let atc = false, atcPrev = null, atcKey = '';
  /* Airports and navaids for the ATC view: 1° tiles from the data branch, fetched the first time ATC opens. */
  let APTS = [], NAVS = [], aptState = '';
  async function loadAirports() {
    if (aptState || !o.airportsUrl) return; aptState = 'loading';
    const la = HALF / M_LAT, lo = HALF / M_LON, keys = [];
    for (let a = Math.floor(LAT0 - la); a <= Math.floor(LAT0 + la); a++) for (let b = Math.floor(LON0 - lo); b <= Math.floor(LON0 + lo); b++) keys.push(a + '_' + (((b + 180) % 360 + 360) % 360 - 180));
    const res = await Promise.all(keys.map(k => fetch(o.airportsUrl.replace('{tile}', k)).then(r => r.ok ? r.json() : null).catch(() => null)));
    const xz = (la2, lo2) => toXZ(la2, lo2), lim = HALF * 1.5;
    for (const d of res) {
      if (!d) continue;
      for (const [id, name, lat, lon, elev, type, twr, fq, rws] of d.a || []) {
        const p = xz(lat, lon); if (Math.abs(p.x) > lim || Math.abs(p.z) > lim) continue;
        APTS.push({ id, name, ...p, type, twr, fq: fq ? (+fq).toFixed(3).replace(/0{1,2}$/, '') : '', rws: (rws || []).map(([a1, b1, a2, b2, len, hard]) => ({ p1: xz(a1, b1), p2: xz(a2, b2), len, hard })), max: Math.max(0, ...(rws || []).map(r => r[4])) });
      }
      for (const [id, type, lat, lon, fq] of d.n || []) { const p = xz(lat, lon); if (Math.abs(p.x) <= lim && Math.abs(p.z) <= lim) NAVS.push({ id, type, fq, ...p }); }
    }
    APTS.sort((a, b) => 'SWML'.indexOf(a.type) - 'SWML'.indexOf(b.type));
    aptState = 'done'; atcKey = '';
  }
  function setAtc(v) {
    if ((v && mode !== 'top') || v === atc) return;
    if (v) loadAirports(); const apc = q('.credit.ap'); if (apc) apc.hidden = !v || !o.airportsUrl;
    atc = v; B('v-atc').setAttribute('aria-pressed', String(v)); root.classList.toggle('atcon', v); atcCv.hidden = !v;
    if (v) { atcPrev = vmode; setExag('flat', true); } else { setExag(atcPrev || 'xa', true); atcPrev = null; }
    q('[aria-label="Vertical scale"]').hidden = v; atcKey = ''; lastSub = 0;
    traffic.forEach(a => { a.el.dataset.t = ''; });
  }
  B('v-atc').onclick = () => setAtc(!atc);
  B('v-orbit').onclick = () => setMode('orbit'); B('v-house').onclick = () => setMode('house'); B('v-top').onclick = () => setMode('top');
  B('x1').onclick = () => setExag('x1'); B('xa').onclick = () => setExag('xa'); B('x2a').onclick = () => setExag('x2a');
  B('s-contour').onclick = () => setTerrainStyle('contour'); B('s-grid').onclick = () => setTerrainStyle('grid');
  /* The Traffic button opens a panel: tags on or off, all or watched only, and the watched flights. The button is lit while the panel is open. */
  const pop = q('.pop'), wl = q('.wl'), noteEl = q('.note'), addForm = q('form.add'), addInput = addForm.querySelector('input');
  let watch = [], watchKey = null, focus = !!o.focus;   // focus: draw the watched aircraft only
  function setFocus(v) { focus = v; press(['fc-all', 'fc-hl'], v ? 'fc-hl' : 'fc-all'); lastTick = 0; }
  function setTags(v) { showTags = v; press(['tg-on', 'tg-off'], v ? 'tg-on' : 'tg-off'); }
  function renderWatch() {
    const key = JSON.stringify(watch); if (key === watchKey) return; watchKey = key;
    wl.innerHTML = watch.length ? watch.map((w, i) => `<div class="w"><button class="wsel" data-i="${i}" title="${esc(w.title || '')}"><b>${esc(w.label)}</b> <span class="k">${esc(w.sub || '')}</span></button>${w.fixed ? '<span class="k fx">config</span>' : `<button class="wx" data-i="${i}" aria-label="Stop watching ${esc(w.label)}">×</button>`}</div>`).join('') : '<div class="k">None.</div>';
  }
  function openPop(v) {
    pop.hidden = !v; B('t-labels').setAttribute('aria-expanded', String(v)); B('t-labels').setAttribute('aria-pressed', String(v));
    if (v) { pop.style.bottom = (root.clientHeight - q('.bot').offsetTop + 8) + 'px'; noteEl.textContent = ''; renderWatch(); }
  }
  addForm.hidden = !o.watch?.canAdd;
  B('t-labels').onclick = () => { openHelp(false); openPop(pop.hidden); };
  B('tg-on').onclick = () => setTags(true); B('tg-off').onclick = () => setTags(false); B('pop-close').onclick = () => openPop(false);
  B('fc-all').onclick = () => setFocus(false); B('fc-hl').onclick = () => setFocus(true);
  for (const ev of ['keydown', 'keyup', 'keypress']) addInput.addEventListener(ev, e => e.stopPropagation());
  addForm.addEventListener('submit', e => {
    e.preventDefault(); const v = addInput.value.trim().toUpperCase().replace(/[^A-Z0-9-]/g, ''); if (!v || !o.watch?.canAdd) return;
    o.watch.onAdd(v); addInput.value = ''; noteEl.textContent = `Sent ${v}. It shows in this list when Flightradar24 finds the flight. Nothing happens if it is not found.`;
  });
  wl.addEventListener('click', e => {
    const x = e.target.closest('button.wx'), b = e.target.closest('button.wsel');
    if (x) { const w = watch[+x.dataset.i]; if (w && o.watch?.onRemove) { o.watch.onRemove(w.query); noteEl.textContent = `Removing ${w.label}.`; } return; }
    if (b) { const w = watch[+b.dataset.i]; if (w && w.id != null && traffic.has(w.id)) select(w.id); }
  });
  setTags(showTags); setFocus(focus);
  if (o.area) {
    q('.grp.area').hidden = false;
    for (const key of ['small', 'wide']) { const b = B('a-' + key); b.textContent = `${fmt(o.area[key] / UNIT[o.distUnit])} ${o.distUnit}`; b.setAttribute('aria-pressed', String(o.area.current === key)); b.title = `Terrain radius ${fmt(o.area[key] / 1000)} km`; b.onclick = () => { if (o.area.current !== key) o.area.onChange(key); }; }
  }
  controls.addEventListener('start', () => { controls.autoRotate = false; });
  canvas.addEventListener('wheel', e => { if (mode !== 'house') return; e.preventDefault(); camera.fov = Math.min(75, Math.max(6, camera.fov * (e.deltaY > 0 ? 1.1 : 0.9))); camera.updateProjectionMatrix(); }, { passive: false });

  let downAt = null;
  canvas.addEventListener('pointerdown', e => { downAt = [e.clientX, e.clientY]; if (!pop.hidden) openPop(false); });

  /* Help: a key that points at each control, so the bar needs no captions. */
  const HELP = [
    ['.tl .sub', 'Summary', 'Aircraft count, watched count, aircraft inside the first ring, ground height at home, vertical scale.'],
    ['.status', 'Status', 'Data source and time of the last position fix. Red means a problem; the text says what.'],
    ['.ticker', 'Ticker', 'Nearest aircraft: distance and direction from home, altitude, angle above the horizon. Tap one to select it.'],
    ['[aria-label="View"]', 'View', '<b>Orbit</b> turns slowly around home until you touch it. <b>From home</b> looks around from above your house. <b>Top</b> is a map view.'],
    ['[data-b="v-atc"]', 'ATC', 'Only in Top view. A flat radar-style plan view with airports and navaids. See "ATC view" below.'],
    ['[aria-label="Vertical scale"]', 'Vertical scale', '<b>×1</b> is true scale. The <b>middle</b> button is the auto scale: it stretches heights so low hills and high mountains look equally steep. Its value changes with the land in view. The <b>third</b> doubles it.'],
    ['[aria-label="Terrain style"]', 'Terrain style', 'Contour lines or a wireframe grid.'],
    ['.grp.area', 'Area', 'Small or large terrain square. Each device keeps its own choice.'],
    ['[data-b="t-labels"]', 'Traffic', 'Tags on or off, all aircraft or watched only, and the list of watched flights.'],
    ['[data-b="help"]', 'Help', 'This key.']];
  const AIR_KEY = `<h3>Aircraft</h3><ul>
        <li><code>BAW123</code><span>Callsign. Tap it, or the marker, for the data card.</span></li>
        <li><code>350↓ 420</code><span>Altitude in hundreds of feet, climbing ↑ or descending ↓, ground speed in knots.</span></li>
        <li><span>Lines</span><span>The vertical line drops to the ground point. The short line ahead is one minute of travel.</span></li></ul>`;
  const ATC_KEY = `<h3>ATC view</h3><ul>
        <li><span>Triangle</span><span>Aircraft, pointing along its track. Dots behind it are its last positions; the line ahead is one minute of travel.</span></li>
        <li><code>SKW6052</code><span>Data block: callsign, then altitude in feet and ground speed in knots, then route (from &gt; to).</span></li>
        <li><span style="color:#5aa9ff">Blue airport</span><span>Has a control tower. <code>CT 124.0</code> is the tower frequency.</span></li>
        <li><span style="color:#d86fd6">Magenta airport</span><span>No tower. The number is the CTAF or UNICOM frequency.</span></li>
        <li><span>Runways</span><span>Drawn to scale. A circle marks airports with runways up to 8,069 ft. A dot or ring marks an airport without runway data.</span></li>
        <li><span style="color:#5aa9ff">Hexagon</span><span>VOR, with ident and frequency. A dotted circle is an NDB.</span></li>
        <li><span>Not for navigation</span><span>Airport data from OurAirports. It can be out of date.</span></li></ul>`;
  const helpEl = q('.help'), marks = q('.help .marks'), keyEl = q('.help .key');
  let helpVis = [];
  function placeMarks() {
    const wr = root.getBoundingClientRect(); let html = '', lastTop = null;
    helpVis.forEach(([el], i) => {
      const r = el.getBoundingClientRect(), x = r.left - wr.left, y = r.top - wr.top, pad = 3;
      html += `<div class="box" style="left:${x - pad}px;top:${y - pad}px;width:${r.width + pad * 2}px;height:${r.height + pad * 2}px"></div>`;
      const top = y < 90; let nx = top ? Math.min(wr.width - 20, x + r.width + 6) : Math.max(2, x - 9); const ny = top ? y + r.height / 2 - 9 : Math.max(2, y - 9);
      if (top) { if (lastTop && Math.abs(ny - lastTop[1]) < 20 && Math.abs(nx - lastTop[0]) < 20) nx = lastTop[0] + 22; lastTop = [nx, ny]; }
      html += `<div class="n" style="left:${nx}px;top:${ny}px">${i + 1}</div>`;
    });
    marks.innerHTML = html;
  }
  function openHelp(v) {
    if (v) {
      openPop(false);
      helpVis = HELP.map(([sel, t, d]) => [q(sel), t, d]).filter(([el]) => el && !el.closest('[hidden]') && el.getClientRects().length && el.offsetWidth);
      keyEl.innerHTML = `<header><h2>What's what</h2><button data-b="help-close">Close</button></header>
        <ol>${helpVis.map(([, t, d], i) => `<li><i>${i + 1}</i><span><b>${t}.</b> ${d}</span></li>`).join('')}</ol>
        <h3>Settings</h3><p style="margin:0">Range rings, distance units, area sizes, place labels and the title are card settings. Edit the dashboard, open this card and change its YAML. <a href="https://github.com/Eastyuk/airspace-3d-card#configuration" target="_blank" rel="noopener">All options</a></p>
        ${atc ? ATC_KEY + AIR_KEY : AIR_KEY + ATC_KEY}
        <h3>Move the view</h3><ul>
        <li><span>Drag</span><span>Turn the view.</span></li>
        <li><span>Wheel / pinch</span><span>Zoom.</span></li>
        <li><span>Right drag / 2 fingers</span><span>Move the view sideways.</span></li></ul>
`;
      keyEl.querySelector('[data-b="help-close"]').onclick = () => openHelp(false);
    }
    helpEl.hidden = !v; B('help').setAttribute('aria-pressed', String(v)); B('help').setAttribute('aria-expanded', String(v));
    if (v) placeMarks(); else marks.innerHTML = '';
  }
  B('help').onclick = () => openHelp(helpEl.hidden);
  helpEl.addEventListener('pointerdown', e => { if (!keyEl.contains(e.target)) openHelp(false); });
  root.addEventListener('keydown', e => { if (e.key === 'Escape' && !helpEl.hidden) openHelp(false); });
  canvas.addEventListener('pointerup', e => {
    if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 6) return;
    const rc = canvas.getBoundingClientRect(), mx = e.clientX - rc.left, my = e.clientY - rc.top;
    let best = null, bd = 26; const vv = new THREE.Vector3(), w = rc.width, h = rc.height;
    for (const a of traffic.values()) { if (!a.vis) continue; vv.copy(a.vis).project(camera); if (vv.z > 1) continue; const d = Math.hypot((vv.x + 1) / 2 * w - mx, (1 - vv.y) / 2 * h - my); if (d < bd) { bd = d; best = a.id; } }
    select(best);
  });

  /* Frame loop */
  const tmp = new THREE.Vector3();
  let W = 1, H = 1;
  function project(x, y, z) { tmp.set(x, y, z).project(camera); return { sx: (tmp.x + 1) / 2 * W, sy: (1 - tmp.y) / 2 * H, ok: tmp.z < 1 && Math.abs(tmp.x) < 1.2 && Math.abs(tmp.y) < 1.2 }; }
  function place(el, x, y, z) { const p = project(x, y, z); if (!p.ok) { el.style.display = 'none'; return; } el.style.display = ''; el.style.transform = `translate(${p.sx.toFixed(1)}px, ${p.sy.toFixed(1)}px) ` + (el.classList.contains('lbl') ? (models && !atc ? modelOffset : 'translate(10px,-50%)') : 'translate(-50%,-110%)'); }
  function maskedByTerrain(px, py, pz) {
    const c = camera.position, m = 48;
    for (let i = 1; i < m; i++) { const t = i / m, x = c.x + (px - c.x) * t, y = c.y + (py - c.y) * t, z = c.z + (pz - c.z) * t; if (groundM(x, z) * EXAG > y + 5) return true; }
    return false;
  }
  function resize() {
    W = Math.max(1, canvas.clientWidth); H = Math.max(1, canvas.clientHeight);
    renderer.setSize(W, H, false); camera.aspect = W / H; camera.updateProjectionMatrix();
    lineMats.forEach(m => m.resolution.set(W, H)); glowMats.forEach(m => m.resolution.set(W, H));
    root.classList.toggle('narrow', W < 640);
    if (helpEl && !helpEl.hidden) placeMarks();
  }
  const sub = q('.sub');
  const R0 = RINGS[0];
  let lastSub = 0, lastMask = 0, lastHist = 0, lastCard = 0, raf = 0, lastHl = 0;

  function frame() {
    const now = Date.now(), tnow = performance.now();
    if (source === 'demo') recycleDemo(now);
    let i = 0, vi = 0, inner = 0, selA = null, nHl = 0, hlN = 0, hlVi = 0;
    const doMask = tnow - lastMask > 250; if (doMask) lastMask = tnow;
    const doHist = tnow - lastHist > 5000; if (doHist) lastHist = tnow;
    const doTick = tnow - lastTick > 1000, near = []; if (doTick) lastTick = tnow;
    const focusOn = focus && lastHl > 0;   // with nothing watched, show everything
    const atcList = atc ? [] : null;
    for (const a of traffic.values()) {
      if (i >= MAXA) break;
      const s = stateNow(a, now);
      const gy = groundM(s.x, s.z) * EXAG, y = a.onGround ? gy + 20 : Math.max(gy + 20, s.altFt * FT * EXAG);
      let p = new THREE.Vector3(s.x, y, s.z);
      if (a.blendFrom) { const k = Math.min(1, (tnow - a.blendStart) / 1500); p = a.blendFrom.clone().lerp(p, k); if (k >= 1) a.blendFrom = null; }
      a.vis = p;
      const sel = a.id === selectedId, stale = !a.demo && s.dt >= 90;
      const hd = Math.hypot(s.x, s.z);
      if (R0 && hd <= R0.r) inner++;
      if (a.hl) { if (nHl < MAXHL) haloPos.set([p.x, p.y, p.z], nHl * 3); nHl++; }
      if (focusOn && !a.hl && !sel) { a.vis = null; a.el.style.display = 'none'; continue; }   // watched-only view
      if (doTick && (!a.onGround || a.hl)) near.push([hd, a, s]);
      ptsPos.set([p.x, p.y, p.z], i * 3);
      const c = sel ? C_WHITE : a.hl ? C_HL : stale ? C_DIM : C_AMBER; ptsCol.set([c.r, c.g, c.b], i * 3);
      const r = a.trk * Math.PI / 180, lead = a.gs * KT * 60;
      if (models && !atc) {
        const depth = -depthProbe.copy(p).applyMatrix4(camera.matrixWorldInverse).z;
        if (depth > camera.near) {
          const pixels = (sel ? 43 : 33) * modelScale;
          models.add(a.kind, p, r, c, pixels * 2 * depth / (camera.projectionMatrix.elements[5] * H), tnow);
        }
      }
      const segs = [[p.x, p.y, p.z, p.x, gy, p.z, a.hl ? C_HL_DROP : C_DROP], [p.x, p.y, p.z, p.x + Math.sin(r) * lead, p.y + (a.onGround ? 0 : a.vs * FT * EXAG), p.z - Math.cos(r) * lead, sel ? C_WHITE : a.hl ? C_HL : C_AMBER]];
      for (const [x1, y1, z1, x2, y2, z2, cc] of segs) { vecPos.set([x1, y1, z1, x2, y2, z2], vi * 3); vecCol.set([cc.r, cc.g, cc.b, cc.r, cc.g, cc.b], vi * 3); vi += 2; }
      if (doHist && a.demo) { a.hist.push({ x: s.x, z: s.z, altFt: s.altFt, g: a.onGround }); if (a.hist.length > 360) a.hist.shift(); }
      if (sel) selA = { a, s, p, r, lead };
      if (atcList) atcList.push({ a, s, r, lead, sel, stale });
      if (a.hl && doTick && hlN < MAXHL) {
        let px = null;
        const pts3 = a.hist.slice(-(HLN - 1)).map(t => { const gq = groundM(t.x, t.z) * EXAG; return [t.x, t.g ? gq + 20 : Math.max(gq + 20, t.altFt * FT * EXAG), t.z]; }); pts3.push([p.x, p.y, p.z]);
        for (const q3 of pts3) { if (px) { hlPos.set([px[0], px[1], px[2], q3[0], q3[1], q3[2]], hlVi * 3); hlVi += 2; } px = q3; }
        hlN++;
      }
      if ((showTags && !a.onGround) || sel || a.hl) {
        const alt = a.onGround ? 'GND' : String(Math.round(s.altFt / 100)).padStart(3, '0');
        const arrow = a.vs > 300 ? '↑' : a.vs < -300 ? '↓' : ' ';
        const f = a.raw || {}, rt = atc ? [f.airport_origin_code_iata, f.airport_destination_code_iata].filter(Boolean).join(' > ') : '';
        const altA = a.onGround ? 'GND' : `${fmt(Math.round(s.altFt / 100) * 100)} ft`;
        const txt = atc ? `A|${a.cs}|${altA}|${Math.round(a.gs)}|${rt}` : `${a.cs}|${alt}${arrow} ${Math.round(a.gs)}`;
        if (a.el.dataset.t !== txt) { a.el.dataset.t = txt; a.el.innerHTML = atc ? `${esc(a.cs)}<br><span class="alt">${altA} ${Math.round(a.gs)} kt</span>${rt ? `<br><span class="rt">${esc(rt)}</span>` : ''}` : `${esc(a.cs)}<br><span class="alt">${alt}${arrow} ${Math.round(a.gs)}</span>`; a.el.setAttribute('aria-label', `${a.cs}, ${Math.round(s.altFt)} feet, ${Math.round(a.gs)} knots`); }
        a.el.classList.toggle('sel', sel); a.el.classList.toggle('stale', stale); a.el.classList.toggle('hl', a.hl);
        if (doMask) a.el.classList.toggle('masked', !atc && maskedByTerrain(p.x, p.y, p.z));
        place(a.el, p.x, p.y, p.z);
      } else a.el.style.display = 'none';
      i++;
    }
    if (doTick) { if (TICK > 0) renderTicker(near); hlGeo.setDrawRange(0, hlVi); hlGeo.attributes.position.needsUpdate = true; lastHl = nHl; }
    haloGeo.setDrawRange(0, Math.min(nHl, MAXHL)); haloGeo.attributes.position.needsUpdate = true;
    if (nHl) { const ph = prefersReduced ? 0.4 : (tnow % 1700) / 1700; haloMat.size = 18 + 24 * ph; haloMat.opacity = prefersReduced ? 0.7 : 0.9 * Math.pow(1 - ph, 1.4); }
    models?.finish();
    ptsGeo.setDrawRange(0, i); ptsGeo.attributes.position.needsUpdate = true; ptsGeo.attributes.color.needsUpdate = true;
    vecGeo.setDrawRange(0, vi); vecGeo.attributes.position.needsUpdate = true; vecGeo.attributes.color.needsUpdate = true;
    if (selA) {
      const { a, s, p, r, lead } = selA;
      const pulse = prefersReduced ? 1 : 0.5 + 0.5 * Math.sin(tnow / 1000 * Math.PI * 2 * 1.1);
      selPtGeo.attributes.position.array.set([p.x, p.y, p.z]); selPtGeo.attributes.position.needsUpdate = true;
      selPtMat.size = prefersReduced ? 34 : 28 + 12 * pulse; selPtMat.opacity = prefersReduced ? 1 : 0.45 + 0.55 * pulse; selPt.visible = true;
      const key = a.id + '|' + a.t0 + '|' + EXAG;
      if (key !== selTrackKey || tnow - selTrackAt > 2000) {
        selTrackKey = key; selTrackAt = tnow;
        const hist = a.trail.filter(t => Math.hypot(t.x, t.z) < HALF * 3).slice(-80);
        setLine(selTrack, drape([...hist, { x: s.x, z: s.z }]));
        const air = []; let ci = 0;
        for (const t of a.hist) { const gq = groundM(t.x, t.z) * EXAG, yy = t.g ? gq + 20 : Math.max(gq + 20, t.altFt * FT * EXAG); air.push(t.x, yy, t.z); curtPos.set([t.x, yy, t.z, t.x, gq + 50, t.z], ci * 3); ci += 2; }
        air.push(p.x, p.y, p.z); setLine(selAir, air);
        curtGeo.setDrawRange(0, ci); curtGeo.attributes.position.needsUpdate = true; curtain.visible = ci > 0;
      }
      setLine(selLead, [p.x, p.y, p.z, p.x + Math.sin(r) * lead, p.y + (a.onGround ? 0 : a.vs * FT * EXAG), p.z - Math.cos(r) * lead]);
    } else if (selPt.visible) { selPt.visible = selTrack.visible = selAir.visible = selLead.visible = curtain.visible = false; selTrackKey = ''; }

    PLACES.forEach((p, k) => place(placeEls[k], p.x, groundM(p.x, p.z) * EXAG + 120, p.z));
    place(homeEl, 0, homeY() + 620 * HS, 0);
    RINGS.forEach((R, k) => place(ringEls[k], 0, groundM(0, -R.r) * EXAG + 60, -R.r));

    const dist = camera.position.distanceTo(controls.target);
    if (mode === 'house') { scene.fog.near = HALF * 0.5; scene.fog.far = HALF * 3; }
    else { scene.fog.near = dist * 0.7; scene.fog.far = dist * 2.6 + HALF; }
    if (tnow - lastSub > 1000) { lastSub = tnow; sub.textContent = `${traffic.size} aircraft${lastHl ? ` · ${lastHl} watched${focusOn ? ' only shown' : ''}` : ''}${R0 ? ` · ${inner} within ${R0.t.toLowerCase()}` : ''} · home ${fmt(HOME_ELEV / FT)} ft · ${mode === 'house' ? `eye +${fmt(EYE_M / FT)} ft · scroll to zoom` : atc ? 'ATC plan view' : 'vert ×' + fmt(EXAG, EXAG % 1 ? 1 : 0)}`; }
    if (tnow - lastCard > 1000) { lastCard = tnow; renderCard(false); }
    controls.update();
    if (atc) drawAtc(atcList, tnow); else renderer.render(scene, camera);
  }

  /* ATC drawing. The top camera looks straight down, so the ground plane maps to the screen by an affine transform. */
  const atcCv = q('.atc'), atcG = atcCv.getContext('2d'), atcBg = document.createElement('canvas'), atcBgG = atcBg.getContext('2d');
  const hexOf = c => '#' + new THREE.Color(c).getHexString();
  const RING_CSS = RINGS.map(R => hexOf(R.c)), HL_CSS = '#' + C_HL.getHexString();
  let T = null;
  function atcTransform() {
    const o0 = project(0, 0, 0), ox = project(1000, 0, 0), oz = project(0, 0, 1000);
    const ax = (ox.sx - o0.sx) / 1000, ay = (ox.sy - o0.sy) / 1000, bx = (oz.sx - o0.sx) / 1000, by = (oz.sy - o0.sy) / 1000;
    return { f: (x, z) => [o0.sx + ax * x + bx * z, o0.sy + ay * x + by * z], k: Math.hypot(ax, ay), cx: o0.sx, cy: o0.sy };
  }
  function drawAtcBg(dpr) {
    const g = atcBgG; atcBg.width = atcCv.width; atcBg.height = atcCv.height;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = '#071012'; g.fillRect(0, 0, W, H);
    const f = T.f;
    g.lineWidth = 1; g.strokeStyle = 'rgba(39,149,138,.32)'; g.beginPath();
    for (let k = 0; k < cLev.length; k += 2) if (cIdx[k] && cLev[k] !== 2) { const [x1, y1] = f(cPos[k * 3], cPos[k * 3 + 2]), [x2, y2] = f(cPos[k * 3 + 3], cPos[k * 3 + 5]); g.moveTo(x1, y1); g.lineTo(x2, y2); }
    g.stroke();
    g.lineWidth = 1.3; g.strokeStyle = 'rgba(110,190,255,.85)'; g.beginPath();
    for (let k = 0; k < cLev.length; k += 2) if (cLev[k] === 2) { const [x1, y1] = f(cPos[k * 3], cPos[k * 3 + 2]), [x2, y2] = f(cPos[k * 3 + 3], cPos[k * 3 + 5]); g.moveTo(x1, y1); g.lineTo(x2, y2); }
    g.stroke();
    RINGS.forEach((R, i) => { g.strokeStyle = RING_CSS[i]; g.globalAlpha = 0.7; g.lineWidth = 1; g.beginPath(); g.arc(T.cx, T.cy, R.r * T.k, 0, Math.PI * 2); g.stroke(); });
    g.globalAlpha = 1;
    const RO = RINGS.length ? RINGS[RINGS.length - 1].r * T.k : Math.min(W, H) * 0.4;
    g.strokeStyle = 'rgba(95,227,207,.55)'; g.lineWidth = 1; g.beginPath();
    for (let d = 0; d < 360; d += 10) { const t = d * D2R, l = d % 30 ? 6 : 12, sx = Math.sin(t), sy = -Math.cos(t); g.moveTo(T.cx + sx * RO, T.cy + sy * RO); g.lineTo(T.cx + sx * (RO + l), T.cy + sy * (RO + l)); }
    g.stroke();
    g.fillStyle = 'rgba(191,238,230,.85)'; g.font = '600 12px ' + getComputedStyle(root).getPropertyValue('--a3d-font-data'); g.textAlign = 'center'; g.textBaseline = 'middle';
    [['N', 0], ['E', 90], ['S', 180], ['W', 270]].forEach(([t, d]) => { const r = RO + (d ? 22 : 38); g.fillText(t, T.cx + Math.sin(d * D2R) * r, T.cy - Math.cos(d * D2R) * r); });
    drawAirports(g, f);
    g.strokeStyle = 'rgba(191,238,230,.7)'; g.lineWidth = 1; g.beginPath();
    PLACES.forEach(p => { const [x, y] = f(p.x, p.z); g.moveTo(x - 4, y); g.lineTo(x + 4, y); g.moveTo(x, y - 4); g.lineTo(x, y + 4); });
    g.stroke();
    g.strokeStyle = '#eafff9'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(T.cx, T.cy - 7); g.lineTo(T.cx + 7, T.cy); g.lineTo(T.cx, T.cy + 7); g.lineTo(T.cx - 7, T.cy); g.closePath(); g.stroke();
  }
  /* Sectional style: blue with a tower, magenta without. Runways to scale; a circle round airports with runways up to 8,069 ft. */
  function drawAirports(g, f) {
    const k = T.k, km = k * 1000, font = getComputedStyle(root).getPropertyValue('--a3d-font-data');
    g.textAlign = 'left'; g.textBaseline = 'top';
    for (const n of NAVS) {
      const [x, y] = f(n.x, n.z); if (x < -20 || y < -20 || x > W + 20 || y > H + 20) continue;
      g.strokeStyle = 'rgba(90,169,255,.9)'; g.lineWidth = 1.2; g.beginPath();
      if (n.type.startsWith('NDB')) { g.setLineDash([1.5, 2]); g.arc(x, y, 6, 0, Math.PI * 2); g.stroke(); g.setLineDash([]); }
      else { for (let i = 0; i <= 6; i++) { const t = i * Math.PI / 3; i ? g.lineTo(x + 6 * Math.cos(t), y + 6 * Math.sin(t)) : g.moveTo(x + 6, y); } g.stroke(); g.beginPath(); g.arc(x, y, 1.2, 0, Math.PI * 2); g.stroke(); }
      if (km > 6) { g.fillStyle = 'rgba(90,169,255,.9)'; g.font = '10px ' + font; g.fillText(n.id + (km > 14 && n.fq ? ' ' + n.fq : ''), x + 8, y - 4); }
    }
    for (const a of APTS) {
      const major = a.type === 'L' || a.type === 'M';
      if (!major && km < 3) continue;
      const [x, y] = f(a.x, a.z); if (x < -40 || y < -40 || x > W + 40 || y > H + 40) continue;
      const col = a.twr ? '#5aa9ff' : '#d86fd6'; g.strokeStyle = col; g.fillStyle = col;
      const rpx = a.max * FT * k / 2; let r = 4.5;
      if (a.rws.length && rpx > 5) {
        g.lineWidth = Math.max(2, Math.min(5, 45 * k)); g.lineCap = 'butt'; g.beginPath();
        for (const w of a.rws) { const [x1, y1] = f(w.p1.x, w.p1.z), [x2, y2] = f(w.p2.x, w.p2.z); g.moveTo(x1, y1); g.lineTo(x2, y2); }
        g.stroke();
        if (a.max <= 8069) { r = rpx + 4; g.lineWidth = 1.4; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke(); } else r = rpx;
      } else { g.lineWidth = 1.5; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); a.rws.some(w => w.hard) ? g.fill() : g.stroke(); }
      if (major || km > 8) {
        g.font = (major ? '600 11px ' : '10px ') + font;
        g.fillText(a.id, x + r * 0.75 + 3, y + r * 0.75);
        if (a.fq && (major ? km > 5 : km > 14)) { g.font = '10px ' + font; g.fillText((a.twr ? 'CT ' : '') + a.fq, x + r * 0.75 + 3, y + r * 0.75 + 12); }
      }
    }
  }
  function drawAtc(list, tnow) {
    const dpr = Math.min(devicePixelRatio, 2), cw = Math.round(W * dpr), ch = Math.round(H * dpr);
    if (atcCv.width !== cw || atcCv.height !== ch) { atcCv.width = cw; atcCv.height = ch; atcKey = ''; }
    T = atcTransform();
    const key = [T.cx, T.cy, T.k * 1e4].map(Math.round).join('|') + '|' + cw + 'x' + ch;
    if (key !== atcKey) { atcKey = key; drawAtcBg(dpr); }
    const g = atcG; g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(atcBg, 0, 0); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const ph = prefersReduced ? 0.4 : (tnow % 1700) / 1700;
    for (const { a, s, r, lead, sel, stale } of list) {
      const col = sel ? '#eafff9' : a.hl ? HL_CSS : stale ? '#7a6a4f' : '#ffb547';
      const [x, y] = T.f(s.x, s.z);
      if (x < -50 || y < -50 || x > W + 50 || y > H + 50) continue;
      g.fillStyle = col;
      const hs = a.hist.slice(-8); hs.forEach((h, i) => { const [hx, hy] = T.f(h.x, h.z); g.globalAlpha = 0.25 + 0.6 * (i + 1) / hs.length; g.fillRect(hx - 1.2, hy - 1.2, 2.4, 2.4); });
      g.globalAlpha = 1;
      if (sel && a.trail?.length) { g.strokeStyle = 'rgba(234,255,249,.45)'; g.lineWidth = 1; g.beginPath(); a.trail.slice(-80).forEach((t, i) => { const [tx, ty] = T.f(t.x, t.z); i ? g.lineTo(tx, ty) : g.moveTo(tx, ty); }); g.lineTo(x, y); g.stroke(); }
      const [lx, ly] = T.f(s.x + Math.sin(r) * lead, s.z - Math.cos(r) * lead);
      g.strokeStyle = col; g.lineWidth = 1.2; g.beginPath(); g.moveTo(x, y); g.lineTo(lx, ly); g.stroke();
      const [fx, fy] = T.f(s.x + Math.sin(r) * 1000, s.z - Math.cos(r) * 1000), ang = Math.atan2(fy - y, fx - x);
      g.save(); g.translate(x, y); g.rotate(ang); g.lineWidth = 1.6; g.beginPath(); g.moveTo(7, 0); g.lineTo(-5, -5); g.lineTo(-5, 5); g.closePath(); g.stroke(); g.restore();
      if (a.hl) { g.strokeStyle = HL_CSS; g.globalAlpha = prefersReduced ? 0.7 : 0.9 * Math.pow(1 - ph, 1.4); g.beginPath(); g.arc(x, y, 9 + 12 * ph, 0, Math.PI * 2); g.stroke(); g.globalAlpha = 1; }
      if (sel) { g.strokeStyle = '#eafff9'; g.lineWidth = 1; g.strokeRect(x - 10, y - 10, 20, 20); }
    }
  }
  function loop() { frame(); raf = requestAnimationFrame(loop); }

  resize(); setTerrainStyle(o.terrainStyle); const xl = v => '×' + fmt(v, v % 1 ? 1 : 0);
  B('xa').textContent = xl(V_OF.xa); B('x2a').textContent = xl(V_OF.x2a);
  B('xa').title = `Auto: ${xl(V_OF.xa)} for the land in view`; B('x2a').title = `Twice auto: ${xl(V_OF.x2a)}`;
  press(['x1', 'xa', 'x2a'], vmode); setMode(o.view, o.rotate); if (o.atc && o.view === 'top') setAtc(true);

  return {
    live, startDemo, setStatus, resize, frame,
    get source() { return source; },
    setWatch(list) { watch = Array.isArray(list) ? list : []; if (!pop.hidden) renderWatch(); else watchKey = null; },
    getState() { return { view: mode, vmode: atc ? atcPrev : vmode, atc, exaggeration: EXAG, terrainStyle: tStyle, showTags, focus, selectId: selectedId, rotating: controls.autoRotate }; },
    start() { if (!raf) { resize(); raf = requestAnimationFrame(loop); } },
    stop() { if (raf) cancelAnimationFrame(raf); raf = 0; },
    dispose() { this.stop(); controls.dispose(); renderer.dispose(); renderer.forceContextLoss?.(); scene.traverse(x => { x.geometry?.dispose?.(); x.material?.dispose?.(); }); },
    info: { homeElev: HOME_ELEV, maxElev: MAX_E, minElev: MIN_E, n: N, contourFt: CI_FT, indexEvery: IDXN, exag: EXAG, autoExag: AUTO_E, segs: cLev.length / 2 }
  };
}
