"use strict";
(() => {
  const PASSAGES = window.PASSAGES;
  const PEN = [["검정", "#1d2433"], ["파랑", "#1f4fbf"], ["빨강", "#c62f2f"]];
  const HL = [["헷갈림", "#ffd21f"], ["중요함", "#58cf7c"]];
  const WIDTHS = [["가늘게", 0.65], ["보통", 1], ["굵게", 1.5]];
  const COVERS = { 심리: "#5a63b8", 우주: "#263252", 경제: "#2e7d62", 범죄: "#a8443c", AI: "#b9741a",
    생물: "#4d7f3a", 역사: "#7a5636", 환경: "#1f7a80", "몸과 뇌": "#a8486f", 언어: "#46698f", 예술: "#7d4a94", 사회: "#5c6470" };
  const STEPS = [["review", "문장 복습"], ["read", "읽기"], ["recall", "가리고 설명"], ["focus", "집중 학습"], ["reread", "다시 읽기"], ["cards", "새 문장"]];
  const CAUSES = ["안 막힘", "단어", "문장 구조", "논리", "배경지식"];
  const GAPS = [1, 3, 7, 14, 30];              // 맞힐 때마다 늘어나는 복습 간격(일)
  const MAX = 100;                             // 하루에 복습할 문장 수

  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, ...kids) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    n.append(...kids.filter((k) => k != null));
    return n;
  };
  const ICONS = {
    next: "M9 5l7 7-7 7", check: "M5 12.5l4.5 4.5L19 7.5", close: "M6.5 6.5l11 11M17.5 6.5l-11 11", half: "M6 12h12",
    bulb: "M9 18h6M10 21h4M8.5 15a6 6 0 1 1 7 0c-.6.5-.8 1.2-.8 3H9.3c0-1.8-.2-2.5-.8-3z",
    eye: "M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 9.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6z",
    back: "M4 5v5h5M4.6 10a8 8 0 1 1-.6 4", plus: "M12 5v14M5 12h14"
  };
  const icon = (name) => {
    const ns = "http://www.w3.org/2000/svg", v = document.createElementNS(ns, "svg"), d = document.createElementNS(ns, "path");
    v.setAttribute("viewBox", "0 0 24 24"); v.setAttribute("aria-hidden", "true");
    d.setAttribute("d", ICONS[name]); v.append(d);
    return v;
  };
  // ic가 "next"면 글자 뒤에, 나머지는 글자 앞에 아이콘을 붙인다
  const btn = (text, fn, cls, ic) => {
    const b = el("button", cls, text);
    b.type = "button"; b.onclick = fn;
    if (ic) b[ic === "next" ? "append" : "prepend"](icon(ic));
    return b;
  };
  const day = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const plus = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return day(d); };
  let toastTimer;
  const toast = (msg, ms = 3500) => {
    $("toast").textContent = msg; $("toast").classList.add("on");
    clearTimeout(toastTimer); toastTimer = setTimeout(() => $("toast").classList.remove("on"), ms);
  };

  // 저장
  let dbPromise;
  const openDb = () => dbPromise ||= new Promise((ok, no) => {
    const r = indexedDB.open("english-note", 2);
    r.onupgradeneeded = () => {
      for (const s of ["meta", "sessions", "cards"])
        if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s);
    };
    r.onsuccess = () => { r.result.onversionchange = () => r.result.close(); ok(r.result); };
    r.onerror = () => no(r.error);
  });
  const tx = async (store, mode, fn) => {
    const db = await openDb();
    return new Promise((ok, no) => {
      const t = db.transaction(store, mode), q = fn(t.objectStore(store));
      t.oncomplete = () => ok(q.result);
      t.onerror = t.onabort = () => no(t.error);
    });
  };
  const load = (s, k) => tx(s, "readonly", (o) => (k ? o.get(k) : o.getAll()));
  const put = (s, k, v) => tx(s, "readwrite", (o) => o.put(v, k));

  let meta = { days: [], active: null, firstUse: Date.now(), lastBackup: 0, lastPassage: null };
  const sessions = new Map(), cards = new Map();
  let P, S, view = "home";                     // 지금 지문, 그 공부 기록, 보고 있는 화면
  const pending = new Map();
  let saveTimer;
  const saveState = (bad) => {
    $("saved").className = bad ? "saved bad" : "saved";
    if (bad) tuck(false);                      // 저장 실패는 바로 보여야 한다
    $("saved").textContent = bad ? "저장 안 됨" : "저장됨 ✓ " + new Date().toLocaleTimeString("ko-KR", { hour: "numeric", minute: "2-digit" });
  };
  const flush = async () => {
    clearTimeout(saveTimer);
    const jobs = [...pending];
    pending.clear();
    try {
      for (const [, [s, k, v]] of jobs) await put(s, k, v);
      if (jobs.length) saveState(false);
    } catch (e) {
      console.error(e);
      for (const [key, job] of jobs) if (!pending.has(key)) pending.set(key, job);
      saveState(true);
    }
  };
  const queue = (s, k, v) => { pending.set(s + "/" + k, [s, k, v]); clearTimeout(saveTimer); saveTimer = setTimeout(flush, 400); };
  const saveMeta = () => queue("meta", "meta", meta);
  const touch = () => { if (meta.active !== day()) { meta.active = day(); saveMeta(); } };   // 오늘 공부한 흔적
  const changed = () => { S.updatedAt = Date.now(); sessions.set(S.id, S); queue("sessions", S.id, S); touch(); };
  // 새 버전을 받으면 첫 화면에서 다시 연다. 공부하는 중에는 첫 화면으로 돌아올 때까지 기다린다.
  const sw = location.hostname === "localhost" ? null : navigator.serviceWorker;   // 개발 중에는 켜지 않는다
  let fresh = false;
  const refresh = async () => {
    if (!fresh || view !== "home" || $("menu").open) return;
    await flush();
    if (!pending.size) location.reload();
  };
  if (sw?.controller) sw.addEventListener("controllerchange", () => { fresh = true; refresh(); });
  let shownDay = day();
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) { flush(); return; }
    sw?.getRegistration().then((r) => r?.update()).catch(() => {});   // 앱으로 돌아올 때마다 새 버전이 있는지 본다
    if (shownDay !== day()) {             // 켜 둔 채 날짜가 바뀌면 오늘 할 것으로 새로 그린다
      shownDay = day();
      if (view === "home" || view === "review") go("home");
    }
  });
  window.addEventListener("pagehide", flush);

  const pad = () => ({ strokes: [], text: "" });
  const blank = (id) => ({ id, step: "read", read: pad(), marks: { hard: [], key: [] }, recall: pad(), checked: false, points: {}, picks: [], manual: false, focus: {}, doneOn: null, updatedAt: 0 });
  const wrote = (p) => p.strokes.length > 0 || p.text.trim() !== "";

  // 필기 도구
  const pen = { tool: "hl", penColor: PEN[0][1], hlColor: HL[0][1], width: 1 };
  let writeTool = "pen", pads = [], lastPad = null;
  const Ink = window.makeInk({
    pen, paperWidth: 1100, zoom: () => zoom,
    onStart: () => tuck(true),
    onCommit: (ink) => { lastPad = ink; drawTools(); },
    onLocked: () => toast("처음 해석은 보기만 할 수 있어요.")
  });
  const ink = (paper, data, onChange) => { const i = new Ink(paper, data, onChange); pads.push(i); return i; };
  const layoutAll = () => pads.forEach((p) => p.layout());
  $("undo").onclick = () => lastPad && lastPad.step(lastPad.undo, lastPad.redo);
  $("redo").onclick = () => lastPad && lastPad.step(lastPad.redo, lastPad.undo);
  document.addEventListener("keydown", (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.target.tagName === "TEXTAREA") return;
    const k = e.key.toLowerCase();
    if (k === "z" && !e.shiftKey) { e.preventDefault(); $("undo").click(); }
    else if (k === "y" || (k === "z" && e.shiftKey)) { e.preventDefault(); $("redo").click(); }
  });
  const drawTools = () => {
    const inks = ["read", "recall", "focus"].includes(view);
    $("tools").hidden = !isNote(view);
    $("tools").classList.toggle("bare", !inks);   // 펜이 없는 화면에는 잠금만 남긴다
    document.body.classList.toggle("typing", inks && pen.tool === "type");
    for (const b of $("tools").querySelectorAll("[data-tool]")) {
      b.hidden = b.dataset.tool === (view === "read" ? "type" : "hl");
      b.setAttribute("aria-pressed", b.dataset.tool === pen.tool);
    }
    const key = pen.tool === "hl" ? "hlColor" : "penColor";
    const set = pen.tool === "hl" ? HL : pen.tool === "pen" ? PEN : [];
    $("colors").replaceChildren(...set.map(([name, c]) => {
      const b = btn(pen.tool === "hl" ? name : "", () => { pen[key] = c; drawTools(); });
      b.setAttribute("aria-label", name);
      b.style.setProperty("--c", c);
      b.setAttribute("aria-pressed", c === pen[key]);
      return b;
    }));
    $("widths").replaceChildren(...(set.length ? WIDTHS : []).map(([name, v]) => {
      const b = btn("", () => { pen.width = v; drawTools(); });
      b.setAttribute("aria-label", name);
      b.style.setProperty("--h", (pen.tool === "hl" ? 9 : 4) * v + "px");
      b.setAttribute("aria-pressed", v === pen.width);
      return b;
    }));
    $("undo").disabled = !lastPad || !lastPad.undo.length;
    $("redo").disabled = !lastPad || !lastPad.redo.length;
  };
  $("tools").addEventListener("click", (e) => {
    const b = e.target.closest("[data-tool]");
    if (!b) return;
    pen.tool = b.dataset.tool;
    if (view !== "read" && pen.tool !== "erase") writeTool = pen.tool;
    drawTools();
  });

  // 공통 조각
  const head = (title, lead) => [el("h1", "", title), el("p", "lead", lead)];
  const foot = (...b) => el("div", "foot", ...b);
  const plain = (en) => en.replaceAll(" / ", " ");   // 지문에 넣어 둔 끊어 읽기 표시를 뺀다
  const passageText = (numbers) => {
    const p = el("p", "en"); p.lang = "en";
    P.sentences.forEach((s, i) => {
      const span = el("span", "", numbers ? el("sup", "", String(i + 1)) : null, plain(s[0]));
      span.dataset.s = i + 1;
      p.append(span, " ");
    });
    return p;
  };
  const textArea = (cls, label, data) => {
    const ta = el("textarea");
    ta.setAttribute("aria-label", label); ta.value = data.text;
    ta.oninput = () => { data.text = ta.value; changed(); };
    return el("div", cls, ta);
  };
  // 문장 속 [ ] 부분을 빈칸이나 강조로 바꾼다
  const sentence = (src, mode) => {
    const box = el("span"); box.lang = "en";
    for (const part of src.split(/(\[[^\]]*\])/))
      box.append(!part.startsWith("[") ? part : mode === "blank" ? "______" : el("mark", "", part.slice(1, -1)));
    return box;
  };

  // 문서함
  let topic = null, from = "home";             // 열어 둔 폴더, 노트를 연 화면
  const TOPICS = [...new Set(PASSAGES.map((p) => p.topic))];
  const started = (p) => !!sessions.get(p.id)?.updatedAt, done = (p) => !!sessions.get(p.id)?.doneOn;
  const open = (p) => { from = view; openPassage(p.id); go(S.step); };
  const info = (p) => {
    const s = sessions.get(p.id);
    return !started(p) ? "새 지문" : s.doneOn ? `${+s.doneOn.slice(5, 7)}월 ${+s.doneOn.slice(8)}일 완료` : `${STEPS.find(([k]) => k === s.step)[1]} 하는 중`;
  };
  const cover = (p) => {
    const title = el("b", "", p.title), c = el("div", "cover", title, p.topic);
    title.lang = "en";
    if (done(p)) c.append(el("span", "badge", icon("check")));
    else if (started(p)) c.append(el("span", "badge doing", "하는 중"));
    c.style.setProperty("--c", COVERS[p.topic] || "#555");
    return c;
  };
  // 하던 지문 → 가장 적게 읽은 주제의 새 지문 → 읽은 지 가장 오래된 지문
  const recommend = () => {
    const at = (p) => sessions.get(p.id).updatedAt;
    const doing = PASSAGES.filter((p) => started(p) && !done(p)).sort((a, b) => at(b) - at(a))[0];
    if (doing) return [doing, "이어서 하기"];
    const read = (t) => PASSAGES.filter((p) => p.topic === t && done(p)).length;
    const fresh = PASSAGES.filter((p) => !started(p)).sort((a, b) => read(a.topic) - read(b.topic))[0];
    if (fresh) return [fresh, "추천 지문"];
    return [[...PASSAGES].sort((a, b) => at(a) - at(b))[0], "다시 읽기 추천"];
  };
  const month = () => {                        // 이번 달 달력. 공부한 날을 채운다
    const now = new Date(), y = now.getFullYear(), m = now.getMonth();
    const grid = el("div", "month", ...[..."월화수목금토일"].map((x) => el("i", "", x)));
    for (let i = (new Date(y, m, 1).getDay() + 6) % 7; i > 0; i--) grid.append(el("span"));
    for (let i = 1; i <= new Date(y, m + 1, 0).getDate(); i++) {
      const d = day(new Date(y, m, i)), on = meta.days.includes(d);
      const x = el("span", (on ? "on" : "") + (d === day() ? " now" : ""), String(i));
      if (on) x.setAttribute("aria-label", `${i}일 공부함`);
      grid.append(x);
    }
    const n = meta.days.filter((d) => d.startsWith(day().slice(0, 7))).length;
    return el("section", "panel", el("h2", "", `${m + 1}월`, el("small", "", n ? `${n}일 공부했어요` : "오늘부터 시작해요")), grid);
  };
  const recent = () => {                       // 최근에 공부한 지문 세 개
    const at = (p) => sessions.get(p.id).updatedAt;
    const list = PASSAGES.filter(started).sort((a, b) => at(b) - at(a)), ended = PASSAGES.filter(done).length;
    const box = el("section", "panel", el("h2", "", "공부한 지문", el("small", "", `${PASSAGES.length}개 중 ${ended}개 완료`)));
    const bar = el("div", "bar", el("span")); bar.firstChild.style.width = ended / PASSAGES.length * 100 + "%";
    box.append(bar);
    for (const p of list.slice(0, 3)) {
      const b = btn("", () => open(p), "recent"), dot = el("i");
      dot.style.setProperty("--c", COVERS[p.topic] || "#555");
      b.append(dot, el("span", "", p.ask), el("small", "", info(p)));
      box.append(b);
    }
    if (!list.length) box.append(el("p", "lead", "지문을 공부하면 여기에 쌓입니다."));
    else if (cards.size) box.append(el("p", "lead", `담은 문장 ${cards.size}개, 완전히 외운 문장 ${[...cards.values()].filter((c) => !c.due).length}개`));
    return box;
  };
  const viewHome = (w) => {
    const n = due().today.length, [p, why] = recommend();
    const tile = (c, label, name, sub, fn) => {
      const b = btn("", fn, "tile");
      b.append(c, el("div", "", el("span", "label", label), el("strong", "", name), el("small", "", sub)));
      return b;
    };
    const date = new Date().toLocaleDateString("ko-KR", { month: "long", day: "numeric", weekday: "long" });
    w.append(el("div", "homehead", el("h1", "", "오늘", el("small", "", date)), btn(`전체보기 ${PASSAGES.length}`, () => go("all"), "", "next")));
    w.append(el("div", "today",
      tile(el("div", "cover review", "복습할 문장", el("b", "", String(n))), "복습", n ? `문장 ${n}개 복습하기` : "복습할 문장이 없어요",
        n ? "오늘 먼저 할 것" : doneToday() ? "오늘 복습은 다 했어요" : cards.size ? "담은 문장은 복습일에 다시 나와요" : "새 문장을 담으면 다음 날부터 나와요", () => go("review")),
      tile(cover(p), why, p.ask, `${p.topic} · ${info(p)}`, () => open(p)),
      month(), recent()));
  };
  const viewAll = (w) => {
    w.append(el("div", "homehead", el("h1", "", "전체보기")));
    w.append(el("div", "shelf", ...TOPICS.map((t) => {
      const list = PASSAGES.filter((p) => p.topic === t), b = btn("", () => { topic = t; go("topic"); }, "note");
      const f = el("div", "folder", el("b", "", String(list.length)));
      f.style.setProperty("--c", COVERS[t] || "#555");
      const ended = list.filter(done).length, bar = el("div", "bar", el("span"));
      bar.firstChild.style.width = ended / list.length * 100 + "%";
      b.append(f, el("strong", "", t), bar, el("small", "", ended === list.length ? "모두 완료" : `${ended} / ${list.length} 완료`));
      return b;
    })));
  };
  const viewTopic = (w) => {
    w.append(el("div", "homehead", el("h1", "", topic)));
    w.append(el("div", "shelf", ...PASSAGES.filter((p) => p.topic === topic).map((p) => {
      const b = btn("", () => open(p), "note");
      b.append(cover(p), el("strong", "", p.ask), el("small", "", info(p)));
      return b;
    })));
  };

  // 1. 문장 복습
  let turn = null;                             // 이번에 볼 문장 목록과 위치
  const doneToday = () => [...cards.values()].filter((c) => c.last === day()).length;
  const due = () => {
    const now = day(), list = [...cards.values()].filter((c) => c.due && c.due <= now);
    const recent = list.filter((c) => c.level < 2).sort((a, b) => a.level - b.level || a.due.localeCompare(b.due));
    const old = list.filter((c) => c.level >= 2).sort((a, b) => b.lapses - a.lapses || a.due.localeCompare(b.due));
    // 하루 분량을 넘는 문장은 내일로 넘긴다
    return { all: list.length, today: [...recent, ...old].slice(0, Math.max(0, MAX - doneToday())) };
  };
  const grade = (c, g) => {
    if (g === "ok") {
      c.due = c.level < GAPS.length ? plus(GAPS[c.level]) : null;   // 30일 뒤에도 맞히면 졸업
      c.level = Math.min(c.level + 1, GAPS.length);
    } else {
      if (g === "no") { c.level = 0; c.lapses++; }
      c.due = plus(1);
    }
    c.last = day(); c.updatedAt = Date.now();
    queue("cards", c.id, c); touch();
  };
  const viewReview = (w) => {
    turn ||= { list: due().today, i: 0 };
    const c = turn.list[turn.i];
    if (!c) {
      w.append(...head(doneToday() ? "오늘 복습을 마쳤습니다" : "오늘 복습할 문장이 없습니다",
        cards.size ? `지금까지 담은 문장은 ${cards.size}개입니다.` : "지문 공부를 마치고 '새 문장'을 담으면 내일부터 여기에 나옵니다."));
      return;
    }
    const how = ["빈칸에 들어갈 말은?", "영어로 문장 전체를 말하거나 써 보세요.", "이 표현을 넣어 내 이야기로 바꿔 말해 보세요."][Math.min(c.level, 2)];
    w.append(...head(`문장 복습 ${turn.i + 1} / ${turn.list.length}`, how));
    const box = el("section", "card", el("p", "ko", c.ko));
    if (c.level === 0) box.append(el("p", "q", sentence(c.en, "blank")));
    const ta = el("textarea"); ta.placeholder = "소리 내어 말해도 되고, 써도 됩니다"; ta.setAttribute("aria-label", "내 답");
    const show = foot(btn("정답 보기", () => {
      const pick = (g) => () => { grade(c, g); turn.i++; render(); if (turn.i === turn.list.length) finish("복습 끝!"); };
      show.replaceWith(el("p", "q", sentence(c.en, "mark")),
        el("div", "grades", btn("틀림", pick("no"), "bad", "close"), btn("애매함", pick("mid"), "soso", "half"), btn("맞음", pick("ok"), "good", "check")));
    }, "primary", "eye"));
    box.append(ta, show);
    w.append(box);
  };

  // 2. 읽기
  const findMarks = (pad) => {                 // 형광펜이 지나간 문장 번호를 찾는다
    const o = pad.paper.getBoundingClientRect(), k = pad.ratio();
    const spans = [...pad.paper.querySelectorAll("[data-s]")].map((n) => [+n.dataset.s,
      [...n.getClientRects()].map((r) => [(r.left - o.left) / k - 3, (r.top - o.top) / k - 12, (r.right - o.left) / k + 3, (r.bottom - o.top) / k + 12])]);
    const out = { hard: new Set(), key: new Set() };
    for (const s of pad.data.strokes) {
      if (s.t !== "hl") continue;
      const n = s.p.length / 3, count = new Map();
      for (let i = 0; i < n; i++) {
        const x = s.p[i * 3], y = s.p[i * 3 + 1];
        for (const [num, rects] of spans)
          if (rects.some((r) => x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3])) count.set(num, (count.get(num) || 0) + 1);
      }
      for (const [num, c] of count) if (c / n >= 0.3) out[s.c === HL[0][1] ? "hard" : "key"].add(num);
    }
    const sort = (x) => [...x].sort((a, b) => a - b);
    return { hard: sort(out.hard), key: sort(out.key) };
  };
  const viewRead = (w) => {
    w.append(...head("통째로 읽기", "먼저 펜 없이 끝까지 읽어 보세요. 그다음 헷갈리는 곳은 노랑, 중요한 곳은 초록으로 칠합니다. 메모는 자유입니다."));
    const pad = ink(el("article", "paper passage", el("h2", "", P.title), passageText(true)), S.read,
      () => { S.marks = findMarks(pad); changed(); });
    w.append(pad.fit);
  };

  // 3. 가리고 설명
  const viewRecall = (w) => {
    w.append(...head("안 보고 대충 설명하기", "무슨 이야기였는지, 왜 그런지, 결론은 무엇인지 3~5문장으로 써 보세요. 한국어도 괜찮습니다."));
    w.append(ink(el("article", "paper", textArea("area big", "내 설명", S.recall)), S.recall, changed).fit);
    if (!S.checked) {
      w.append(foot(btn("핵심과 비교하기", () => {
        if (!wrote(S.recall)) { toast("한 문장이라도 먼저 적어 주세요."); return; }
        S.checked = true; changed(); render(true);
      }, "primary", "next")));
      return;
    }
    const box = el("section", "block", el("h2", "", "내 설명에 들어 있나요?"), el("p", "lead", "빠졌거나 다르게 이해한 내용은 집중 학습으로 이어집니다."));
    P.points.forEach(([text], i) => {
      const set = (v) => { S.points[i] = v; changed(); paint(); };
      const yes = btn("들어 있음", () => set(true), "good", "check"), no = btn("빠짐·다름", () => set(false), "bad", "close");
      const paint = () => { yes.setAttribute("aria-pressed", S.points[i] === true); no.setAttribute("aria-pressed", S.points[i] === false); };
      paint();
      box.append(el("div", "line", el("p", "", text), el("div", "pair", yes, no)));
    });
    w.append(box);
  };

  // 4. 집중 학습
  const gaps = () => P.points.filter((_, i) => S.points[i] === false).map(([, s]) => s);
  const reason = (n) => {
    const miss = gaps().includes(n), hard = S.marks.hard.includes(n);
    return hard && miss ? "내가 헷갈린 문장이고, 설명에서도 빠졌어요" : hard ? "내가 헷갈린다고 표시했어요"
      : miss ? "표시하지 않았지만 설명에서 빠졌어요" : P.hard.includes(n) ? "헷갈리기 쉬운 문장이에요" : "직접 골랐어요";
  };
  const autoPick = () => {                     // 내가 칠한 문장 3개 + 설명에서 빠진 문장 2개
    if (S.manual || S.picks.some((n) => S.focus[n] && (wrote(S.focus[n]) || S.focus[n].stage))) return;
    const pick = S.marks.hard.slice(0, 3);
    const add = (list, max) => { for (const n of list) if (max > 0 && !pick.includes(n)) { pick.push(n); max--; } };
    add(gaps(), 2);
    if (pick.length < 2) add(P.hard, 2 - pick.length);
    S.picks = pick.sort((a, b) => a - b);
  };
  const viewFocus = (w) => {
    autoPick();
    w.append(...head("고른 문장만 자세히", "끊어 읽고 해석을 적은 뒤 힌트를 보세요. 다시 고친 다음 정답을 확인합니다."));
    w.append(el("div", "chips", "공부할 문장", ...P.sentences.map((_, i) => {
      const n = i + 1, on = S.picks.includes(n), b = btn(String(n), () => {
        S.manual = true;
        S.picks = on ? S.picks.filter((x) => x !== n) : [...S.picks, n].sort((a, c) => a - c);
        changed(); render(true);
      });
      b.className = "dot"; b.setAttribute("aria-pressed", on); b.setAttribute("aria-label", `${n}번 문장`);
      return b;
    })));
    for (const n of S.picks) w.append(focusCard(n));
  };
  const focusCard = (n) => {
    const [en, hint, ko, why, tag, words] = P.sentences[n - 1];
    const F = S.focus[n] ||= { ...pad(), stage: 0, first: null, cause: null };
    const line = el("p", "en", plain(en)); line.lang = "en";
    const area = textArea("area", `${n}번 해석`, F), ta = area.firstChild;
    const sheet = ink(el("article", "paper", line, area), F, changed);
    const more = el("div", "answer");
    const paint = () => {
      more.replaceChildren();
      const row = (name, cls, ...text) => more.append(el("div", "row " + cls, el("b", "", name), el("p", "", ...text)));
      if (F.stage >= 1) row("힌트", F.stage > 1 ? "past" : "", hint);
      if (F.stage >= 2) {
        row("끊어 읽기", "cut", ...en.split(" / ").flatMap((t, i) => i ? [el("i", "", " / "), t] : [t]));
        row("단어", "words", ...words.split(" · ").map((w) => {
          const at = w.search(/(?<= )(?=[~(]|\S*[가-힣])/);   // 여기부터 한국어 뜻
          return el("span", "", el("b", "", w.slice(0, at)), w.slice(at));
        }));
        row("해석", "main", ko);
        row("구조", "", el("span", "label", tag), why);
      }
      const acts = el("div", "chips");
      if (F.stage === 0) acts.append(btn("힌트 보기", () => {
        if (!wrote(F)) { toast("먼저 표시하거나 해석을 적어 주세요."); return; }
        F.first = { strokes: F.strokes, text: F.text }; F.stage = 1;
        pen.penColor = PEN[2][1]; changed(); paint(); drawTools();
        toast("힌트를 보고 빨간 펜으로 고쳐 보세요.");
      }, "primary", "bulb"));
      if (F.stage === 1) acts.append(btn("정답과 이유 보기", () => { F.stage = 2; changed(); paint(); }, "primary", "eye"));
      if (F.first) acts.append(btn(sheet.locked ? "지금 해석 보기" : "처음 해석 보기", () => {
        sheet.locked = sheet.locked ? null : F.first.strokes;
        ta.value = sheet.locked ? F.first.text : F.text; ta.readOnly = !!sheet.locked;
        sheet.draw(); paint();
      }, "", "back"));
      if (F.stage === 2) {
        const why = el("div", "chips");
        for (const c of CAUSES) {
          const b = btn(c, () => { F.cause = c; changed(); paint(); }, "tag");
          b.setAttribute("aria-pressed", F.cause === c); why.append(b);
        }
        more.append(el("div", "row cause", el("b", "", "막힌 이유"), why));
      }
      more.append(acts);
    };
    paint();
    return el("section", "focus", el("header", "", el("b", "", `${n}번 문장`), el("span", "why", reason(n))), sheet.fit, more);
  };

  // 5. 다시 읽기
  const viewReread = (w) => {
    w.append(...head("번역하지 않고 다시 읽기", "한국어로 옮기지 말고 영어 순서대로 내용을 떠올리며 끝까지 읽어 보세요."));
    const all = el("section", "block", el("h2", "", "전체 해석"), ...P.sentences.map((s) => el("p", "", s[2])));
    all.hidden = true;
    const b = btn("전체 해석 보기", () => { all.hidden = !all.hidden; b.lastChild.textContent = all.hidden ? "전체 해석 보기" : "전체 해석 가리기"; }, "", "eye");
    w.append(el("article", "block clean", passageText(false)), foot(b), all);
  };

  // 6. 새 문장
  const viewCards = (w) => {
    const every = P.cards.map(([en, ko], i) => ({ id: `${P.id}/${i}`, en, ko }));
    const mine = every.filter((c) => cards.has(c.id)), backlog = due().all;
    const list = mine.length ? mine : every.slice(0, backlog > MAX ? 5 : 10);
    w.append(...head(`오늘의 문장 ${list.length}개`, mine.length ? "담아 둔 문장입니다. 담은 다음 날부터 '문장 복습'에 나옵니다."
      : list.length === 5 ? `복습할 문장이 ${backlog}개 밀려 있어 오늘은 5개만 권합니다.` : "소리 내어 세 번씩 읽고 담아 두세요. 내일부터 복습에 나옵니다."));
    w.append(el("section", "block", ...list.map((c, i) =>
      el("div", "sent", el("b", "", String(i + 1)), el("div", "e", sentence(c.en, "mark")), el("div", "k", c.ko)))));
    if (mine.length) {                         // 예전에 끝낸 지문을 다시 공부한 날
      if (!meta.days.includes(day())) w.append(foot(btn("오늘 공부 끝", () => finish("수고했어요!"), "primary", "check")));
      return;
    }
    w.append(foot(btn("이 문장들 담기", () => {
      for (const { id, en, ko } of list) {
        const c = { id, en, ko, level: 0, lapses: 0, due: plus(1), last: null, updatedAt: Date.now() };
        cards.set(id, c); queue("cards", id, c);
      }
      S.doneOn = day(); changed(); finish(`${list.length}문장을 담았어요.`);
    }, "primary", "plus")));
  };

  // 화면 이동
  const VIEWS = { home: viewHome, all: viewAll, topic: viewTopic, review: viewReview, read: viewRead, recall: viewRecall, focus: viewFocus, reread: viewReread, cards: viewCards };
  const isNote = (v) => v !== "review" && STEPS.some(([k]) => k === v);
  const parent = () => isNote(view) ? from : view === "topic" ? "all" : "home";
  const header = () => {
    const inNote = isNote(view), up = parent();
    $("back").lastChild.textContent = up === "topic" ? topic : up === "all" ? "전체보기" : "처음";
    $("back").hidden = view === "home";
    $("steps").hidden = !inNote;
    $("docTitle").textContent = inNote ? P.ask : view === "review" ? "문장 복습" : view === "home" ? "English Note" : "";
    $("steps").replaceChildren(...STEPS.slice(1).map(([k, name]) => {
      const b = btn(name, () => go(k));
      if (k === view) b.setAttribute("aria-current", "step");
      return b;
    }));
    const set = new Set(meta.days), d = new Date();
    if (!set.has(day(d))) d.setDate(d.getDate() - 1);
    let run = 0;
    while (set.has(day(d))) { run++; d.setDate(d.getDate() - 1); }
    $("streak").textContent = run ? `${run}일 연속` : "";
    return run;
  };
  // 아래쪽에서 쓰거나 화면을 내리면 제목과 단계 탭을 위로 올리고 필기 도구만 남긴다
  let hide = 0, lastTop = 0;                   // 올라가는 높이, 마지막으로 본 스크롤 위치
  const tuck = (up) => $("top").classList.toggle("tucked", up && isNote(view) && $("main").scrollTop > hide);
  const measureTop = () => {
    const h = $("top").offsetHeight;
    hide = $("tools").hidden ? h : $("tools").offsetTop;
    document.body.style.setProperty("--bar", h + "px");
    document.body.style.setProperty("--tuck", hide + "px");
  };
  $("main").addEventListener("scroll", () => {
    const y = $("main").scrollTop;
    if (pinch) { lastTop = y; return; }
    if (y > hide && Math.abs(y - lastTop) < 24) return;
    tuck(y > lastTop); lastTop = y;
  });

  // 노트 화면 확대. 브라우저 확대를 쓰면 도구 줄까지 커지므로 본문만 키운다.
  // 글자 크기가 아니라 다 그린 화면을 키우는 것이라 줄바꿈과 필기 위치가 달라지지 않는다.
  let zoom = 1, kept = 1, pinch = null;        // 지금 크기, 잠가 둔 크기, 벌리는 중인 손가락
  const fitStage = () => {
    const stage = $("main").firstChild, w = stage && stage.firstChild, on = zoom > 1;
    if (!w) return;
    const base = Math.min(1100, $("main").clientWidth - 32);
    $("main").classList.toggle("zoomed", on);
    w.style.width = on ? base + "px" : "";
    w.style.margin = on ? "0" : "";
    w.style.transform = on ? `scale(${zoom})` : "";
    stage.style.width = on ? base * zoom + "px" : "";
    stage.style.height = on ? w.offsetHeight * zoom + "px" : "";
  };
  const stageSize = new ResizeObserver(() => { if (zoom > 1) fitStage(); });
  // (x, y)에 보이던 내용이 (toX, toY)로 오도록 크기를 바꾼다
  const zoomAt = (z, x, y, toX = x, toY = y) => {
    const main = $("main"), w = main.firstChild.firstChild, a = w.getBoundingClientRect(), old = zoom;
    const cx = (x - a.left) / old, cy = (y - a.top) / old;
    zoom = Math.min(3, Math.max(1, z));
    fitStage();
    const b = w.getBoundingClientRect();
    main.scrollLeft += b.left + cx * zoom - toX; main.scrollTop += b.top + cy * zoom - toY;
  };
  const zoomEnd = () => {
    if (zoom < 1.05) { zoom = 1; fitStage(); }
    layoutAll();                               // 커진 크기에 맞춰 필기를 또렷하게 다시 그린다
    toast(Math.round(zoom * 100) + "%", 900);
  };
  const locked = () => $("lock").getAttribute("aria-pressed") === "true";
  $("lock").onclick = () => {
    $("lock").setAttribute("aria-pressed", !locked());
    kept = zoom;
    toast(locked() ? "잠갔어요. 확대되지 않아요." : "잠금을 풀었어요. 두 손가락으로 확대할 수 있어요.");
  };
  const fingers = (e) => {
    const [a, b] = e.touches;
    return { x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2, d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) };
  };
  const pinchEnd = () => {
    if (!pinch) return;
    pinch = null; $("main").style.overflow = "";
    zoomEnd();
  };
  $("main").addEventListener("touchstart", (e) => {
    if (e.touches.length !== 2) { pinchEnd(); return; }
    if (!isNote(view) || locked() || pads.some((p) => p.active)) return;
    pinch = { ...fingers(e), z: zoom };
    pinch.d0 = Math.max(pinch.d, 1);
    $("main").style.overflow = "hidden";       // 확대하는 동안 손가락 스크롤이 끼어들지 않게 한다
  }, { passive: true });
  $("main").addEventListener("touchmove", (e) => {
    if (!pinch || e.touches.length !== 2) return;
    if (e.cancelable) e.preventDefault();
    const f = fingers(e);
    zoomAt(pinch.z * f.d / pinch.d0, pinch.x, pinch.y, f.x, f.y);
    pinch.x = f.x; pinch.y = f.y;
  }, { passive: false });
  for (const t of ["touchend", "touchcancel"]) $("main").addEventListener(t, pinchEnd);
  let wheelTimer;
  $("main").addEventListener("wheel", (e) => { // PC에서는 Ctrl을 누른 채 휠
    if (!e.ctrlKey || !isNote(view)) return;
    e.preventDefault();
    if (locked()) return;
    zoomAt(zoom * Math.exp(-e.deltaY / 400), e.clientX, e.clientY);
    clearTimeout(wheelTimer); wheelTimer = setTimeout(zoomEnd, 200);
  }, { passive: false });

  const render = (keepScroll) => {
    const left = $("main").scrollLeft;
    if (!isNote(view)) zoom = 1;
    else if (!keepScroll) zoom = locked() ? kept : 1;
    const top = $("main").scrollTop, w = el("div", "wrap");
    pads = []; lastPad = null;
    VIEWS[view](w);
    $("main").replaceChildren(el("div", "stage", w));
    stageSize.disconnect(); stageSize.observe(w);
    header(); drawTools(); measureTop(); fitStage(); layoutAll(); fitStage();
    $("main").scrollTop = keepScroll ? top : 0;
    $("main").scrollLeft = keepScroll ? left : 0;
    if (!keepScroll) { tuck(false); lastTop = 0; }
  };
  // 탭의 뒤로 가기를 누르면 앱이 닫히지 않고 한 단계 위로 가게 한다
  let held = false, skip = false;
  const holdBack = () => {
    if (view !== "home" && !held) { held = true; history.pushState(null, ""); }
    else if (view === "home" && held) { held = false; skip = true; history.back(); }
  };
  window.addEventListener("popstate", () => {
    if (skip) { skip = false; return; }
    held = false;
    if ($("menu").open) { $("menu").close(); holdBack(); }
    else if (view !== "home") go(parent());
  });
  const go = (step) => {
    if (pads.some((p) => p.active)) return;
    view = step;
    holdBack();
    if (step === "review") turn = null;
    else if (isNote(step) && S.step !== step) { S.step = step; if (S.updatedAt) queue("sessions", S.id, S); }
    pen.tool = step === "read" ? "hl" : writeTool;
    if (step === "recall") pen.penColor = PEN[0][1];
    render();
    refresh();
  };
  const openPassage = (id) => {
    P = PASSAGES.find((p) => p.id === id) || PASSAGES[0];
    S = sessions.get(P.id) || blank(P.id);
    if (meta.lastPassage !== P.id) { meta.lastPassage = P.id; saveMeta(); }
  };
  $("back").onclick = () => go(parent());

  const finish = async (msg) => {             // 오늘을 공부한 날로 남긴다
    const d = day();
    if (meta.active !== d) { toast("오늘 공부한 흔적을 남긴 뒤 눌러 주세요."); return; }
    if (!meta.days.includes(d)) meta.days.push(d);
    saveMeta();
    await flush();
    render(true);
    const run = header();
    if (Date.now() - (meta.lastBackup || meta.firstUse) > 7 * 864e5) { openMenu(); toast("마지막 백업이 7일을 넘었어요. 파일로 내보내 두세요.", 5000); }
    else toast(`${msg} 오늘 공부 완료, ${run}일 연속입니다.`);
  };

  // 백업·설정
  const openMenu = () => {
    $("backupInfo").textContent = meta.lastBackup ? "마지막 백업: " + new Date(meta.lastBackup).toLocaleString("ko-KR") : "아직 백업한 적이 없습니다.";
    $("menu").showModal();
  };
  $("menuBtn").onclick = openMenu;
  $("export").onclick = async () => {
    await flush();
    const data = { app: "english-note", version: 2, exportedAt: Date.now(), days: meta.days, sessions: [...sessions.values()], cards: [...cards.values()] };
    const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: "application/json" }));
    const a = el("a"); a.href = url; a.download = `english-note-${day()}.json`;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    meta.lastBackup = Date.now(); saveMeta();
    $("menu").close();
    toast("백업 파일을 내보냈습니다. 구글 드라이브 같은 곳에도 보관해 두세요.");
  };

  const isObj = (o) => o !== null && typeof o === "object" && !Array.isArray(o);
  const isDay = (d) => typeof d === "string" && /^\d{4}-\d\d-\d\d$/.test(d);
  const okPad = (p) => isObj(p) && typeof p.text === "string" && Array.isArray(p.strokes) && p.strokes.every((s) =>
    isObj(s) && ["pen", "hl"].includes(s.t) && /^#[0-9a-f]{6}$/i.test(s.c) && (s.w === undefined || Number.isFinite(s.w)) && Array.isArray(s.p) && s.p.length >= 3 && s.p.length % 3 === 0 && s.p.every(Number.isFinite));
  const okNums = (max, a) => Array.isArray(a) && a.every((n) => Number.isInteger(n) && n >= 1 && n <= max);
  const okSession = (s) => {
    const p = isObj(s) && PASSAGES.find((x) => x.id === s.id), n = p && p.sentences.length;
    return !!p && STEPS.some(([k]) => k !== "review" && k === s.step) && okPad(s.read) && okPad(s.recall) && isObj(s.marks) && okNums(n, s.marks.hard) && okNums(n, s.marks.key) &&
      okNums(n, s.picks) && isObj(s.points) && isObj(s.focus) && Number.isFinite(s.updatedAt) &&
      Object.values(s.focus).every((f) => okPad(f) && [0, 1, 2].includes(f.stage) && (f.first === null ? f.stage === 0 : okPad(f.first)));
  };
  const okCard = (c) => isObj(c) && ["id", "en", "ko"].every((k) => typeof c[k] === "string") && Number.isInteger(c.level) && c.level >= 0 && c.level <= GAPS.length &&
    Number.isInteger(c.lapses) && (c.due === null || isDay(c.due)) && Number.isFinite(c.updatedAt);
  $("import").onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    let d;
    try {
      d = JSON.parse(await file.text());
      if (d.app !== "english-note" || d.version !== 2 || !Array.isArray(d.days) || !d.days.every(isDay) ||
        !Array.isArray(d.sessions) || !d.sessions.every(okSession) || !Array.isArray(d.cards) || !d.cards.every(okCard)) throw new Error("bad file");
    } catch { toast("이 앱의 백업 파일이 아니거나 파일이 손상되었습니다."); return; }
    let n = 0;                                 // 같은 기록은 더 최근 것만 남긴다
    for (const [store, map, list] of [["sessions", sessions, d.sessions], ["cards", cards, d.cards]])
      for (const x of list) {
        const old = map.get(x.id);
        if (!old || x.updatedAt > old.updatedAt) { map.set(x.id, x); queue(store, x.id, x); n++; }
      }
    meta.days = [...new Set([...meta.days, ...d.days])].sort();
    saveMeta();
    await flush();
    turn = null; openPassage(P.id); render();
    $("menu").close();
    toast(n ? `기록 ${n}개를 불러왔습니다.` : "이 기기의 기록이 더 최신이라 바꾸지 않았습니다.");
  };

  // 시작
  (async () => {
    try {
      meta = { ...meta, ...(await load("meta", "meta")) };
      for (const s of await load("sessions")) sessions.set(s.id, s);
      for (const c of await load("cards")) cards.set(c.id, c);
    } catch (e) { console.error(e); saveState(true); }
    if (!matchMedia("(any-pointer: coarse)").matches) writeTool = "type";
    navigator.storage?.persist?.().catch(() => {});
    openPassage(meta.lastPassage);
    go("home");
    new ResizeObserver(() => { fitStage(); layoutAll(); }).observe($("main"));
    new ResizeObserver(measureTop).observe($("top"));
    document.fonts?.ready.then(layoutAll);
    sw?.register("sw.js").catch(console.error);
  })();
})();
