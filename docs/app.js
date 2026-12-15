"use strict";
(() => {
  const PASSAGES = window.PASSAGES;
  const PEN = [["검정", "#1d2433"], ["파랑", "#1f4fbf"], ["빨강", "#c62f2f"]];
  const HL = [["헷갈림", "#ffd21f"], ["중요함", "#58cf7c"]];
  const WIDTHS = [["가늘게", 0.65], ["보통", 1], ["굵게", 1.5]];
  const COVERS = { 심리: "#5a63b8", 우주: "#263252", 경제: "#2e7d62", 범죄: "#a8443c", AI: "#b9741a" };
  const STEPS = [["review", "문장 복습"], ["read", "읽기"], ["recall", "가리고 설명"], ["focus", "집중 학습"], ["reread", "다시 읽기"], ["cards", "새 문장"]];
  const CAUSES = ["이해함", "단어", "문장 구조", "논리", "배경지식"];
  const GAPS = [1, 3, 7, 14, 30];              // 맞힐 때마다 늘어나는 복습 간격(일)
  const MAX_RECENT = 20, MAX_OLD = 10, BACKLOG = 20;

  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, ...kids) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    n.append(...kids.filter((k) => k != null));
    return n;
  };
  const btn = (text, fn, cls) => { const b = el("button", cls, text); b.type = "button"; b.onclick = fn; return b; };
  const day = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const plus = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return day(d); };
  let toastTimer;
  const toast = (msg, ms = 3500) => {
    $("toast").textContent = msg; $("toast").classList.add("on");
    clearTimeout(toastTimer); toastTimer = setTimeout(() => $("toast").classList.remove("on"), ms);
  };

  /* ---------- 저장 ---------- */
  let dbPromise;
  const openDb = () => dbPromise ||= new Promise((ok, no) => {
    const r = indexedDB.open("english-note", 2);
    r.onupgradeneeded = () => {                // 첫 시험판의 works는 지우지 않고 그대로 둔다
      for (const s of ["works", "meta", "sessions", "cards"])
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

  let meta = { days: [], active: null, firstUse: Date.now(), lastBackup: 0, lastPassage: null, fingerDraw: false };
  const sessions = new Map(), cards = new Map();
  let P, S, view = "home";                     // 지금 지문, 그 공부 기록, 보고 있는 화면
  const pending = new Map();
  let saveTimer;
  const saveState = (bad) => {
    $("saved").className = bad ? "saved bad" : "saved";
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
  document.addEventListener("visibilitychange", () => { if (document.hidden) flush(); });
  window.addEventListener("pagehide", flush);

  const pad = () => ({ strokes: [], text: "" });
  const blank = (id) => ({ id, step: "read", read: pad(), marks: { hard: [], key: [] }, recall: pad(), checked: false, points: {}, picks: [], manual: false, focus: {}, doneOn: null, updatedAt: 0 });
  const wrote = (p) => p.strokes.length > 0 || p.text.trim() !== "";

  /* ---------- 필기 도구 ---------- */
  const pen = { tool: "hl", penColor: PEN[0][1], hlColor: HL[0][1], width: 1, finger: false };
  let writeTool = "pen", pads = [], lastPad = null;
  const Ink = window.makeInk({
    pen, paperWidth: 1100,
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
    $("tools").hidden = !inks;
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

  /* ---------- 공통 조각 ---------- */
  const head = (title, lead) => [el("h1", "", title), el("p", "lead", lead)];
  const foot = (...b) => el("div", "foot", ...b);
  const passageText = (numbers) => {
    const p = el("p", "en"); p.lang = "en";
    P.sentences.forEach((s, i) => {
      const span = el("span", "", numbers ? el("sup", "", String(i + 1)) : null, s[0]);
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

  /* ---------- 문서함 ---------- */
  const viewHome = (w) => {
    const n = due().today.length;
    const note = (cover, name, info, fn) => {
      const b = btn("", fn, "note");
      b.append(cover, el("strong", "", name), el("small", "", info));
      return b;
    };
    w.append(el("div", "homehead", el("h1", "", "문서"), btn(meta.days.includes(day()) ? "오늘 공부 완료" : "오늘 공부 끝", finish)));
    w.append(el("div", "shelf",
      note(el("div", "cover review", "복습할 문장", el("b", "", String(n))), "문장 복습", n ? "오늘 먼저 할 것" : cards.size ? "오늘은 다 했어요" : "담은 문장이 없어요", () => go("review")),
      ...PASSAGES.map((p) => {
        const s = sessions.get(p.id), title = el("b", "", p.title);
        title.lang = "en";
        const cover = el("div", "cover", title, p.topic);
        cover.style.setProperty("--c", COVERS[p.topic] || "#555");
        const info = !s ? "새 지문" : s.doneOn ? `${+s.doneOn.slice(5, 7)}월 ${+s.doneOn.slice(8)}일 완료` : `${STEPS.find(([k]) => k === s.step)[1]} 하는 중`;
        return note(cover, p.ask, info, () => { openPassage(p.id); go(S.step); });
      })));
  };

  /* ---------- 1. 문장 복습 ---------- */
  let turn = null;                             // 이번에 볼 문장 목록과 위치
  const doneToday = () => [...cards.values()].filter((c) => c.last === day()).length;
  const due = () => {
    const now = day(), list = [...cards.values()].filter((c) => c.due && c.due <= now);
    const recent = list.filter((c) => c.level < 2).sort((a, b) => a.level - b.level || a.due.localeCompare(b.due));
    const old = list.filter((c) => c.level >= 2).sort((a, b) => b.lapses - a.lapses || a.due.localeCompare(b.due));
    // 하루 분량을 넘는 문장은 내일로 넘긴다
    const room = Math.max(0, MAX_RECENT + MAX_OLD - doneToday());
    return { all: list.length, today: [...recent.slice(0, MAX_RECENT), ...old.slice(0, MAX_OLD)].slice(0, room) };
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
      w.append(foot(btn("문서로 돌아가기", () => go("home"), "primary")));
      return;
    }
    const how = ["빈칸에 들어갈 말은?", "영어로 문장 전체를 말하거나 써 보세요.", "이 표현을 넣어 내 이야기로 바꿔 말해 보세요."][Math.min(c.level, 2)];
    w.append(...head(`문장 복습 ${turn.i + 1} / ${turn.list.length}`, how));
    const box = el("section", "card", el("p", "ko", c.ko));
    if (c.level === 0) box.append(el("p", "q", sentence(c.en, "blank")));
    const ta = el("textarea"); ta.placeholder = "소리 내어 말해도 되고, 써도 됩니다"; ta.setAttribute("aria-label", "내 답");
    const show = foot(btn("정답 보기", () => {
      const pick = (g) => () => { grade(c, g); turn.i++; render(); };
      show.replaceWith(el("p", "q", sentence(c.en, "mark")),
        el("div", "grades", btn("틀림", pick("no")), btn("애매함", pick("mid")), btn("맞음", pick("ok"))));
    }, "primary"));
    box.append(ta, show);
    w.append(box);
  };

  /* ---------- 2. 읽기 ---------- */
  const findMarks = (pad) => {                 // 형광펜이 지나간 문장 번호를 찾는다
    const o = pad.paper.getBoundingClientRect(), k = pad.scale;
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
    w.append(pad.fit, foot(btn("지문 가리고 설명하기", () => go("recall"), "primary")));
  };

  /* ---------- 3. 가리고 설명 ---------- */
  const viewRecall = (w) => {
    w.append(...head("안 보고 대충 설명하기", "무슨 이야기였는지, 왜 그런지, 결론은 무엇인지 3~5문장으로 써 보세요. 한국어도 괜찮습니다."));
    w.append(ink(el("article", "paper", textArea("area big", "내 설명", S.recall)), S.recall, changed).fit);
    if (!S.checked) {
      w.append(foot(btn("다 썼어요, 핵심과 비교하기", () => {
        if (!wrote(S.recall)) { toast("한 문장이라도 먼저 적어 주세요."); return; }
        S.checked = true; changed(); render(true);
      }, "primary")));
      return;
    }
    const box = el("section", "block", el("h2", "", "내 설명에 들어 있나요?"), el("p", "lead", "빠졌거나 다르게 이해한 내용은 집중 학습으로 이어집니다."));
    P.points.forEach(([text], i) => {
      const set = (v) => { S.points[i] = v; changed(); paint(); };
      const yes = btn("들어 있음", () => set(true)), no = btn("빠짐·다름", () => set(false));
      const paint = () => { yes.setAttribute("aria-pressed", S.points[i] === true); no.setAttribute("aria-pressed", S.points[i] === false); };
      paint();
      box.append(el("div", "line", el("p", "", text), yes, no));
    });
    w.append(box, foot(btn("집중 학습으로", () => {
      if (P.points.some((_, i) => S.points[i] === undefined)) { toast("네 가지 핵심을 모두 비교해 주세요."); return; }
      go("focus");
    }, "primary")));
  };

  /* ---------- 4. 집중 학습 ---------- */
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
      b.setAttribute("aria-pressed", on); b.setAttribute("aria-label", `${n}번 문장`);
      return b;
    })));
    for (const n of S.picks) w.append(focusCard(n));
    w.append(foot(btn("지문 다시 읽기", () => go("reread"), "primary")));
  };
  const focusCard = (n) => {
    const [en, hint, ko, why, tag] = P.sentences[n - 1];
    const F = S.focus[n] ||= { ...pad(), stage: 0, first: null, cause: null };
    const line = el("p", "en", en); line.lang = "en";
    const area = textArea("area", `${n}번 해석`, F), ta = area.firstChild;
    const sheet = ink(el("article", "paper", line, area), F, changed);
    const more = el("div", "answer");
    const paint = () => {
      more.replaceChildren();
      const row = (name, text) => more.append(el("p", "", el("b", "", name + " "), text));
      if (F.stage >= 1) row("힌트", hint);
      if (F.stage >= 2) { row("해석", ko); row("이유", why); more.append(el("p", "why", "구조: " + tag)); }
      const acts = el("div", "chips");
      if (F.stage === 0) acts.append(btn("힌트 보기", () => {
        if (!wrote(F)) { toast("먼저 표시하거나 해석을 적어 주세요."); return; }
        F.first = { strokes: F.strokes, text: F.text }; F.stage = 1;
        pen.penColor = PEN[2][1]; changed(); paint(); drawTools();
        toast("힌트를 보고 빨간 펜으로 고쳐 보세요.");
      }, "primary"));
      if (F.stage === 1) acts.append(btn("정답과 이유 보기", () => { F.stage = 2; changed(); paint(); }, "primary"));
      if (F.first) acts.append(btn(sheet.locked ? "지금 해석 보기" : "처음 해석 보기", () => {
        sheet.locked = sheet.locked ? null : F.first.strokes;
        ta.value = sheet.locked ? F.first.text : F.text; ta.readOnly = !!sheet.locked;
        sheet.draw(); paint();
      }));
      if (F.stage === 2) {
        acts.append("무엇 때문에 막혔나요?");
        for (const c of CAUSES) {
          const b = btn(c, () => { F.cause = c; changed(); paint(); });
          b.setAttribute("aria-pressed", F.cause === c); acts.append(b);
        }
      }
      more.append(acts);
    };
    paint();
    return el("section", "focus", el("header", "", el("b", "", `${n}번 문장`), el("span", "why", reason(n))), sheet.fit, more);
  };

  /* ---------- 5. 다시 읽기 ---------- */
  const viewReread = (w) => {
    w.append(...head("번역하지 않고 다시 읽기", "한국어로 옮기지 말고 영어 순서대로 내용을 떠올리며 끝까지 읽어 보세요."));
    const all = el("section", "block", el("h2", "", "전체 해석"), ...P.sentences.map((s) => el("p", "", s[2])));
    all.hidden = true;
    const b = btn("전체 해석 보기", () => { all.hidden = !all.hidden; b.textContent = all.hidden ? "전체 해석 보기" : "전체 해석 가리기"; });
    w.append(el("article", "block clean", passageText(false)), foot(b, btn("새 문장 받기", () => go("cards"), "primary")), all);
  };

  /* ---------- 6. 새 문장 ---------- */
  const viewCards = (w) => {
    const every = P.cards.map(([en, ko], i) => ({ id: `${P.id}/${i}`, en, ko }));
    const mine = every.filter((c) => cards.has(c.id)), backlog = due().all;
    const list = mine.length ? mine : every.slice(0, backlog > BACKLOG ? 5 : 10);
    w.append(...head(`오늘의 문장 ${list.length}개`, mine.length ? "담아 둔 문장입니다. 담은 다음 날부터 '문장 복습'에 나옵니다."
      : list.length === 5 ? `복습할 문장이 ${backlog}개 밀려 있어 오늘은 5개만 권합니다.` : "소리 내어 세 번씩 읽고 담아 두세요. 내일부터 복습에 나옵니다."));
    w.append(el("section", "block", ...list.map((c, i) =>
      el("div", "sent", el("b", "", String(i + 1)), el("div", "e", sentence(c.en, "mark")), el("div", "k", c.ko)))));
    w.append(foot(mine.length ? btn("오늘 공부 끝", finish, "primary") : btn("이 문장들 담기", () => {
      for (const { id, en, ko } of list) {
        const c = { id, en, ko, level: 0, lapses: 0, due: plus(1), last: null, updatedAt: Date.now() };
        cards.set(id, c); queue("cards", id, c);
      }
      touch(); render(true); toast(`${list.length}문장을 담았습니다.`);
    }, "primary")));
  };

  /* ---------- 화면 이동 ---------- */
  const VIEWS = { home: viewHome, review: viewReview, read: viewRead, recall: viewRecall, focus: viewFocus, reread: viewReread, cards: viewCards };
  const header = () => {
    const inNote = view !== "home" && view !== "review";
    $("back").hidden = view === "home";
    $("steps").hidden = !inNote;
    $("docTitle").textContent = inNote ? P.ask : view === "review" ? "문장 복습" : "English Note";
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
  const render = (keepScroll) => {
    const top = $("main").scrollTop, w = el("div", "wrap");
    pads = []; lastPad = null;
    VIEWS[view](w);
    $("main").replaceChildren(w);
    header(); drawTools(); layoutAll();
    $("main").scrollTop = keepScroll ? top : 0;
  };
  const go = (step) => {
    if (pads.some((p) => p.active)) return;
    view = step;
    if (step === "review") turn = null;
    else if (step !== "home" && S.step !== step) { S.step = step; if (S.updatedAt) queue("sessions", S.id, S); }
    pen.tool = step === "read" ? "hl" : writeTool;
    if (step === "recall") pen.penColor = PEN[0][1];
    render();
  };
  const openPassage = (id) => {
    P = PASSAGES.find((p) => p.id === id) || PASSAGES[0];
    S = sessions.get(P.id) || blank(P.id);
    if (meta.lastPassage !== P.id) { meta.lastPassage = P.id; saveMeta(); }
  };
  $("back").onclick = () => go("home");

  const finish = async () => {
    const d = day();
    if (meta.active !== d) { toast("오늘 공부한 흔적을 남긴 뒤 눌러 주세요."); return; }
    if (!meta.days.includes(d)) meta.days.push(d);
    if (view === "cards") { S.doneOn = d; changed(); }
    saveMeta();
    await flush();
    const run = header();
    if (view === "home") render(true);
    if (Date.now() - (meta.lastBackup || meta.firstUse) > 7 * 864e5) { openMenu(); toast("마지막 백업이 7일을 넘었어요. 파일로 내보내 두세요.", 5000); }
    else toast(`수고했어요! ${run}일 연속입니다.`);
  };

  /* ---------- 백업·설정 ---------- */
  const openMenu = () => {
    $("backupInfo").textContent = meta.lastBackup ? "마지막 백업: " + new Date(meta.lastBackup).toLocaleString("ko-KR") : "아직 백업한 적이 없습니다.";
    $("menu").showModal();
  };
  $("menuBtn").onclick = openMenu;
  $("finger").onchange = (e) => { pen.finger = meta.fingerDraw = e.target.checked; saveMeta(); };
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

  /* ---------- 시작 ---------- */
  (async () => {
    try {
      meta = { ...meta, ...(await load("meta", "meta")) };
      for (const s of await load("sessions")) sessions.set(s.id, s);
      for (const c of await load("cards")) cards.set(c.id, c);
    } catch (e) { console.error(e); saveState(true); }
    $("finger").checked = pen.finger = meta.fingerDraw;
    if (!matchMedia("(any-pointer: coarse)").matches) writeTool = "type";
    navigator.storage?.persist?.().catch(() => {});
    openPassage(meta.lastPassage);
    go("home");
    new ResizeObserver(layoutAll).observe($("main"));
    document.fonts?.ready.then(layoutAll);
    // 개발 중(localhost)에는 저장된 파일 때문에 헷갈리지 않도록 켜지 않는다
    if (location.hostname !== "localhost") navigator.serviceWorker?.register("sw.js").catch(console.error);
  })();
})();
