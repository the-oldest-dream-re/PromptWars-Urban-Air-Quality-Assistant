/**
 * Self-contained Slippy Tile City Map renderer (OpenStreetMap / CARTO basemaps)
 * with smooth zoom fly-in transition, drag-to-pan, wheel zoom, dark/light themes,
 * AQI smog radius overlay, and clean offline vector-grid fallback.
 */

const DEG = Math.PI / 180;
const TILE_SIZE = 256;

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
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

function latLonToTile(lat, lon, zoom) {
  const n = Math.pow(2, zoom);
  const clampedLat = clamp(lat, -85.0511, 85.0511);
  const phi = clampedLat * DEG;
  const x = ((lon + 180) / 360) * n;
  const y = ((1 - Math.log(Math.tan(phi) + 1 / Math.cos(phi)) / Math.PI) / 2) * n;
  return { x, y };
}

function tileToLatLon(tx, ty, zoom) {
  const n = Math.pow(2, zoom);
  const lon = (tx / n) * 360 - 180;
  const nPi = Math.PI - (2 * Math.PI * ty) / n;
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(nPi) - Math.exp(-nPi)));
  return { lat, lon };
}

export class CityMap {
  constructor(canvas, { theme = 'dark' } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.theme = theme;
    this.active = false;
    this.lat = 28.6139;
    this.lon = 77.209;
    this.targetInfo = null;
    this.zoom = 12.2;
    this.anim = null;
    this.tileCache = new Map();
    this.dragging = false;
    this.lastPointer = null;
    this.width = 800;
    this.height = 540;
    this.dpr = 1;

    this._bindEvents();
    this._resize();
    this._loop(performance.now());
  }

  setTheme(theme) {
    this.theme = theme === 'light' ? 'light' : 'dark';
  }

  setActive(active) {
    this.active = Boolean(active);
    if (this.active) {
      this._resize();
    }
  }

  /**
   * Smoothly fly/zoom into the target city's actual street/neighborhood map.
   */
  showCity(location, { startZoom = 9.8, endZoom = 12.4, durationMs = 950 } = {}) {
    if (!location || !Number.isFinite(Number(location.lat)) || !Number.isFinite(Number(location.lon))) {
      return;
    }
    this.lat = clamp(Number(location.lat), -85, 85);
    this.lon = Number(location.lon);
    this.targetInfo = { ...location, lat: this.lat, lon: this.lon };
    this.zoom = startZoom;
    this.active = true;
    this._resize();

    this.anim = {
      startTs: performance.now(),
      durationMs,
      startZoom,
      endZoom
    };
  }

  zoomBy(delta) {
    this.anim = null;
    this.zoom = clamp(this.zoom + delta, 5, 16);
  }

  _bindEvents() {
    window.addEventListener('resize', () => this._resize());
    if (typeof ResizeObserver !== 'undefined' && this.canvas.parentElement) {
      this._ro = new ResizeObserver(() => this._resize());
      this._ro.observe(this.canvas.parentElement);
    }

    this.canvas.addEventListener('pointerdown', (e) => {
      if (!this.active) return;
      this.dragging = true;
      this.anim = null;
      this.lastPointer = { x: e.clientX, y: e.clientY };
      this.canvas.setPointerCapture?.(e.pointerId);
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.dragging || !this.lastPointer || !this.active) return;
      const dx = e.clientX - this.lastPointer.x;
      const dy = e.clientY - this.lastPointer.y;
      this.lastPointer = { x: e.clientX, y: e.clientY };

      const center = latLonToTile(this.lat, this.lon, this.zoom);
      const next = tileToLatLon(center.x - dx / TILE_SIZE, center.y - dy / TILE_SIZE, this.zoom);
      this.lat = clamp(next.lat, -85, 85);
      this.lon = ((next.lon + 180) % 360 + 360) % 360 - 180;
    });

    const end = () => {
      this.dragging = false;
      this.lastPointer = null;
    };
    this.canvas.addEventListener('pointerup', end);
    this.canvas.addEventListener('pointercancel', end);

    this.canvas.addEventListener(
      'wheel',
      (e) => {
        if (!this.active) return;
        e.preventDefault();
        this.anim = null;
        this.zoom = clamp(this.zoom + (e.deltaY < 0 ? 0.55 : -0.55), 5, 16);
      },
      { passive: false }
    );
  }

  _resize() {
    const rect = this.canvas.parentElement?.getBoundingClientRect();
    const width = Math.max(300, Math.floor(rect?.width || 800));
    const height = Math.max(300, Math.floor(rect?.height || 540));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = width * dpr;
    this.canvas.height = height * dpr;
    this.width = width;
    this.height = height;
    this.dpr = dpr;
  }

  _getTile(z, x, y) {
    const n = Math.pow(2, z);
    if (y < 0 || y >= n) return null;
    const wrappedX = ((x % n) + n) % n;
    const style = this.theme === 'light' ? 'rastertiles/voyager' : 'dark_all';
    const key = `${style}/${z}/${wrappedX}/${y}`;

    if (this.tileCache.has(key)) {
      return this.tileCache.get(key);
    }

    const sub = ['a', 'b', 'c', 'd'][(wrappedX + y) % 4];
    const url = `https://${sub}.basemaps.cartocdn.com/${style}/${z}/${wrappedX}/${y}.png`;
    const entry = { status: 'loading', img: new Image() };
    entry.img.crossOrigin = 'anonymous';
    entry.img.onload = () => {
      entry.status = 'loaded';
    };
    entry.img.onerror = () => {
      entry.status = 'error';
    };
    entry.img.src = url;

    if (this.tileCache.size > 220) {
      const oldestKey = this.tileCache.keys().next().value;
      this.tileCache.delete(oldestKey);
    }
    this.tileCache.set(key, entry);
    return entry;
  }

  _loop(now) {
    if (this.active) {
      if (this.anim) {
        const t = clamp((now - this.anim.startTs) / this.anim.durationMs, 0, 1);
        this.zoom = this.anim.startZoom + (this.anim.endZoom - this.anim.startZoom) * easeOutCubic(t);
        if (t >= 1) this.anim = null;
      }
      this._render(now);
    }
    requestAnimationFrame((t) => this._loop(t));
  }

  _render(now) {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    if (!w || !h) return;

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    const isDark = this.theme !== 'light';
    ctx.fillStyle = isDark ? '#09151e' : '#e6ecef';
    ctx.fillRect(0, 0, w, h);

    const intZ = clamp(Math.floor(this.zoom), 3, 16);
    const scale = Math.pow(2, this.zoom - intZ);
    const tilePx = TILE_SIZE * scale;

    const centerTile = latLonToTile(this.lat, this.lon, intZ);
    const halfCols = Math.ceil(w / 2 / tilePx) + 1;
    const halfRows = Math.ceil(h / 2 / tilePx) + 1;
    const startCol = Math.floor(centerTile.x) - halfCols;
    const endCol = Math.floor(centerTile.x) + halfCols;
    const startRow = Math.floor(centerTile.y) - halfRows;
    const endRow = Math.floor(centerTile.y) + halfRows;

    let anyTileLoaded = false;

    for (let tx = startCol; tx <= endCol; tx++) {
      for (let ty = startRow; ty <= endRow; ty++) {
        const px = w * 0.5 + (tx - centerTile.x) * tilePx;
        const py = h * 0.5 + (ty - centerTile.y) * tilePx;
        const tile = this._getTile(intZ, tx, ty);

        if (tile && tile.status === 'loaded') {
          anyTileLoaded = true;
          ctx.drawImage(tile.img, px, py, tilePx + 0.6, tilePx + 0.6);
        } else {
          // Subtle placeholder grid tile while loading or offline
          ctx.strokeStyle = isDark ? 'rgba(94, 234, 212, 0.08)' : 'rgba(15, 118, 110, 0.1)';
          ctx.lineWidth = 1;
          ctx.strokeRect(px, py, tilePx, tilePx);
        }
      }
    }

    // Fallback subtle grid lines if offline
    if (!anyTileLoaded) {
      ctx.strokeStyle = isDark ? 'rgba(94, 234, 212, 0.12)' : 'rgba(15, 118, 110, 0.12)';
      ctx.lineWidth = 0.8;
      for (let x = 0; x < w; x += 48) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
      for (let y = 0; y < h; y += 48) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
    }

    // Draw target city smog plume & marker at target coordinates
    if (this.targetInfo) {
      const targetTile = latLonToTile(this.targetInfo.lat, this.targetInfo.lon, intZ);
      const sx = w * 0.5 + (targetTile.x - centerTile.x) * tilePx;
      const sy = h * 0.5 + (targetTile.y - centerTile.y) * tilePx;
      const color = aqiColor(this.targetInfo.aqi);
      const pulse = (Math.sin(now / 360) + 1) * 0.5;

      // Ambient AQI zone radius
      const zoneR = 52 + pulse * 14;
      const grad = ctx.createRadialGradient(sx, sy, 4, sx, sy, zoneR);
      grad.addColorStop(0, `${color}55`);
      grad.addColorStop(0.6, `${color}22`);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(sx, sy, zoneR, 0, Math.PI * 2);
      ctx.fill();

      // Pulsing ring
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.globalAlpha = 0.78 - pulse * 0.45;
      ctx.beginPath();
      ctx.arc(sx, sy, 14 + pulse * 20, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;

      // Center pin
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(sx, sy, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(sx, sy, 4.4, 0, Math.PI * 2);
      ctx.fill();

      // City pill badge
      const label = `${this.targetInfo.name} · AQI ${this.targetInfo.aqi ?? '--'}`;
      ctx.font = '700 12px Inter, system-ui, sans-serif';
      const tw = ctx.measureText(label).width;
      const bx = clamp(sx + 14, 14, w - tw - 26);
      const by = clamp(sy - 14, 72, h - 42);

      ctx.fillStyle = isDark ? 'rgba(7, 19, 27, 0.88)' : 'rgba(255, 255, 255, 0.94)';
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.roundRect(bx, by, tw + 18, 26, 999);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = isDark ? '#f8fafc' : '#132229';
      ctx.fillText(label, bx + 9, by + 17);
    }

    // Tile attribution (bottom-right)
    ctx.font = '500 10px Inter, system-ui, sans-serif';
    ctx.fillStyle = isDark ? 'rgba(203, 213, 225, 0.65)' : 'rgba(30, 41, 59, 0.65)';
    ctx.textAlign = 'right';
    ctx.fillText('© OpenStreetMap · © CARTO', w - 14, h - 48);
    ctx.textAlign = 'left';

    ctx.restore();
  }
}
