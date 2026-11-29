import { WORLD_COUNTRIES } from './world-countries.js';

const DEG = Math.PI / 180;
const RAD = 180 / Math.PI;

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

function wrapLon(lon) {
  let d = ((lon + 180) % 360 + 360) % 360 - 180;
  return d === -180 ? 180 : d;
}

function shortestLonDelta(fromLon, toLon) {
  return wrapLon(toLon - fromLon);
}

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function aqiColor(aqi) {
  const v = Number(aqi) || 0;
  if (v <= 50) return '#22c55e';
  if (v <= 100) return '#eab308';
  if (v <= 150) return '#f97316';
  if (v <= 200) return '#ef4444';
  if (v <= 300) return '#c084fc';
  return '#fb7185';
}

function pointInRing(lon, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1];
    const xj = ring[j][0], yj = ring[j][1];
    if (Math.abs(xi - xj) > 180) continue; // skip antimeridian wrap edge
    const intersect = (yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Densify polygon segments so great-circle curvature wraps cleanly around the sphere.
 */
function densifyRing(ring, maxStepDeg = 4) {
  const out = [];
  for (let i = 0; i < ring.length; i++) {
    const [lon1, lat1] = ring[i];
    const [lon2, lat2] = ring[(i + 1) % ring.length];
    out.push([lon1, lat1]);
    let dLon = lon2 - lon1;
    if (Math.abs(dLon) > 180) {
      dLon = dLon > 0 ? dLon - 360 : dLon + 360;
    }
    const dLat = lat2 - lat1;
    const dist = Math.hypot(dLon, dLat);
    if (dist > maxStepDeg) {
      const steps = Math.ceil(dist / maxStepDeg);
      for (let s = 1; s < steps; s++) {
        const f = s / steps;
        out.push([wrapLon(lon1 + dLon * f), lat1 + dLat * f]);
      }
    }
  }
  return out;
}

const DENSE_COUNTRIES = WORLD_COUNTRIES.map((c) => ({
  ...c,
  denseRings: c.rings.map((r) => densifyRing(r, 4))
}));

export class EarthGlobe {
  constructor(canvas, { onMarkerSelect, onCountrySelect, onAnimationState } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onMarkerSelect = onMarkerSelect || (() => {});
    this.onCountrySelect = onCountrySelect || (() => {});
    this.onAnimationState = onAnimationState || (() => {});

    this.centerLon = 55;
    this.centerLat = 24;
    this.zoom = 1.0;
    this.autoRotate = true;
    this.markers = [];
    this.activeTarget = null; // { name, lat, lon, aqi, pm25, ... }
    this.anim = null;
    this.dragging = false;
    this.dragMoved = false;
    this.lastPointer = null;
    this.screenMarkers = [];

    // Deterministic subtle starfield
    this.stars = Array.from({ length: 85 }, (_, i) => ({
      x: ((i * 197 + 31) % 1000) / 1000,
      y: ((i * 353 + 73) % 1000) / 1000,
      r: (i % 3 === 0 ? 1.5 : 0.9),
      a: 0.25 + ((i * 17) % 60) / 100
    }));

    this._lastFrameTs = performance.now();
    this._bindEvents();
    this._resize();
    this._tick(performance.now());
  }

  setMarkers(markers) {
    this.markers = Array.isArray(markers) ? markers : [];
  }

  /**
   * Spin Earth smoothly toward target [lat, lon] and zoom in onto the searched location.
   */
  focusLocation(location, { zoomTarget = 2.45, durationMs = 1750, spinTurns = 0.28, onArrive } = {}) {
    if (!location || !Number.isFinite(Number(location.lat)) || !Number.isFinite(Number(location.lon))) {
      return;
    }

    const targetLat = clamp(Number(location.lat), -72, 72);
    const targetLon = wrapLon(Number(location.lon));

    this.autoRotate = false;
    this.activeTarget = { ...location, lat: targetLat, lon: targetLon };

    const startLon = this.centerLon;
    const startLat = this.centerLat;
    const startZoom = this.zoom;

    // Add a subtle extra forward spin if already nearby so the user always sees a clear Earth spin + zoom
    const directDelta = shortestLonDelta(startLon, targetLon);
    const extraSpin = Math.abs(directDelta) < 25 && startZoom < 1.3 ? 360 * spinTurns : 0;

    this.anim = {
      startTs: performance.now(),
      durationMs,
      startLon,
      deltaLon: directDelta + extraSpin,
      startLat,
      targetLat,
      startZoom,
      zoomTarget,
      onArrive,
      arrivedCalled: false
    };

    this.onAnimationState({ phase: 'spinning', target: this.activeTarget });
  }

  resetOrbit() {
    this.anim = {
      startTs: performance.now(),
      durationMs: 950,
      startLon: this.centerLon,
      deltaLon: shortestLonDelta(this.centerLon, this.activeTarget?.lon ?? 55),
      startLat: this.centerLat,
      targetLat: 24,
      startZoom: this.zoom,
      zoomTarget: 1.0,
      onArrive: () => {
        this.autoRotate = true;
        this.onAnimationState({ phase: 'orbit', target: this.activeTarget });
      },
      arrivedCalled: false
    };
  }

  setZoom(nextZoom) {
    this.autoRotate = false;
    this.anim = null;
    this.zoom = clamp(nextZoom, 0.85, 3.2);
  }

  _bindEvents() {
    window.addEventListener('resize', () => this._resize());
    if (typeof ResizeObserver !== 'undefined' && this.canvas.parentElement) {
      this._ro = new ResizeObserver(() => this._resize());
      this._ro.observe(this.canvas.parentElement);
    }

    this.canvas.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.dragMoved = false;
      this.autoRotate = false;
      this.anim = null;
      this.lastPointer = { x: e.clientX, y: e.clientY };
      this.canvas.setPointerCapture?.(e.pointerId);
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.dragging || !this.lastPointer) return;
      const dx = e.clientX - this.lastPointer.x;
      const dy = e.clientY - this.lastPointer.y;
      if (Math.hypot(dx, dy) > 3) this.dragMoved = true;

      const sensitivity = 0.28 / Math.max(1, this.zoom * 0.75);
      this.centerLon = wrapLon(this.centerLon - dx * sensitivity);
      this.centerLat = clamp(this.centerLat + dy * sensitivity, -78, 78);
      this.lastPointer = { x: e.clientX, y: e.clientY };
    });

    const endDrag = (e) => {
      if (this.dragging && !this.dragMoved) {
        this._handleClick(e);
      }
      this.dragging = false;
      this.lastPointer = null;
    };

    this.canvas.addEventListener('pointerup', endDrag);
    this.canvas.addEventListener('pointercancel', () => {
      this.dragging = false;
      this.lastPointer = null;
    });

    this.canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.autoRotate = false;
        this.anim = null;
        const factor = e.deltaY < 0 ? 1.12 : 0.89;
        this.zoom = clamp(this.zoom * factor, 0.85, 3.2);
      },
      { passive: false }
    );
  }

  _unproject(px, py) {
    const w = this.width;
    const h = this.height;
    const cx = w * 0.5;
    const cy = h * 0.54;
    const R = Math.min(w, h) * 0.34 * this.zoom;
    const nx = (px - cx) / R;
    const ny = (cy - py) / R;
    const rho = Math.hypot(nx, ny);
    if (rho > 1) return null;
    const lam0 = this.centerLon * DEG;
    const phi0 = this.centerLat * DEG;
    if (rho < 1e-6) {
      return { lon: wrapLon(this.centerLon), lat: this.centerLat };
    }
    const sinC = rho;
    const cosC = Math.sqrt(Math.max(0, 1 - rho * rho));
    const phi = Math.asin(cosC * Math.sin(phi0) + (ny * sinC * Math.cos(phi0)) / rho);
    const lam = lam0 + Math.atan2(nx * sinC, rho * Math.cos(phi0) * cosC - ny * Math.sin(phi0) * sinC);
    return { lon: wrapLon(lam * RAD), lat: phi * RAD };
  }

  _handleClick(e) {
    const rect = this.canvas.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    let best = null;
    let bestDist = 18;
    for (const m of this.screenMarkers) {
      const d = Math.hypot(px - m.sx, py - m.sy);
      if (d < bestDist) {
        bestDist = d;
        best = m.data;
      }
    }
    if (best) {
      this.onMarkerSelect(best);
      return;
    }

    const geo = this._unproject(px, py);
    if (geo) {
      for (const country of WORLD_COUNTRIES) {
        if (country.rings.some((ring) => pointInRing(geo.lon, geo.lat, ring))) {
          this.onCountrySelect({ ...country, lat: geo.lat, lon: geo.lon });
          return;
        }
      }
    }
  }

  _resize() {
    const rect = this.canvas.parentElement?.getBoundingClientRect();
    const width = Math.max(300, Math.floor(rect?.width || 640));
    const height = Math.max(300, Math.floor(rect?.height || 420));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = width * dpr;
    this.canvas.height = height * dpr;
    this.width = width;
    this.height = height;
    this.dpr = dpr;
  }

  _project(lon, lat) {
    const lam = lon * DEG;
    const phi = lat * DEG;
    const lam0 = this.centerLon * DEG;
    const phi0 = this.centerLat * DEG;

    const cosPhi = Math.cos(phi);
    const sinPhi = Math.sin(phi);
    const cosPhi0 = Math.cos(phi0);
    const sinPhi0 = Math.sin(phi0);
    const dLam = lam - lam0;
    const cosDLam = Math.cos(dLam);

    const x = cosPhi * Math.sin(dLam);
    const y = cosPhi0 * sinPhi - sinPhi0 * cosPhi * cosDLam;
    const z = sinPhi0 * sinPhi + cosPhi0 * cosPhi * cosDLam;
    return { x, y, z };
  }

  _tick(now) {
    const dt = Math.min(0.05, (now - this._lastFrameTs) / 1000);
    this._lastFrameTs = now;

    if (this.anim) {
      const elapsed = now - this.anim.startTs;
      const rawT = clamp(elapsed / this.anim.durationMs, 0, 1);

      // Spin happens mostly in 0..0.72, zoom accelerates in 0.28..1.0
      const spinT = easeInOutCubic(clamp(rawT / 0.78, 0, 1));
      const zoomT = easeInOutCubic(clamp((rawT - 0.18) / 0.82, 0, 1));

      this.centerLon = wrapLon(this.anim.startLon + this.anim.deltaLon * spinT);
      this.centerLat = this.anim.startLat + (this.anim.targetLat - this.anim.startLat) * spinT;
      this.zoom = this.anim.startZoom + (this.anim.zoomTarget - this.anim.startZoom) * zoomT;

      if (rawT >= 1 && !this.anim.arrivedCalled) {
        this.anim.arrivedCalled = true;
        const cb = this.anim.onArrive;
        this.anim = null;
        this.onAnimationState({ phase: 'focused', target: this.activeTarget });
        if (cb) cb();
      }
    } else if (this.autoRotate) {
      this.centerLon = wrapLon(this.centerLon + dt * 7.5);
    }

    this._render(now);
    requestAnimationFrame((t) => this._tick(t));
  }

  _render(now) {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    if (!w || !h) return;

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // Space background
    const bgGrad = ctx.createRadialGradient(w * 0.5, h * 0.45, 30, w * 0.5, h * 0.5, Math.max(w, h) * 0.8);
    bgGrad.addColorStop(0, '#102733');
    bgGrad.addColorStop(0.65, '#09151e');
    bgGrad.addColorStop(1, '#050c12');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    // Stars
    for (const s of this.stars) {
      ctx.fillStyle = `rgba(220, 240, 255, ${s.a})`;
      ctx.beginPath();
      ctx.arc(s.x * w, s.y * h, s.r, 0, Math.PI * 2);
      ctx.fill();
    }

    const cx = w * 0.5;
    const cy = h * 0.54;
    const baseR = Math.min(w, h) * 0.34;
    const R = baseR * this.zoom;

    // Outer atmospheric halo
    const halo = ctx.createRadialGradient(cx, cy, R * 0.88, cx, cy, R * 1.18);
    halo.addColorStop(0, 'rgba(45, 212, 191, 0.22)');
    halo.addColorStop(0.5, 'rgba(56, 189, 248, 0.10)');
    halo.addColorStop(1, 'rgba(15, 23, 42, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(cx, cy, R * 1.18, 0, Math.PI * 2);
    ctx.fill();

    // Clip to Earth disk
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.clip();

    // Ocean gradient (lit from upper-left)
    const ocean = ctx.createRadialGradient(cx - R * 0.35, cy - R * 0.35, R * 0.1, cx, cy, R * 1.1);
    ocean.addColorStop(0, '#1c5a78');
    ocean.addColorStop(0.55, '#113a52');
    ocean.addColorStop(1, '#081d2c');
    ctx.fillStyle = ocean;
    ctx.fillRect(cx - R, cy - R, R * 2, R * 2);

    // Subtle lat/lon graticule
    ctx.strokeStyle = 'rgba(148, 210, 225, 0.11)';
    ctx.lineWidth = 0.8;
    for (let lon = -150; lon <= 180; lon += 30) {
      ctx.beginPath();
      let started = false;
      for (let lat = -85; lat <= 85; lat += 5) {
        const p = this._project(lon, lat);
        if (p.z > 0) {
          const sx = cx + p.x * R;
          const sy = cy - p.y * R;
          if (!started) {
            ctx.moveTo(sx, sy);
            started = true;
          } else {
            ctx.lineTo(sx, sy);
          }
        } else {
          started = false;
        }
      }
      ctx.stroke();
    }
    for (let lat = -60; lat <= 60; lat += 30) {
      ctx.beginPath();
      let started = false;
      for (let lon = -180; lon <= 180; lon += 5) {
        const p = this._project(lon, lat);
        if (p.z > 0) {
          const sx = cx + p.x * R;
          const sy = cy - p.y * R;
          if (!started) {
            ctx.moveTo(sx, sy);
            started = true;
          } else {
            ctx.lineTo(sx, sy);
          }
        } else {
          started = false;
        }
      }
      ctx.stroke();
    }

    // All 177 countries with borders clipped smoothly to visible hemisphere
    const activeCountryLower = (this.activeTarget?.country || '').toLowerCase();
    ctx.lineWidth = Math.max(0.6, 0.75 * Math.sqrt(this.zoom));

    for (const country of DENSE_COUNTRIES) {
      const isHighlighted =
        activeCountryLower &&
        (country.name.toLowerCase() === activeCountryLower ||
          activeCountryLower.includes(country.name.toLowerCase()));

      ctx.fillStyle = isHighlighted ? '#347d6d' : '#286255';
      ctx.strokeStyle = isHighlighted ? '#99f6e4' : 'rgba(126, 214, 192, 0.65)';

      for (const ring of country.denseRings) {
        let anyVisible = false;
        const pts = ring.map(([lon, lat]) => {
          const p = this._project(lon, lat);
          if (p.z > 0) anyVisible = true;
          if (p.z >= 0) {
            return [cx + p.x * R, cy - p.y * R];
          }
          const len = Math.hypot(p.x, p.y) || 1;
          return [cx + (p.x / len) * R, cy - (p.y / len) * R];
        });

        if (!anyVisible || pts.length < 3) continue;
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < pts.length; i++) {
          ctx.lineTo(pts[i][0], pts[i][1]);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    }

    // Subtle country labels (larger countries in orbit, regional countries when zoomed in)
    const minAreaForLabel = this.zoom >= 1.9 ? 6 : this.zoom >= 1.35 ? 35 : 180;
    ctx.font = `600 ${this.zoom >= 1.8 ? 10.5 : 9.5}px Inter, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    for (const country of DENSE_COUNTRIES) {
      if (country.area < minAreaForLabel || country.name === 'Antarctica') continue;
      const p = this._project(country.centroid[0], country.centroid[1]);
      if (p.z < 0.35) continue;
      const sx = cx + p.x * R;
      const sy = cy - p.y * R;
      ctx.fillStyle = 'rgba(226, 245, 240, 0.72)';
      ctx.fillText(country.name, sx, sy);
    }
    ctx.textAlign = 'left';

    // Spherical atmospheric rim shading inside disk
    const limb = ctx.createRadialGradient(cx, cy, R * 0.72, cx, cy, R);
    limb.addColorStop(0, 'rgba(0,0,0,0)');
    limb.addColorStop(1, 'rgba(4, 15, 24, 0.42)');
    ctx.fillStyle = limb;
    ctx.fillRect(cx - R, cy - R, R * 2, R * 2);

    // City markers & active target smog plume
    this.screenMarkers = [];
    const pulse = (Math.sin(now / 320) + 1) * 0.5;

    for (const m of this.markers) {
      const p = this._project(m.lon, m.lat);
      if (p.z <= 0.04) continue;
      const sx = cx + p.x * R;
      const sy = cy - p.y * R;
      const color = aqiColor(m.aqi);
      const isSelected =
        this.activeTarget &&
        Math.abs(this.activeTarget.lat - m.lat) < 0.4 &&
        Math.abs(this.activeTarget.lon - m.lon) < 0.4;

      this.screenMarkers.push({ sx, sy, data: m });

      if (isSelected) continue; // draw active target last on top

      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(sx, sy, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      if (this.zoom >= 1.35 || p.z > 0.65) {
        ctx.font = '600 11px Inter, system-ui, sans-serif';
        ctx.fillStyle = 'rgba(241, 248, 250, 0.88)';
        ctx.fillText(m.name.split(' (')[0], sx + 7, sy + 3.5);
      }
    }

    // Active target marker + smog inversion halo
    if (this.activeTarget) {
      const p = this._project(this.activeTarget.lon, this.activeTarget.lat);
      if (p.z > 0.02) {
        const sx = cx + p.x * R;
        const sy = cy - p.y * R;
        const color = aqiColor(this.activeTarget.aqi);

        // Animated smog/radar ring
        const ringR = 11 + pulse * 16;
        ctx.strokeStyle = color;
        ctx.globalAlpha = 0.72 * (1 - pulse * 0.65);
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(sx, sy, ringR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;

        // Soft local smog haze tint
        const haze = ctx.createRadialGradient(sx, sy, 2, sx, sy, 28);
        haze.addColorStop(0, `${color}66`);
        haze.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = haze;
        ctx.beginPath();
        ctx.arc(sx, sy, 28, 0, Math.PI * 2);
        ctx.fill();

        // Pin core
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(sx, sy, 6.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(sx, sy, 3.8, 0, Math.PI * 2);
        ctx.fill();

        // Label badge on globe
        const label = `${this.activeTarget.name} · AQI ${this.activeTarget.aqi ?? '--'}`;
        ctx.font = '700 12px Inter, system-ui, sans-serif';
        const tw = ctx.measureText(label).width;
        const bx = clamp(sx + 12, cx - R + 8, cx + R - tw - 22);
        const by = clamp(sy - 14, cy - R + 12, cy + R - 28);

        ctx.fillStyle = 'rgba(9, 21, 30, 0.86)';
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.roundRect(bx, by, tw + 16, 24, 999);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#f8fafc';
        ctx.fillText(label, bx + 8, by + 16);
      }
    }

    ctx.restore(); // end Earth clip

    // Crisp rim highlight
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.35)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.stroke();

    ctx.restore();
  }
}
