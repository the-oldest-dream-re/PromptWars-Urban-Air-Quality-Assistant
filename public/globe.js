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
export { wrapLon };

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
    if (Math.abs(xi - xj) > 180) continue;
    const intersect = (yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function toUnitSphere(lon, lat) {
  const lam = lon * DEG;
  const phi = lat * DEG;
  const cosPhi = Math.cos(phi);
  return [cosPhi * Math.cos(lam), Math.sin(phi), cosPhi * Math.sin(lam)];
}

/**
 * Densify polygon segments and precompute 3D unit-sphere coordinates [ux, uy, uz]
 * so per-frame projection requires zero Math.sin/Math.cos calls per vertex.
 */
function densifyRing3D(ring, maxStepDeg = 5) {
  const pts2d = [];
  for (let i = 0; i < ring.length; i++) {
    const [lon1, lat1] = ring[i];
    const [lon2, lat2] = ring[(i + 1) % ring.length];
    pts2d.push([lon1, lat1]);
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
        pts2d.push([wrapLon(lon1 + dLon * f), lat1 + dLat * f]);
      }
    }
  }
  // Store flat Float32Array [ux, uy, uz, ...] for ultra-fast cache-friendly iteration
  const flat = new Float32Array(pts2d.length * 3);
  for (let i = 0; i < pts2d.length; i++) {
    const [ux, uy, uz] = toUnitSphere(pts2d[i][0], pts2d[i][1]);
    flat[i * 3] = ux;
    flat[i * 3 + 1] = uy;
    flat[i * 3 + 2] = uz;
  }
  return flat;
}

const PRECOMPUTED_COUNTRIES = WORLD_COUNTRIES.map((c) => {
  const denseRings3D = c.rings.map((r) => densifyRing3D(r, 5));
  const [cx3, cy3, cz3] = toUnitSphere(c.centroid[0], c.centroid[1]);
  // Angular bounding dot-product slack from country vertices so back-face culling never drops visible edges
  let minDot = 1;
  for (const flat of denseRings3D) {
    for (let i = 0; i < flat.length; i += 3) {
      const d = flat[i] * cx3 + flat[i + 1] * cy3 + flat[i + 2] * cz3;
      if (d < minDot) minDot = d;
    }
  }
  const sinBound = Math.sqrt(Math.max(0, 1 - minDot * minDot));
  return {
    name: c.name,
    nameLower: c.name.toLowerCase(),
    area: c.area,
    centroid3D: [cx3, cy3, cz3],
    cullZThreshold: -(sinBound + 0.08),
    denseRings3D
  };
});

export class EarthGlobe {
  constructor(canvas, { onMarkerSelect, onCountrySelect, onAnimationState } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.onMarkerSelect = onMarkerSelect || (() => {});
    this.onCountrySelect = onCountrySelect || (() => {});
    this.onAnimationState = onAnimationState || (() => {});

    this.centerLon = 55;
    this.centerLat = 24;
    this.zoom = 1.0;
    this.reducedMotion = typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
    this.autoRotate = !this.reducedMotion;
    this.markers = [];
    this.activeTarget = null;
    this.anim = null;
    this.dragging = false;
    this.dragMoved = false;
    this.lastPointer = null;
    this.screenMarkers = [];

    this.paused = false;
    this.dirty = true;
    this._rafId = null;
    this._lastRenderTs = 0;
    this._bgCanvas = null;

    this.stars = Array.from({ length: 85 }, (_, i) => ({
      x: ((i * 197 + 31) % 1000) / 1000,
      y: ((i * 353 + 73) % 1000) / 1000,
      r: i % 3 === 0 ? 1.45 : 0.9,
      a: 0.25 + ((i * 17) % 60) / 100
    }));

    this._lastFrameTs = performance.now();
    this._bindEvents();
    this._resize();
    this._scheduleNext();
  }

  setMarkers(markers) {
    this.markers = Array.isArray(markers) ? markers : [];
    this.dirty = true;
  }

  setPaused(paused) {
    const next = Boolean(paused);
    if (this.paused === next) return;
    this.paused = next;
    if (!next) {
      this._lastFrameTs = performance.now();
      this.dirty = true;
      this._scheduleNext();
    } else if (this._rafId !== null) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
  }

  focusLocation(location, { zoomTarget = 2.45, durationMs = 1500, spinTurns = 0.24, onArrive } = {}) {
    if (!location || !Number.isFinite(Number(location.lat)) || !Number.isFinite(Number(location.lon))) {
      return;
    }

    const targetLat = clamp(Number(location.lat), -72, 72);
    const targetLon = wrapLon(Number(location.lon));

    this.autoRotate = false;
    this.paused = false;
    this.dirty = true;
    this.activeTarget = { ...location, lat: targetLat, lon: targetLon };

    if (this.reducedMotion || durationMs <= 0) {
      this.centerLon = targetLon;
      this.centerLat = targetLat;
      this.zoom = zoomTarget;
      this.anim = null;
      this.onAnimationState({ phase: 'focused', target: this.activeTarget });
      onArrive?.();
      this._scheduleNext();
      return;
    }

    const startLon = this.centerLon;
    const startLat = this.centerLat;
    const startZoom = this.zoom;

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
    this._scheduleNext();
  }

  resetOrbit() {
    this.paused = false;
    this.dirty = true;
    this.anim = {
      startTs: performance.now(),
      durationMs: 850,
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
    this._scheduleNext();
  }

  setZoom(nextZoom) {
    this.autoRotate = false;
    this.anim = null;
    this.zoom = clamp(nextZoom, 0.85, 3.2);
    this.dirty = true;
    this._scheduleNext();
  }

  _bindEvents() {
    window.addEventListener('resize', () => this._resize());
    if (typeof ResizeObserver !== 'undefined' && this.canvas.parentElement) {
      this._ro = new ResizeObserver(() => this._resize());
      this._ro.observe(this.canvas.parentElement);
    }

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && !this.paused) {
        this._lastFrameTs = performance.now();
        this.dirty = true;
        this._scheduleNext();
      }
    });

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
      this.dirty = true;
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
        this.dirty = true;
      },
      { passive: false }
    );

    this.canvas.addEventListener('keydown', (e) => {
      const step = 10 / Math.max(1, this.zoom);
      const handlers = {
        ArrowLeft: () => { this.centerLon = wrapLon(this.centerLon - step); },
        ArrowRight: () => { this.centerLon = wrapLon(this.centerLon + step); },
        ArrowUp: () => { this.centerLat = clamp(this.centerLat + step * 0.7, -78, 78); },
        ArrowDown: () => { this.centerLat = clamp(this.centerLat - step * 0.7, -78, 78); },
        '+': () => { this.zoom = clamp(this.zoom * 1.18, 0.85, 3.2); },
        '=': () => { this.zoom = clamp(this.zoom * 1.18, 0.85, 3.2); },
        '-': () => { this.zoom = clamp(this.zoom / 1.18, 0.85, 3.2); }
      };
      if (!handlers[e.key]) return;
      e.preventDefault();
      this.autoRotate = false;
      this.anim = null;
      handlers[e.key]();
      this.dirty = true;
      this._scheduleNext();
    });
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

  _buildBgCache() {
    const w = this.width;
    const h = this.height;
    const dpr = this.dpr;
    if (!w || !h) return;

    const bg = document.createElement('canvas');
    bg.width = Math.floor(w * dpr);
    bg.height = Math.floor(h * dpr);
    const bctx = bg.getContext('2d', { alpha: false });
    bctx.scale(dpr, dpr);

    const bgGrad = bctx.createRadialGradient(w * 0.5, h * 0.45, 30, w * 0.5, h * 0.5, Math.max(w, h) * 0.8);
    bgGrad.addColorStop(0, '#102733');
    bgGrad.addColorStop(0.65, '#09151e');
    bgGrad.addColorStop(1, '#050c12');
    bctx.fillStyle = bgGrad;
    bctx.fillRect(0, 0, w, h);

    for (const s of this.stars) {
      bctx.fillStyle = `rgba(220, 240, 255, ${s.a})`;
      bctx.beginPath();
      bctx.arc(s.x * w, s.y * h, s.r, 0, Math.PI * 2);
      bctx.fill();
    }
    this._bgCanvas = bg;
  }

  _resize() {
    const rect = this.canvas.parentElement?.getBoundingClientRect();
    const width = Math.max(300, Math.floor(rect?.width || 640));
    const height = Math.max(300, Math.floor(rect?.height || 420));
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.canvas.width = Math.floor(width * dpr);
    this.canvas.height = Math.floor(height * dpr);
    this.width = width;
    this.height = height;
    this.dpr = dpr;
    this._buildBgCache();
    this.dirty = true;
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

  _scheduleNext() {
    if (this._rafId !== null || this.paused) return;
    this._rafId = requestAnimationFrame((t) => {
      this._rafId = null;
      this._tick(t);
    });
  }

  _tick(now) {
    if (this.paused || document.hidden) return;

    const dt = Math.min(0.06, (now - this._lastFrameTs) / 1000);
    this._lastFrameTs = now;

    const isInteractive = Boolean(this.anim || this.dragging);

    if (this.anim) {
      const elapsed = now - this.anim.startTs;
      const rawT = clamp(elapsed / this.anim.durationMs, 0, 1);

      const spinT = easeInOutCubic(clamp(rawT / 0.78, 0, 1));
      const zoomT = easeInOutCubic(clamp((rawT - 0.18) / 0.82, 0, 1));

      this.centerLon = wrapLon(this.anim.startLon + this.anim.deltaLon * spinT);
      this.centerLat = this.anim.startLat + (this.anim.targetLat - this.anim.startLat) * spinT;
      this.zoom = this.anim.startZoom + (this.anim.zoomTarget - this.anim.startZoom) * zoomT;
      this.dirty = true;

      if (rawT >= 1 && !this.anim.arrivedCalled) {
        this.anim.arrivedCalled = true;
        const cb = this.anim.onArrive;
        this.anim = null;
        this.onAnimationState({ phase: 'focused', target: this.activeTarget });
        if (cb) cb();
      }
    } else if (this.autoRotate) {
      // Smooth gentle rotation capped around ~30fps when idle to keep GPU/CPU usage low
      if (now - this._lastRenderTs >= 32 || this.dirty) {
        this.centerLon = wrapLon(this.centerLon + dt * 7.5);
        this.dirty = true;
      }
    } else if (this.activeTarget && now - this._lastRenderTs >= 85) {
      // Pulse target halo calmly at ~12fps when static
      this.dirty = true;
    }

    if (this.dirty || isInteractive) {
      this._render(now);
      this._lastRenderTs = now;
      this.dirty = false;
    }

    this._scheduleNext();
  }

  _render(now) {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    if (!w || !h) return;

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (this._bgCanvas) {
      ctx.drawImage(this._bgCanvas, 0, 0);
    }
    ctx.scale(this.dpr, this.dpr);

    const cx = w * 0.5;
    const cy = h * 0.54;
    const baseR = Math.min(w, h) * 0.34;
    const R = baseR * this.zoom;

    // Outer atmospheric halo
    const halo = ctx.createRadialGradient(cx, cy, R * 0.88, cx, cy, R * 1.18);
    halo.addColorStop(0, 'rgba(45, 212, 191, 0.20)');
    halo.addColorStop(0.5, 'rgba(56, 189, 248, 0.09)');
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

    // Ocean gradient
    const ocean = ctx.createRadialGradient(cx - R * 0.35, cy - R * 0.35, R * 0.1, cx, cy, R * 1.1);
    ocean.addColorStop(0, '#1c5a78');
    ocean.addColorStop(0.55, '#113a52');
    ocean.addColorStop(1, '#081d2c');
    ctx.fillStyle = ocean;
    ctx.fillRect(cx - R, cy - R, R * 2, R * 2);

    // Subtle lat/lon graticule (single batched stroke call)
    ctx.strokeStyle = 'rgba(148, 210, 225, 0.10)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    for (let lon = -150; lon <= 180; lon += 30) {
      let started = false;
      for (let lat = -80; lat <= 80; lat += 10) {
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
    }
    for (let lat = -60; lat <= 60; lat += 30) {
      let started = false;
      for (let lon = -180; lon <= 180; lon += 10) {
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
    }
    ctx.stroke();

    // Precompute frame rotation scalars once (zero per-vertex trig!)
    const lam0 = this.centerLon * DEG;
    const phi0 = this.centerLat * DEG;
    const cosLam0 = Math.cos(lam0);
    const sinLam0 = Math.sin(lam0);
    const cosPhi0 = Math.cos(phi0);
    const sinPhi0 = Math.sin(phi0);

    const activeCountryLower = (this.activeTarget?.country || '').toLowerCase();
    const visibleCountries = [];
    const highlightedCountries = [];

    // Single batched path for all non-highlighted front-hemisphere countries
    ctx.fillStyle = '#286255';
    ctx.strokeStyle = 'rgba(126, 214, 192, 0.62)';
    ctx.lineWidth = Math.max(0.6, 0.72 * Math.sqrt(this.zoom));
    ctx.beginPath();

    const traceCountryRings = (country, pathCtx) => {
      for (const flat of country.denseRings3D) {
        const len = flat.length;
        if (len < 9) continue;
        let firstX = 0;
        let firstY = 0;
        for (let i = 0; i < len; i += 3) {
          const ux = flat[i];
          const uy = flat[i + 1];
          const uz = flat[i + 2];

          // Rotate around Y by -lam0:
          // x = uz * cosLam0 - ux * sinLam0  (= cosPhi * sin(lam - lam0))
          // zr = ux * cosLam0 + uz * sinLam0 (= cosPhi * cos(lam - lam0))
          const px = uz * cosLam0 - ux * sinLam0;
          const zr = ux * cosLam0 + uz * sinLam0;
          const py = cosPhi0 * uy - sinPhi0 * zr;
          const pz = sinPhi0 * uy + cosPhi0 * zr;

          let sx, sy;
          if (pz >= 0) {
            sx = cx + px * R;
            sy = cy - py * R;
          } else {
            const inv = R / (Math.hypot(px, py) || 1);
            sx = cx + px * inv;
            sy = cy - py * inv;
          }
          if (i === 0) {
            firstX = sx;
            firstY = sy;
            pathCtx.moveTo(sx, sy);
          } else {
            pathCtx.lineTo(sx, sy);
          }
        }
        pathCtx.lineTo(firstX, firstY);
        pathCtx.closePath();
      }
    };

    for (let cIdx = 0; cIdx < PRECOMPUTED_COUNTRIES.length; cIdx++) {
      const country = PRECOMPUTED_COUNTRIES[cIdx];
      const [cx3, cy3, cz3] = country.centroid3D;
      const zr = cx3 * cosLam0 + cz3 * sinLam0;
      const czPrime = sinPhi0 * cy3 + cosPhi0 * zr;
      if (czPrime < country.cullZThreshold) continue;

      visibleCountries.push({ country, cx3, cy3, zr, czPrime });

      const isHighlighted =
        activeCountryLower &&
        (country.nameLower === activeCountryLower || activeCountryLower.includes(country.nameLower));

      if (isHighlighted) {
        highlightedCountries.push(country);
      } else {
        traceCountryRings(country, ctx);
      }
    }

    ctx.fill();
    ctx.stroke();

    if (highlightedCountries.length > 0) {
      ctx.fillStyle = '#347d6d';
      ctx.strokeStyle = '#99f6e4';
      ctx.beginPath();
      for (const hc of highlightedCountries) {
        traceCountryRings(hc, ctx);
      }
      ctx.fill();
      ctx.stroke();
    }

    // Subtle country labels
    const minAreaForLabel = this.zoom >= 1.9 ? 6 : this.zoom >= 1.35 ? 35 : 180;
    ctx.font = `600 ${this.zoom >= 1.8 ? 10.5 : 9.5}px Inter, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(226, 245, 240, 0.72)';
    for (let i = 0; i < visibleCountries.length; i++) {
      const { country, cx3, cy3, zr, czPrime } = visibleCountries[i];
      if (country.area < minAreaForLabel || country.name === 'Antarctica' || czPrime < 0.35) continue;
      const px = cz3Proj(cx3, country.centroid3D[2], cosLam0, sinLam0);
      const py = cosPhi0 * cy3 - sinPhi0 * zr;
      ctx.fillText(country.name, cx + px * R, cy - py * R);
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

      if (isSelected) continue;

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

    if (this.activeTarget) {
      const p = this._project(this.activeTarget.lon, this.activeTarget.lat);
      if (p.z > 0.02) {
        const sx = cx + p.x * R;
        const sy = cy - p.y * R;
        const color = aqiColor(this.activeTarget.aqi);

        const ringR = 11 + pulse * 16;
        ctx.strokeStyle = color;
        ctx.globalAlpha = 0.72 * (1 - pulse * 0.65);
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(sx, sy, ringR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;

        const haze = ctx.createRadialGradient(sx, sy, 2, sx, sy, 28);
        haze.addColorStop(0, `${color}66`);
        haze.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = haze;
        ctx.beginPath();
        ctx.arc(sx, sy, 28, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(sx, sy, 6.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(sx, sy, 3.8, 0, Math.PI * 2);
        ctx.fill();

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

    ctx.strokeStyle = 'rgba(125, 211, 252, 0.35)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.stroke();

    ctx.restore();
  }
}

function cz3Proj(cx3, cz3, cosLam0, sinLam0) {
  return cz3 * cosLam0 - cx3 * sinLam0;
}
