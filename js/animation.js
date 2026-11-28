// Animación: pila de miniaturas que gira en espiral (como fotos impresas) y que,
// al ordenar, vuelan en arco hasta su tarjeta (primero despacio, luego más rápido).

const MAX_PILE = 300;
const FLY_MS = 950;

export class PileAnimation {
  constructor(canvas, getCenterRect) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.getCenterRect = getCenterRect;
    this.pile = [];     // { item, thumb, seed }
    this.flying = [];   // { entry, from, to, start, onArrive }
    this.t0 = performance.now();
    this.resize();
    window.addEventListener('resize', () => this.resize());
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  resize() {
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = innerWidth * dpr;
    this.canvas.height = innerHeight * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  clear() { this.pile = []; this.flying = []; }

  add(item, thumb) {
    if (this.pile.length >= MAX_PILE) return false;
    this.pile.push({ item, thumb, seed: Math.random() * 2 - 1, born: performance.now() });
    return true;
  }

  get size() { return this.pile.length; }

  /** Posición de la i-ésima foto de la pila (espiral que gira despacio). */
  pilePos(i, now) {
    const r = this.getCenterRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2 - 20;
    const maxR = Math.min(r.width, r.height) * 0.36;
    const n = Math.max(this.pile.length, 1);
    const k = i / n;
    const radius = 14 + Math.sqrt(k) * maxR;
    const angle = i * 2.39996 + (now - this.t0) * 0.00012 * (1 + (1 - k));
    return { x: cx + Math.cos(angle) * radius, y: cy + Math.sin(angle) * radius * 0.82, rot: angle * 0.35 + this.pile[i].seed * 0.3 };
  }

  /** Lanza la foto superior de la pila hacia el rectángulo de destino. */
  launch(targetEl, onArrive) {
    const now = performance.now();
    const idx = this.pile.length - 1;
    if (idx < 0) return false;
    const from = this.pilePos(idx, now);
    const entry = this.pile.pop();
    this.flying.push({ entry, from, targetEl, start: now, onArrive });
    return true;
  }

  drawPhoto(entry, x, y, rot, scale, alpha = 1) {
    const { ctx } = this;
    const size = 64 * scale;
    let w = size, h = size;
    const th = entry.thumb;
    if (th && th.width && th.height) {
      const ar = th.width / th.height;
      if (ar > 1) h = size / ar; else w = size * ar;
    } else { h = size * 0.75; }
    const b = 5 * scale; // borde blanco tipo foto impresa
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 14 * scale;
    ctx.shadowOffsetY = 4 * scale;
    ctx.fillStyle = '#fbfaf7';
    ctx.fillRect(-w / 2 - b, -h / 2 - b, w + 2 * b, h + 2 * b + (entry.item.kind === 'video' ? 0 : 3 * scale));
    ctx.shadowColor = 'transparent';
    if (th) {
      ctx.drawImage(th, -w / 2, -h / 2, w, h);
    } else {
      const g = ctx.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2);
      g.addColorStop(0, '#3b2f63'); g.addColorStop(1, '#6b3a5e');
      ctx.fillStyle = g; ctx.fillRect(-w / 2, -h / 2, w, h);
    }
    if (entry.item.kind === 'video') {
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.beginPath(); ctx.arc(0, 0, 12 * scale, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.moveTo(-4 * scale, -6 * scale); ctx.lineTo(7 * scale, 0); ctx.lineTo(-4 * scale, 6 * scale); ctx.fill();
    }
    ctx.restore();
  }

  loop(now) {
    const { ctx } = this;
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    for (let i = 0; i < this.pile.length; i++) {
      const p = this.pilePos(i, now);
      const age = Math.min(1, (now - this.pile[i].born) / 400);
      this.drawPhoto(this.pile[i], p.x, p.y, p.rot, 0.7 + 0.3 * age, age);
    }
    const still = [];
    for (const f of this.flying) {
      const t = Math.min(1, (now - f.start) / FLY_MS);
      const e = t * t * (1.6 - 0.6 * t); // empieza despacio y acelera
      const r = f.targetEl.getBoundingClientRect();
      const to = { x: r.left + r.width - 34, y: r.top + r.height / 2 };
      const cx = (f.from.x + to.x) / 2;
      const cy = Math.min(f.from.y, to.y) - 160; // arco curvo
      const x = (1 - e) ** 2 * f.from.x + 2 * (1 - e) * e * cx + e * e * to.x;
      const y = (1 - e) ** 2 * f.from.y + 2 * (1 - e) * e * cy + e * e * to.y;
      const scale = 1 - 0.65 * e;
      this.drawPhoto(f.entry, x, y, f.from.rot * (1 - e) + e * 0.2, scale, 1 - 0.3 * e);
      if (t >= 1) f.onArrive?.(); else still.push(f);
    }
    this.flying = still;
    requestAnimationFrame(this.loop);
  }
}

/** Miniatura de un vídeo: un fotograma cerca del principio (con límite de tiempo). */
export function videoThumb(file, timeoutMs = 4000) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    v.muted = true; v.preload = 'metadata'; v.src = url;
    let done = false;
    const finish = (val) => { if (done) return; done = true; URL.revokeObjectURL(url); v.removeAttribute('src'); v.load(); resolve(val); };
    const timer = setTimeout(() => finish({ thumb: null, duration: null }), timeoutMs);
    v.addEventListener('loadedmetadata', () => { v.currentTime = Math.min(1, (v.duration || 2) / 3); });
    v.addEventListener('seeked', async () => {
      try {
        const s = 160 / Math.max(v.videoWidth, v.videoHeight);
        const c = new OffscreenCanvas(Math.round(v.videoWidth * s) || 1, Math.round(v.videoHeight * s) || 1);
        c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
        const thumb = await createImageBitmap(c);
        clearTimeout(timer);
        finish({ thumb, duration: v.duration });
      } catch { clearTimeout(timer); finish({ thumb: null, duration: v.duration }); }
    });
    v.addEventListener('error', () => { clearTimeout(timer); finish({ thumb: null, duration: null }); });
  });
}
