/* 서재 (/library/): 종류·주제 거르기, 검색, 연결 지도 */
(() => {
  const list = document.getElementById("lib-list");
  if (!list) return;
  const data = JSON.parse(document.getElementById("lib-data").textContent);
  const cards = [...list.querySelectorAll(".lib-card")];
  const filters = document.getElementById("lib-filters");
  const q = document.getElementById("lib-q");
  const state = document.getElementById("lib-state");
  const mapBox = document.getElementById("lib-map");
  const svg = document.getElementById("lib-svg");
  let kind = "", tag = "", view = "list";

  // 주소 뒤 #주제 로 바로 열기 (예: /library/#자유)
  const fromHash = () => {
    const h = decodeURIComponent(location.hash.slice(1));
    if (h && !/^i\d+$/.test(h) && data.some(d => d.topics.includes(h) || d.moments.includes(h))) tag = h;
  };

  function apply() {
    const term = q.value.trim().toLowerCase();
    let n = 0;
    cards.forEach(c => {
      const d = data.find(x => x.id === c.id);
      const ok = (!kind || d.kind === kind) && (!tag || d.topics.includes(tag) || d.moments.includes(tag)) &&
        (!term || c.textContent.toLowerCase().includes(term));
      c.hidden = !ok;
      if (ok) n++;
    });
    filters.querySelectorAll("[data-kind]").forEach(b => b.classList.toggle("is-on", b.dataset.kind === kind));
    filters.querySelectorAll(".lib-chip[data-tag]").forEach(b => b.classList.toggle("is-on", b.dataset.tag === tag));
    const parts = [kind, tag && `#${tag}`, term && `“${q.value.trim()}”`].filter(Boolean);
    // 검색어가 그대로 HTML로 들어가지 않도록 글자로만 넣음
    state.textContent = parts.length ? `${parts.join(" · ")} — ${n}개 ` : `모두 ${n}개`;
    if (parts.length) {
      const reset = document.createElement("button");
      reset.type = "button"; reset.id = "lib-reset"; reset.textContent = "모두 보기";
      state.appendChild(reset);
    }
    const want = tag ? `#${encodeURIComponent(tag)}` : "";
    if (location.hash !== want && !/^#i\d+$/.test(location.hash)) history.replaceState(null, "", want || location.pathname);
    if (graph) graph.highlight();
  }

  function setTag(t) { tag = tag === t ? "" : t; apply(); }

  document.addEventListener("click", e => {
    const t = e.target.closest("[data-tag]");
    if (t) { setTag(t.dataset.tag); if (t.classList.contains("lib-tag")) filters.scrollIntoView({ behavior: "smooth" }); return; }
    const k = e.target.closest("[data-kind]");
    if (k && filters.contains(k)) { kind = k.dataset.kind; apply(); return; }
    if (e.target.id === "lib-reset") { kind = ""; tag = ""; q.value = ""; apply(); return; }
    const g = e.target.closest("[data-goto]");
    if (g) { e.preventDefault(); goTo(g.dataset.goto); return; }
    const v = e.target.closest("[data-view]");
    if (v) setView(v.dataset.view);
  });
  q.addEventListener("input", apply);

  function goTo(id) {
    const c = document.getElementById(id);
    if (c.hidden) { kind = ""; tag = ""; q.value = ""; apply(); }
    setView("list");
    c.scrollIntoView({ behavior: "smooth", block: "center" });
    c.classList.add("is-flash");
    setTimeout(() => c.classList.remove("is-flash"), 1600);
  }

  function setView(v) {
    view = v;
    filters.querySelectorAll("[data-view]").forEach(b => b.classList.toggle("is-on", b.dataset.view === v));
    list.hidden = v !== "list";
    mapBox.hidden = v !== "map";
    if (v === "map") { if (!graph) graph = makeGraph(); graph.start(); }
  }

  // ---------- 연결 지도: 콘텐츠와 주제를 점과 선으로 ----------
  let graph = null;
  function makeGraph() {
    const NS = "http://www.w3.org/2000/svg";
    const nodes = [], edges = [], byKey = {};
    const add = (key, o) => (byKey[key] ||= (nodes.push({ key, x: 0, y: 0, vx: 0, vy: 0, deg: 0, ...o }), nodes[nodes.length - 1]));
    data.forEach(d => add(d.id, { label: d.title, item: d, type: d.kind === "유튜브" ? "person" : "item" }));
    data.forEach(d => {
      d.topics.forEach(t => edges.push([add("t:" + t, { label: t, tag: t, type: "tag" }), byKey[d.id], false]));
      d.moments.forEach(t => edges.push([add("m:" + t, { label: t, tag: t, type: "moment" }), byKey[d.id], false]));
      d.links.forEach(l => { const o = data.find(x => x.title === l); edges.push([byKey[d.id], byKey[o.id], true]); });
    });
    edges.forEach(([a, b]) => { a.deg++; b.deg++; });
    nodes.forEach((n, i) => { const a = i * 2.4; n.x = Math.cos(a) * (60 + i * 6); n.y = Math.sin(a) * (60 + i * 6); });

    const eg = document.createElementNS(NS, "g"), ng = document.createElementNS(NS, "g"), root = document.createElementNS(NS, "g");
    root.append(eg, ng); svg.append(root);
    edges.forEach(e => { const l = document.createElementNS(NS, "line"); l.setAttribute("class", "edge" + (e[2] ? " is-link" : "")); eg.append(l); e.el = l; });
    const colors = { item: "#A9B3C9", person: "#F3F4F8", tag: "#EBC877", moment: "#9FC7C0" };
    nodes.forEach(n => {
      const g = document.createElementNS(NS, "g");
      g.setAttribute("class", "node" + (n.type === "tag" ? " is-tag" : n.type === "moment" ? " is-tag is-moment" : ""));
      const r = n.tag ? 7 + Math.min(n.deg, 8) * 1.6 : n.type === "person" ? 6 : 4.5;
      const c = document.createElementNS(NS, "circle");
      c.setAttribute("r", r); c.setAttribute("fill", colors[n.type]);
      if (n.type === "person") { c.setAttribute("fill", "none"); c.setAttribute("stroke", colors.person); c.setAttribute("stroke-width", 2); }
      const t = document.createElementNS(NS, "text");
      t.textContent = n.tag ? "#" + n.label : n.label; t.setAttribute("x", r + 5); t.setAttribute("y", 4);
      g.append(c, t); ng.append(g); n.el = g; n.r = r;
    });

    let W = 800, H = 600, alpha = 1, raf = 0, drag = null, moved = false;
    const size = () => { const b = svg.getBoundingClientRect(); W = b.width; H = b.height; svg.setAttribute("viewBox", `${-W / 2} ${-H / 2} ${W} ${H}`); };
    function tick() {
      for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i], b = nodes[j]; let dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy || 1;
        const f = 6000 / d2 * alpha, d = Math.sqrt(d2); dx /= d; dy /= d;
        a.vx -= dx * f; a.vy -= dy * f; b.vx += dx * f; b.vy += dy * f;
      }
      edges.forEach(([a, b, link]) => {
        const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, want = link ? 110 : 130, f = (d - want) * 0.02 * alpha;
        a.vx += dx / d * f; a.vy += dy / d * f; b.vx -= dx / d * f; b.vy -= dy / d * f;
      });
      nodes.forEach(n => {
        n.vx -= n.x * 0.002 * alpha; n.vy -= n.y * 0.004 * alpha;
        if (n !== drag) { n.x += n.vx; n.y += n.vy; }
        n.vx *= 0.6; n.vy *= 0.6;
        n.x = Math.max(-W / 2 + 20, Math.min(W / 2 - 80, n.x)); n.y = Math.max(-H / 2 + 20, Math.min(H / 2 - 20, n.y));
      });
      draw();
      alpha *= 0.985;
      raf = alpha > 0.02 ? requestAnimationFrame(tick) : 0;
    }
    function draw() {
      edges.forEach(e => { e.el.setAttribute("x1", e[0].x); e.el.setAttribute("y1", e[0].y); e.el.setAttribute("x2", e[1].x); e.el.setAttribute("y2", e[1].y); });
      nodes.forEach(n => n.el.setAttribute("transform", `translate(${n.x},${n.y})`));
    }
    const kick = (a = 0.5) => { alpha = Math.max(alpha, a); if (!raf) raf = requestAnimationFrame(tick); };
    const pt = e => { const b = svg.getBoundingClientRect(); return [e.clientX - b.left - W / 2, e.clientY - b.top - H / 2]; };
    nodes.forEach(n => n.el.addEventListener("pointerdown", e => { drag = n; moved = false; svg.setPointerCapture(e.pointerId); }));
    svg.addEventListener("pointermove", e => { if (!drag) return; [drag.x, drag.y] = pt(e); moved = true; kick(0.3); });
    svg.addEventListener("pointerup", () => {
      const n = drag; drag = null;
      if (!n || moved) return;
      if (n.tag) setTag(n.tag); else goTo(n.key);
    });
    addEventListener("resize", () => { if (view === "map") { size(); kick(0.3); } });

    return {
      start() { size(); kick(1); this.highlight(); },
      highlight() {
        const on = d => (!kind || d.kind === kind) && (!tag || d.topics.includes(tag) || d.moments.includes(tag));
        const active = !!(kind || tag);
        nodes.forEach(n => n.el.classList.toggle("is-dim", active && (n.item ? !on(n.item) : tag ? n.tag !== tag && !data.some(d => on(d) && (d.topics.includes(n.tag) || d.moments.includes(n.tag))) : false)));
        edges.forEach(e => e.el.classList.toggle("is-dim", active && ![e[0], e[1]].some(n => n.item && on(n.item))));
      },
    };
  }

  fromHash();
  if (/^#i\d+$/.test(location.hash)) setTimeout(() => goTo(location.hash.slice(1)), 100);
  apply();
})();

/* 함께 채우는 서재: 방문자 추천 보내기 + '게재' 체크된 추천 보여 주기 (Apps Script '서재 추천' 시트) */
(() => {
  const form = document.getElementById("rec-form");
  if (!form) return;
  const ENDPOINT = "https://script.google.com/macros/s/AKfycbw7o7JQjhFea9Zp4bNUuRPlT3pdbz9k34oN9cJsy3rhwRkS1bmRV5avsNGuZnQz2myz5w/exec";
  const list = document.getElementById("recs-list");
  const status = form.querySelector(".form-status");
  const button = form.querySelector('button[type="submit"]');
  const say = (t, type) => { status.textContent = t; status.className = "form-status" + (type ? " is-" + type : ""); };
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };

  let ready = false;
  const loadRecs = () => fetch(ENDPOINT + "?action=recs&t=" + Date.now()).then(r => r.json()).then(recs => {
    if (!Array.isArray(recs)) throw 0;
    ready = true;
    list.replaceChildren();
    if (!recs.length) return;
    const SHOW = 6;
    recs.forEach((r, i) => {
      const li = el("li", "rec-card");
      li.append(el("p", "lib-kind", [r.type, r.by].filter(Boolean).join(" · ")), el("h3", "", r.title), el("p", "rec-why", r.why));
      if (r.moment) li.append(el("p", "rec-moment", "이럴 때: " + r.moment));
      li.append(el("p", "rec-meta", (r.name || "익명") + " · " + r.month));
      if (i >= SHOW) li.hidden = true;
      list.append(li);
    });
    if (recs.length > SHOW) {
      const more = el("button", "rec-more", `추천 ${recs.length - SHOW}개 더 보기`);
      more.type = "button";
      more.onclick = () => { list.querySelectorAll(".rec-card[hidden]").forEach(li => li.hidden = false); more.remove(); };
      list.append(more);
    }
    list.hidden = false;
  });
  loadRecs().catch(() => {
    // 아직 추천 받기가 준비되지 않은 상태(서버 업데이트 전)면 폼을 잠가 둠
    form.classList.add("is-off");
    say("추천 기능을 준비 중입니다.", "");
  });

  form.addEventListener("submit", async e => {
    e.preventDefault();
    if (!ready) return;
    form.querySelectorAll(".has-error").forEach(x => x.classList.remove("has-error"));
    for (const name of ["title", "why"]) {
      const f = form.elements.namedItem(name);
      if (!f.value.trim()) { f.closest(".rec-field").classList.add("has-error"); say(name === "title" ? "제목이나 이름을 적어 주세요." : "추천하는 이유를 적어 주세요.", "error"); f.focus(); return; }
    }
    if (form.website.value) return;
    const data = new URLSearchParams();
    for (const [k, v] of new FormData(form)) if (k !== "website") data.append(k, v);
    data.append("kind", "recommend");
    button.disabled = true;
    say("보내는 중입니다");
    try {
      await fetch(ENDPOINT, { method: "POST", mode: "no-cors", body: data });
      form.reset();
      say("등록되었습니다. 감사합니다.", "ok");
      setTimeout(loadRecs, 1500);
    } catch {
      say("전송하지 못했습니다. 연결을 확인하고 다시 시도해 주세요.", "error");
    } finally { button.disabled = false; }
  });
})();
