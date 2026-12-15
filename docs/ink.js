"use strict";
// 펜 필기 칸. 종이(paper) 위에 캔버스를 덮고, data.strokes에 획을 저장한다.
// pen: { tool, penColor, hlColor, width } 현재 도구 상태
window.makeInk = ({ pen, paperWidth, zoom, onCommit }) => {
  const drawStroke = (ctx, s) => {
    const p = s.p, n = p.length / 3, w = s.w || 1;
    ctx.save();
    ctx.strokeStyle = ctx.fillStyle = s.c;
    ctx.lineCap = ctx.lineJoin = "round";
    if (s.t === "hl") {
      ctx.globalAlpha = 0.35; ctx.lineWidth = 24 * w;
      ctx.beginPath(); ctx.moveTo(p[0], p[1]);
      for (let i = 1; i < n; i++) ctx.lineTo(p[i * 3], p[i * 3 + 1]);
      if (n === 1) ctx.lineTo(p[0] + 0.1, p[1]);
      ctx.stroke();
    } else {
      const width = (i) => w * (1.3 + 2.6 * p[i * 3 + 2]);
      if (n === 1) { ctx.beginPath(); ctx.arc(p[0], p[1], width(0) / 2 + 0.4, 0, 7); ctx.fill(); }
      let mx = p[0], my = p[1];
      for (let i = 1; i < n; i++) {
        const x0 = p[i * 3 - 3], y0 = p[i * 3 - 2], x1 = p[i * 3], y1 = p[i * 3 + 1], last = i === n - 1;
        const ex = last ? x1 : (x0 + x1) / 2, ey = last ? y1 : (y0 + y1) / 2;
        ctx.lineWidth = width(i);
        ctx.beginPath(); ctx.moveTo(mx, my); ctx.quadraticCurveTo(x0, y0, ex, ey); ctx.stroke();
        mx = ex; my = ey;
      }
    }
    ctx.restore();
  };
  const hit = (s, x, y) => {
    const reach = s.t === "hl" ? 12 * (s.w || 1) + 3 : 9, p = s.p;
    if (p.length === 3) return Math.hypot(x - p[0], y - p[1]) < reach;
    for (let i = 3; i < p.length; i += 3) {
      const ax = p[i - 3], ay = p[i - 2], dx = p[i] - ax, dy = p[i + 1] - ay, l = dx * dx + dy * dy;
      const t = l ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l)) : 0;
      if (Math.hypot(x - ax - t * dx, y - ay - t * dy) < reach) return true;
    }
    return false;
  };

  // 형광펜은 시작점에서 지금 위치까지 곧은 선. 조금 기울면 수평으로 맞춘다.
  // 어느 문장을 칠했는지 찾을 수 있게 선 위에 10px마다 점을 둔다.
  const straight = (x0, y0, x, y, pr) => {
    if (Math.abs(y - y0) < Math.max(14, Math.abs(x - x0) * 0.25)) y = y0;
    const n = Math.max(1, Math.round(Math.hypot(x - x0, y - y0) / 10)), p = [x0, y0, pr];
    const f = (v) => Math.round(v * 10) / 10;
    for (let i = 1; i <= n; i++) p.push(f(x0 + (x - x0) * i / n), f(y0 + (y - y0) * i / n), pr);
    return p;
  };

  return class Ink {
    constructor(paper, data, onChange) {
      this.paper = paper; this.data = data; this.onChange = onChange;
      this.undo = []; this.redo = []; this.active = null; this.frame = 0;
      this.fit = document.createElement("div"); this.fit.className = "fit"; this.fit.append(paper);
      this.base = document.createElement("canvas");
      this.live = document.createElement("canvas"); this.live.className = "live";
      this.bctx = this.base.getContext("2d"); this.lctx = this.live.getContext("2d");
      paper.append(this.base, this.live);
      const on = (t, f, o) => this.live.addEventListener(t, f, o);
      on("pointerdown", (e) => this.down(e));
      on("pointermove", (e) => this.move(e));
      on("pointerup", (e) => this.up(e));
      on("pointercancel", (e) => this.up(e));
      on("contextmenu", (e) => e.preventDefault());
      // 펜으로 쓰는 동안에만 스크롤을 막는다. 손가락은 그대로 화면을 넘긴다.
      for (const t of ["touchstart", "touchmove"])
        on(t, (e) => { if (this.active && e.cancelable) e.preventDefault(); }, { passive: false });
    }
    layout() {
      if (this.active || !this.fit.isConnected) return;
      const sc = Math.min(this.fit.clientWidth / paperWidth, 1.4);
      const h = this.paper.offsetHeight;
      this.paper.style.transform = `scale(${sc})`;
      this.fit.style.height = h * sc + 2 + "px";
      this.px = Math.min(3, Math.max(1, Math.min(2, sc * devicePixelRatio) * zoom()));
      this.base.width = Math.round(paperWidth * this.px); this.base.height = Math.round(h * this.px);
      this.live.width = this.live.height = 1;  // 쓰는 중인 획을 그릴 자리. 종이가 많아도 가볍게, 펜을 댈 때 키운다
      for (const c of [this.base, this.live]) {
        c.style.width = paperWidth + "px"; c.style.height = h + "px";
      }
      this.draw();
    }
    wipe(ctx) {
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, this.base.width, this.base.height);
      ctx.setTransform(this.px, 0, 0, this.px, 0, 0);
    }
    draw() {
      const list = this.data.strokes;
      this.wipe(this.bctx);
      for (const s of list) if (s.t === "hl") drawStroke(this.bctx, s);
      for (const s of list) if (s.t !== "hl") drawStroke(this.bctx, s);
    }
    ratio() { return this.live.getBoundingClientRect().width / paperWidth; }   // 화면에서 실제로 보이는 배율
    point(e) {
      const r = this.live.getBoundingClientRect(), k = this.ratio(), f = (v) => Math.round(v * 10) / 10;
      return [f((e.clientX - r.left) / k), f((e.clientY - r.top) / k),
        e.pointerType === "pen" && e.pressure ? Math.round(e.pressure * 100) / 100 : 0.5];
    }
    erase(x, y) {
      const keep = this.data.strokes.filter((s) => !hit(s, x, y));
      if (keep.length !== this.data.strokes.length) { this.data.strokes = keep; this.draw(); }
    }
    down(e) {
      const ok = e.pointerType === "pen" || (e.pointerType === "mouse" && e.button === 0);
      if (!ok || this.active || pen.tool === "type") return;
      e.preventDefault();
      try { this.live.setPointerCapture(e.pointerId); } catch { /* 포인터가 이미 끝난 경우 */ }
      // S펜 버튼을 누르고 있으면 잠시 지우개가 된다
      const erasing = pen.tool === "erase" || (e.pointerType === "pen" && (e.buttons & 34) !== 0);
      const [x, y, pr] = this.point(e), hl = pen.tool === "hl";
      this.active = { id: e.pointerId, erasing, before: this.data.strokes };
      if (this.live.width !== this.base.width) { this.live.width = this.base.width; this.live.height = this.base.height; }
      if (erasing) this.erase(x, y);
      else { this.active.s = { t: hl ? "hl" : "pen", c: hl ? pen.hlColor : pen.penColor, w: pen.width, p: [x, y, pr] }; this.paint(); }
    }
    paint() {
      this.frame ||= requestAnimationFrame(() => {
        this.frame = 0; this.wipe(this.lctx);
        if (this.active && this.active.s) drawStroke(this.lctx, this.active.s);
      });
    }
    move(e) {
      const a = this.active;
      if (!a || e.pointerId !== a.id) return;
      const list = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
      for (const ev of list.length ? list : [e]) {
        const [x, y, pr] = this.point(ev);
        if (a.erasing) { this.erase(x, y); continue; }
        const p = a.s.p, n = p.length;
        if (a.s.t === "hl") { a.s.p = straight(p[0], p[1], x, y, p[2]); continue; }
        if (Math.hypot(x - p[n - 3], y - p[n - 2]) >= 0.8) p.push(x, y, pr);
      }
      if (!a.erasing) this.paint();
    }
    up(e) {
      const a = this.active;
      if (!a || e.pointerId !== a.id) return;
      this.active = null;
      if (a.s) { this.data.strokes = [...a.before, a.s]; this.draw(); this.wipe(this.lctx); }
      if (this.data.strokes !== a.before) { this.undo.push(a.before); this.redo = []; this.commit(); }
    }
    commit() { this.onChange(); onCommit(this); }
    step(from, to) {
      if (!from.length || this.active) return;
      to.push(this.data.strokes); this.data.strokes = from.pop();
      this.draw(); this.commit();
    }
  };
};
