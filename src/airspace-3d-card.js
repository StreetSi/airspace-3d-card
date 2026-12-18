import { createScene, setNumberFormat, HTML, CSS } from './scene.js';
const DEFAULT_AIRPORTS_URL = 'https://cdn.jsdelivr.net/gh/Eastyuk/airspace-3d-card@data/airports/{tile}.json';
import { loadDEM, flatDEM, DEFAULT_TERRAIN_URL } from './terrain.js';

const VERSION = '0.2.0';
const UNIT = { mi: 1609.344, km: 1000, nm: 1852 };
const AREA_KEY = 'airspace-3d-card.area';
const NORM = s => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const entOpt = v => v === false ? false : (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const RING_STYLE = [{ c: '#ffb547', o: 0.55 }, { c: '#5fe3cf', o: 0.35 }, { c: '#5fe3cf', o: 0.28 }];

class Airspace3DCard extends HTMLElement {
  static getStubConfig() { return { entity: 'sensor.flightradar24_current_in_area' }; }
  static getConfigElement() { return undefined; }

  setConfig(c) {
    if (!c) throw new Error('Invalid configuration');
    const unit = c.ring_unit || 'mi';
    if (!UNIT[unit]) throw new Error('ring_unit must be mi, km or nm');
    const cfg = {
      entity: c.entity || 'sensor.flightradar24_current_in_area',
      title: c.title ?? 'Airspace',
      latitude: c.latitude, longitude: c.longitude,
      radius_km: Math.min(80, Math.max(5, +c.radius_km || 24)),
      radius_wide_km: c.radius_wide_km === false || c.radius_wide_km === 0 ? 0 : Math.min(80, Math.max(5, +c.radius_wide_km || 40)),
      grid_m: Math.min(1000, Math.max(50, +c.grid_m || 200)),
      height: c.height,
      rings: Array.isArray(c.rings) ? c.rings.map(Number).filter(x => x > 0) : [3, 5, 10],
      ring_unit: unit,
      places: Array.isArray(c.places) ? c.places.filter(p => p && p.name && isFinite(+p.lat) && isFinite(+p.lon)) : [],
      home_label: c.home_label ?? 'Home',
      exaggeration: +c.exaggeration >= 1 && +c.exaggeration <= 20 ? +c.exaggeration : 0,
      terrain_style: c.terrain_style === 'grid' ? 'grid' : 'contour',
      view: ['orbit', 'top', 'house'].includes(c.view) ? c.view : 'orbit',
      auto_rotate: c.auto_rotate !== false,
      eye_height_ft: +c.eye_height_ft || 400,
      contour_interval_ft: +c.contour_interval_ft || 0,
      contour_index_every: Math.max(0, +c.contour_index_every || 0),
      terrain_url: c.terrain_url || DEFAULT_TERRAIN_URL,
      terrain_zoom: +c.terrain_zoom || undefined,
      ticker: c.ticker === false ? 0 : Math.min(20, Math.max(0, c.ticker === undefined || c.ticker === true ? 5 : +c.ticker || 0)),
      highlight: (Array.isArray(c.highlight) ? c.highlight : typeof c.highlight === 'string' || typeof c.highlight === 'number' ? String(c.highlight).split(',') : []).map(NORM).filter(Boolean).slice(0, 50),
      highlight_color: typeof c.highlight_color === 'string' && /^(#[0-9a-fA-F]{3,8}|[a-zA-Z]{3,20})$/.test(c.highlight_color.trim()) ? c.highlight_color.trim() : '',
      highlight_entity: entOpt(c.highlight_entity), track_entity: entOpt(c.track_entity), untrack_entity: entOpt(c.untrack_entity),
      airports: c.airports !== false,
      airports_url: typeof c.airports_url === 'string' && c.airports_url.includes('{tile}') ? c.airports_url : DEFAULT_AIRPORTS_URL,
      aircraft_models: c.aircraft_models === true,
      model_scale: Number.isFinite(c.model_scale) ? Math.min(2, Math.max(0.5, c.model_scale)) : 1,
      animate_rotors: c.animate_rotors !== false,
      demo: !!c.demo
    };
    const old = this._cfg; this._cfg = cfg;
    if (old && JSON.stringify(old) !== JSON.stringify(cfg)) this._rebuild();
    else this._applyHeight();
  }

  set hass(h) {
    this._hass = h;
    if (this._sc) return this._feed();
    if (this._building) return;
    const k = `${h?.config?.latitude},${h?.config?.longitude}`;
    if (this._failed && this._failed === k) return;
    this._build();
  }
  get hass() { return this._hass; }
  set isPanel(v) { this._panel = !!v; this._applyHeight(); }
  set layout(v) { if (v === 'panel') this._panel = true; this._grid = v === 'grid'; this.toggleAttribute('grid', this._grid); this._applyHeight(); }

  getCardSize() { return 8; }
  getGridOptions() { return { columns: 'full', rows: 8, min_rows: 5 }; }

  connectedCallback() {
    if (!this.shadowRoot) {
      this.attachShadow({ mode: 'open' }).innerHTML = `<style>${CSS}</style><ha-card class="wrap">${HTML}</ha-card>`;
      this._wrap = this.shadowRoot.querySelector('.wrap');
    }
    this._applyHeight();
    this._ro ||= new ResizeObserver(() => this._sc?.resize());
    this._ro.observe(this._wrap);
    this._io ||= new IntersectionObserver(es => { this._visible = es.some(e => e.isIntersecting); this._run(); });
    this._io.observe(this);
    this._vis ||= () => this._run();
    document.addEventListener('visibilitychange', this._vis);
    this._connected = true; clearTimeout(this._kill);
    for (let n = this; n; n = n.parentNode || n.host) if (n.localName === 'hui-panel-view') { this._panel = true; break; }
    this._applyHeight();
    if (this._hass && !this._sc && !this._building) this._build();
    this._run();
  }
  disconnectedCallback() {
    this._connected = false;
    this._ro?.disconnect(); this._io?.disconnect();
    document.removeEventListener('visibilitychange', this._vis);
    this._sc?.stop();
    this._kill = setTimeout(() => { if (!this._connected) this._teardown(); }, 3000);
  }
  _teardown() { this._failed = null; this._gen = (this._gen || 0) + 1; this._sc?.dispose(); this._sc = null; this._building = false; this._stamp = ''; }

  /* Watch list entities. Defaults follow the Flightradar24 integration's names, taken from the main sensor. */
  _ents() {
    const c = this._cfg, S = this._hass?.states || {}, m = /^sensor\.(.+)_current_in_area$/.exec(c.entity), p = m ? m[1] : null;
    const pick = (v, def) => v === false ? null : v ? v : (def && S[def] ? def : null);
    return { hl: pick(c.highlight_entity, p && `sensor.${p}_additional_tracked`), add: pick(c.track_entity, p && `text.${p}_add_to_track`), del: pick(c.untrack_entity, p && `text.${p}_remove_from_track`) };
  }
  _setText(entity_id, value) { try { return this._hass.callService('text', 'set_value', { entity_id, value }); } catch (e) { console.warn('airspace-3d-card:', e); } }

  _hasArea() { const c = this._cfg; return !!c && c.radius_wide_km > c.radius_km; }
  _area() {
    if (!this._hasArea()) return 'small';
    let v = null; try { v = localStorage.getItem(AREA_KEY); } catch { }
    if (v === 'small' || v === 'wide') return v;
    return window.innerWidth >= 800 ? 'wide' : 'small';
  }
  _setArea(v) {
    try { localStorage.setItem(AREA_KEY, v); } catch { }
    this._keep = this._sc?.getState?.() || null;
    this._rebuild();
  }

  _run() { if (!this._sc || window.__A3D_TEST) return; (this._connected && this._visible !== false && !document.hidden) ? this._sc.start() : this._sc.stop(); }

  _applyHeight() {
    if (!this._wrap || !this._cfg) return;
    const h = this._cfg.height || (this._grid ? '100%' : this._panel ? 'calc(100vh - var(--header-height, 56px) - env(safe-area-inset-top, 0px))' : '');
    if (h) this._wrap.style.setProperty('--a3d-height', h); else this._wrap.style.removeProperty('--a3d-height');
    this._wrap.classList.toggle('panel', !!this._panel);
  }

  _status(s, t) { const el = this.shadowRoot?.querySelector('.status'); if (!el) return; el.dataset.state = s; el.querySelector('.status-text').textContent = t; }

  async _build() {
    if (!this._cfg || !this._hass || !this.shadowRoot) return;
    this._building = true;
    const c = this._cfg, gen = (this._gen = (this._gen || 0) + 1);
    const hc = this._hass.config || {}, hk = `${hc.latitude},${hc.longitude}`;
    const own = c.latitude !== undefined && c.longitude !== undefined && c.latitude !== null && c.longitude !== null && isFinite(+c.latitude) && isFinite(+c.longitude);
    const lat0 = own ? +c.latitude : +hc.latitude, lon0 = own ? +c.longitude : +hc.longitude;
    this._wrap.innerHTML = HTML;
    this.shadowRoot.querySelector('h1').textContent = c.title;
    const unset = !own && (hc.latitude === undefined || hc.latitude === null || hc.longitude === undefined || hc.longitude === null || (lat0 === 0 && lon0 === 0));
    if (unset || !isFinite(lat0) || !isFinite(lon0) || Math.abs(lat0) > 85 || Math.abs(lon0) > 180) {
      this._status('error', unset ? 'Home location is not set in Home Assistant. Set it in Settings > System > General, or add latitude and longitude to the card.' : 'Location is not valid. Check latitude and longitude in the card.');
      this._failed = hk; this._building = false; return;
    }
    this._failed = null;
    const area = this._area(), half = (area === 'wide' ? c.radius_wide_km : c.radius_km) * 1000;
    const keep = this._keep || {}; this._keep = null;
    let t, note = '';
    this._status('wait', 'Loading terrain');
    try {
      t = await loadDEM({ lat0, lon0, half, step: c.grid_m, url: c.terrain_url, zoom: c.terrain_zoom, onProgress: (d, n) => this._status('wait', `Loading terrain ${d}/${n}`) });
    } catch (e) {
      t = flatDEM(half, c.grid_m); note = 'Terrain download failed (' + (e.message || e) + ') · flat terrain';
    }
    if (gen !== this._gen) return;
    const UM = UNIT[c.ring_unit];
    const rings = c.rings.slice(0, 6).map((r, k) => ({ r: r * UM, t: `${r} ${c.ring_unit.toUpperCase()}`, ...RING_STYLE[Math.min(k, 2)] }));
    try {
      setNumberFormat(this._hass?.locale);
      this._sc = createScene(this._wrap, {
        ...t, lat0, lon0, title: c.title, rings, places: c.places, homeLabel: c.home_label, exaggeration: c.exaggeration, vmode: keep.vmode,
        terrainStyle: keep.terrainStyle || c.terrain_style, view: keep.view || c.view, autoRotate: c.auto_rotate, rotate: keep.rotating, eyeHeightM: c.eye_height_ft * 0.3048,
        aircraft_models: c.aircraft_models, model_scale: c.model_scale, animate_rotors: c.animate_rotors,
        showTags: keep.showTags, focus: keep.focus, atc: keep.atc, airportsUrl: c.airports ? c.airports_url : null, selectId: keep.selectId, viewHalf: c.radius_km * 1000,
        area: this._hasArea() ? { small: c.radius_km * 1000, wide: c.radius_wide_km * 1000, current: area, onChange: v => this._setArea(v) } : null,
        contourIntervalFt: c.contour_interval_ft, contourIndexEvery: c.contour_index_every, distUnit: c.ring_unit, ticker: c.ticker, highlightColor: c.highlight_color,
        watch: { canAdd: !c.demo && !!this._ents().add, onAdd: v => { const E = this._ents(); if (E.add) this._setText(E.add, v); }, onRemove: v => { const E = this._ents(); if (E.del && v) this._setText(E.del, v); } },
        preserve: !!window.__A3D_TEST
      });
    } catch (e) {
      this._status('error', 'WebGL failed: ' + (e.message || e)); this._failed = hk; this._building = false; return;
    }
    this._building = false; this._stamp = '';
    this._note = note;
    const cr = this.shadowRoot.querySelector('.credit:not(.ap)'); if (cr) cr.hidden = !!t.flat || c.terrain_url !== DEFAULT_TERRAIN_URL;
    this._feed();
    this._run();
  }

  _rebuild() { this._teardown(); if (this._hass && this.shadowRoot) this._build(); }

  _feed() {
    const sc = this._sc; if (!sc) return;
    const c = this._cfg;
    if (c.demo) { if (sc.source !== 'demo') sc.startDemo(this._note || 'Demo traffic'); return; }
    const st = this._hass?.states?.[c.entity];
    const flights = st?.attributes?.flights;
    if (!st || !Array.isArray(flights)) {
      if (sc.source !== 'live') sc.startDemo((this._note ? this._note + ' · ' : '') + (st ? `${c.entity} has no flights attribute` : `${c.entity} not found`) + ' · demo traffic');
      else sc.setStatus('stale', 'Sensor unavailable · showing last fix');
      return;
    }
    const E = this._ents(), ts = E.hl ? this._hass.states[E.hl] : null;
    const tracked = Array.isArray(ts?.attributes?.flights) ? ts.attributes.flights.filter(f => f && f.id != null) : [];
    const stamp = st.last_updated + '|' + (ts?.last_updated || '');
    if (stamp === this._stamp) return;
    this._stamp = stamp;
    const HL = new Set(c.highlight), tIds = new Set(tracked.map(f => f.id)), areaById = new Map(), hitBy = new Map();
    const hit = f => { if (!HL.size) return null; for (const k of [f.flight_number, f.callsign, f.aircraft_registration]) { const n = NORM(k); if (n && HL.has(n)) return n; } return null; };
    const out = [];
    for (const f of flights) {
      if (!f || f.id == null) continue;
      const h = hit(f); if (h) hitBy.set(h, f);
      areaById.set(f.id, f); out.push(h || tIds.has(f.id) ? { ...f, _hl: true } : f);
    }
    const tT = Date.parse(ts?.last_updated) || Date.now();
    for (const f of tracked) if (!areaById.has(f.id)) out.push({ ...f, _hl: true, _t0: tT });
    sc.live(out, Date.parse(st.last_updated) || Date.now(), 'Home Assistant');
    /* Panel list: the integration's watch list first, then the fixed entries from the card config. */
    const rec = Array.isArray(ts?.attributes?.flights_recorded) ? ts.attributes.flights_recorded : tracked, liveById = new Map(tracked.map(f => [f.id, f]));
    const list = rec.filter(r => r).map(r => {
      const f = liveById.get(r.id) || areaById.get(r.id), fn = r.flight_number || f?.flight_number, cs = r.callsign || f?.callsign, reg = r.aircraft_registration || f?.aircraft_registration;
      const where = areaById.has(r.id) ? 'in area' : f ? (f.on_ground ? 'on ground' : 'outside area') : 'not flying now';
      return { id: r.id ?? null, label: fn || cs || reg || r.tracked_query || '?', sub: [cs && cs !== fn ? cs : '', reg, where].filter(Boolean).join(' · '), query: r.tracked_query || fn || cs || reg, fixed: false };
    });
    for (const k of HL) { const f = hitBy.get(k); list.push({ id: f ? f.id : null, label: k, sub: f ? [f.callsign && NORM(f.callsign) !== k ? f.callsign : '', 'in area'].filter(Boolean).join(' · ') : 'not in area', query: k, fixed: true }); }
    sc.setWatch(list);
    if (this._note) sc.setStatus('error', this._note + ' · traffic is live');
  }
}

if (!customElements.get('airspace-3d-card')) {
  customElements.define('airspace-3d-card', Airspace3DCard);
  window.customCards = window.customCards || [];
  window.customCards.push({ type: 'airspace-3d-card', name: 'Airspace 3D Card', description: 'Live aircraft over 3D vector terrain around your home', preview: false, documentationURL: 'https://github.com/Eastyuk/airspace-3d-card' });
  console.info(`%c AIRSPACE-3D-CARD %c ${VERSION} `, 'color:#071012;background:#5fe3cf;font-weight:700', 'color:#5fe3cf;background:#071012');
}
