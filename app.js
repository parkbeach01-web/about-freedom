document.documentElement.classList.add("js");

// 휴대폰 메뉴(≡) 열고 닫기
(function () {
  const header = document.querySelector(".site-header");
  const toggle = header && header.querySelector(".nav-toggle");
  if (!toggle) return;
  function setOpen(open) {
    header.classList.toggle("is-open", open);
    toggle.setAttribute("aria-expanded", String(open));
    toggle.setAttribute("aria-label", open ? "메뉴 닫기" : "메뉴 열기");
  }
  toggle.addEventListener("click", function () { setOpen(!header.classList.contains("is-open")); });
  header.querySelectorAll(".header-nav a").forEach(function (a) { a.addEventListener("click", function () { setOpen(false); }); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") setOpen(false); });
  document.addEventListener("click", function (e) { if (!header.contains(e.target)) setOpen(false); });
})();
// 신청서 전송
// Google Apps Script 웹앱 주소를 배포한 뒤 아래 ENDPOINT에 넣습니다. (apps-script/README.md 참고)
const ENDPOINT = "https://script.google.com/macros/s/AKfycbw7o7JQjhFea9Zp4bNUuRPlT3pdbz9k34oN9cJsy3rhwRkS1bmRV5avsNGuZnQz2myz5w/exec";

document.querySelectorAll("form.apply-form").forEach(function (form) {
  const isNotify = form.dataset.kind === "notify";
  const isReview = form.dataset.kind === "review";
  const isBookclub = form.dataset.kind === "bookclub";
  const status = form.querySelector(".form-status");
  const button = form.querySelector('button[type="submit"]');
  const label = button.textContent;

  const messages = {
    name: "이름을 적어주세요.",
    phone: "연락받을 전화번호를 적어주세요.",
    email: "이메일 주소를 확인해 주세요.",
    age: "나이대를 선택해 주세요.",
    career: "연차를 선택해 주세요.",
    concern: "지금 가장 큰 고민을 적어주세요.",
    mode: "희망 방식을 선택해 주세요.",
    callTime: "통화 가능한 시간대를 적어주세요.",
    motive: "신청 동기를 간단히 적어 주세요.",
    interest: "관심 있는 프로그램을 하나 이상 골라 주세요.",
    consent: isReview ? "게재에 동의해 주셔야 후기를 보낼 수 있습니다." : "개인정보 수집과 이용에 동의해 주셔야 신청할 수 있습니다.",
    before: "코칭을 받기 전의 고민을 적어주세요.",
    after: "달라진 생각이나 행동을 적어주세요.",
    sessions: "받은 회차를 골라 주세요.",
    display: "이름을 어떻게 보여 드릴지 골라 주세요."
  };

  function setStatus(text, type) {
    status.textContent = text;
    status.className = "form-status" + (type ? " is-" + type : "");
  }

  function firstInvalid() {
    form.querySelectorAll(".has-error").forEach(el => el.classList.remove("has-error"));
    for (const el of form.elements) {
      if (!el.name || !el.required) continue;
      if (el.type === "radio" || (el.type === "checkbox" && el.name !== "consent")) {
        const group = form.querySelectorAll(`input[name="${el.name}"]`);
        if (![...group].some(r => r.checked)) return el;
        continue;
      }
      if (!el.checkValidity()) return el;
    }
    return null;
  }

  form.addEventListener("submit", async function (e) {
    e.preventDefault();
    const bad = firstInvalid();
    if (bad) {
      const field = bad.closest(".field");
      if (field) field.classList.add("has-error");
      setStatus(messages[bad.name] || "빠진 항목을 확인해 주세요.", "error");
      bad.focus();
      return;
    }
    if (form.website.value) return; // 스팸 방지용 숨은 칸

    const data = new URLSearchParams();
    if (isNotify) {
      // 기존 신청 시트에 함께 기록: 고민 칸에 알림 신청 내용을 적음
      // 프로그램 상세페이지는 숨은 칸(type=hidden)으로 프로그램을 지정
      const interests = [...form.querySelectorAll('input[name="interest"]:checked, input[type="hidden"][name="interest"]')].map(i => i.value).join(", ");
      data.append("name", form.elements.namedItem("name").value);
      data.append("phone", form.elements.namedItem("phone").value);
      data.append("concern", "[알림 신청] " + interests);
      const mode = form.querySelector('input[name="mode"]:checked');
      if (mode) data.append("mode", mode.value);
      if (form.elements.namedItem("callTime")) data.append("callTime", form.elements.namedItem("callTime").value);
      data.append("consent", form.elements.namedItem("consent").checked ? "동의" : "");
    } else if (isBookclub) {
      // 독서모임 회차별 신청: 기존 신청 시트의 고민 칸에 회차와 신청 동기를 적음
      const f = form.elements;
      data.append("name", f.namedItem("name").value);
      data.append("phone", f.namedItem("phone").value);
      data.append("concern", "[독서모임 신청] " + f.namedItem("session").value + "\n신청 동기: " + f.namedItem("motive").value);
      data.append("callTime", f.namedItem("callTime").value);
      data.append("consent", f.namedItem("consent").checked ? "동의" : "");
    } else {
      for (const [k, v] of new FormData(form)) if (k !== "website") data.append(k, v);
    }
    if (isReview) data.append("kind", "review");
    data.append("page", location.href);

    button.disabled = true;
    button.textContent = "보내는 중입니다";
    setStatus("");
    try {
      await fetch(ENDPOINT, { method: "POST", mode: "no-cors", body: data });
      form.reset();
      setStatus(isReview
        ? "후기를 받았습니다. 시간 내어 적어 주셔서 고맙습니다."
        : isBookclub
        ? "신청을 받았습니다. 신청 동기를 읽고 결과를 적어주신 번호로 문자 드리겠습니다."
        : isNotify
        ? "알림 신청을 받았습니다. 일정이 정해지면 적어주신 번호로 문자 드리겠습니다."
        : "신청서를 받았습니다. 읽어 보고 적어주신 번호로 직접 문자 드리겠습니다.", "ok");
    } catch (err) {
      setStatus("신청서를 보내지 못했습니다. 인터넷 연결을 확인하고 다시 보내주세요.", "error");
    } finally {
      button.disabled = false;
      button.textContent = label;
    }
  });
});

// 코칭 후기: 시트에서 '게재' 체크한 후기를 불러와 보여줌. 후기가 없으면 섹션은 계속 숨김
(function () {
  const sections = document.querySelectorAll("[data-reviews]");
  if (!sections.length) return;

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    return n;
  }

  function card(r) {
    const li = el("li", "review-card is-collapsed");
    const before = el("p", "review-before");
    before.append(el("span", "review-label", "코칭 전"), el("span", "", r.before));
    li.append(before);
    li.append(el("p", "review-after", r.after));
    const extra = el("div", "review-extra");
    if (r.moment) extra.append(el("p", "review-label", "기억에 남는 순간"), el("p", "review-text", r.moment));
    if (r.recommend) extra.append(el("p", "review-label", "이런 분께 권하고 싶어요"), el("p", "review-text", r.recommend));
    if (extra.childNodes.length) li.append(extra);
    const more = el("button", "review-more", "더보기");
    more.type = "button";
    more.hidden = true;
    more.addEventListener("click", () => {
      const open = li.classList.toggle("is-collapsed") === false;
      more.textContent = open ? "접기" : "더보기";
    });
    li.append(more);
    li.append(el("p", "review-meta", [r.name, r.sessions && r.sessions + " 코칭", r.month].filter(Boolean).join(" · ")));
    li._more = more;
    li._hasExtra = extra.childNodes.length > 0;
    return li;
  }

  fetch(ENDPOINT + "?action=reviews")
    .then(res => res.json())
    .then(list => {
      if (!Array.isArray(list) || !list.length) return;
      sections.forEach(sec => {
        const limit = Number(sec.dataset.limit) || list.length;
        const ul = sec.querySelector(".review-list");
        list.slice(0, limit).forEach(r => ul.append(card(r)));
        sec.hidden = false;
        ul.querySelectorAll(".review-card").forEach(li => {
          const after = li.querySelector(".review-after");
          li._more.hidden = !(li._hasExtra || after.scrollHeight > after.clientHeight + 2);
        });
      });
    })
    .catch(() => {}); // 불러오지 못하면 섹션을 숨긴 채로 둠
})();

// 강의와 워크숍 사진 캐러셀
(function () {
  const track = document.getElementById("carousel");
  if (!track) return;
  const buttons = document.querySelectorAll(".car-btn");
  function update() {
    const max = track.scrollWidth - track.clientWidth - 2;
    buttons.forEach(b => { b.disabled = b.dataset.dir === "-1" ? track.scrollLeft <= 2 : track.scrollLeft >= max; });
  }
  buttons.forEach(b => b.addEventListener("click", () => {
    track.scrollBy({ left: Number(b.dataset.dir) * track.clientWidth * 0.8 });
  }));
  track.addEventListener("scroll", update, { passive: true });
  window.addEventListener("resize", update);
  track.addEventListener("keydown", e => {
    if (e.key === "ArrowRight") track.scrollBy({ left: 300 });
    if (e.key === "ArrowLeft") track.scrollBy({ left: -300 });
  });
  update();
  window.addEventListener("load", update);
})();


// 일곱 가지 질문 카드: 누르면 뒤집힘
document.querySelectorAll(".qcard-inner").forEach((b) => {
  b.addEventListener("click", () => {
    const on = b.getAttribute("aria-pressed") !== "true";
    b.setAttribute("aria-pressed", on ? "true" : "false");
    b.closest(".qcard").classList.toggle("is-flipped", on);
  });
});

// 홈 첫 화면·비전 섹션: 하늘의 별이 천천히 반짝임 (장식, 움직임 줄이기 설정이면 멈춤)
(function () {
  const skies = document.querySelectorAll(".home-hero, .vision, .af-hero");
  if (!skies.length) return;
  // 하늘 쪽(위 55%)에 흩어진 별 42개. 매번 같은 자리에 오도록 고정 난수 사용.
  // [가로%, 세로%, 크기px, 주기s, 시작 지연s]
  let seed = 7;
  function rnd() { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }
  const STARS = [];
  for (let i = 0; i < 42; i++) {
    STARS.push([2 + rnd() * 96, 2 + rnd() * 53, 1.2 + rnd() * 1.8, 2.2 + rnd() * 2.6, rnd() * 4.8]);
  }
  skies.forEach(function (sky) {
    const layer = document.createElement("div");
    layer.className = "sky-stars";
    layer.setAttribute("aria-hidden", "true");
    STARS.forEach(function (s, i) {
      const star = document.createElement("span");
      star.style.left = s[0] + "%";
      star.style.top = s[1] + "%";
      star.style.width = star.style.height = s[2] + "px";
      star.style.animationDuration = (s[3] * 1.5).toFixed(2) + "s";
      star.style.animationDelay = "-" + s[4] + "s";
      if (i % 3 === 2) star.className = "is-far"; // 휴대폰에서는 3분의 2만
      layer.appendChild(star);
    });
    sky.classList.add("has-stars");
    sky.insertBefore(layer, sky.firstChild);
  });
})();

// 아트 디렉션(2026-12-19) 모션 '숨': 구역 제목이 처음 화면에 들어올 때 한 번만 흐림→선명
(function () {
  if (!("IntersectionObserver" in window)) return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const els = document.querySelectorAll("main section h2, .post-head h1");
  const io = new IntersectionObserver(function (entries) {
    entries.forEach(function (e) {
      if (e.isIntersecting) { e.target.classList.add("is-on"); io.unobserve(e.target); }
    });
  }, { threshold: 0.3 });
  els.forEach(function (el) {
    const r = el.getBoundingClientRect();
    if (r.top < window.innerHeight) return; // 첫 화면에 보이는 제목은 바로 보여 줌
    el.classList.add("js-rv");
    io.observe(el);
  });
})();

// 소개 페이지: 스크롤하면 밤에서 새벽으로 밝아지는 하늘 (아트 디렉션 A '밤에서 새벽으로', 12-19)
(function () {
  const vision = document.querySelector(".vision");
  const mark = document.querySelector(".af-mark");
  if (!vision || !mark || !window.requestAnimationFrame) return;
  const K = [ // [진행, 위, 가운데, 수평선 쪽]
    [0.00, "#0E1526", "#1A2744", "#24365C"],
    [0.35, "#1A2744", "#24365C", "#3A4A72"],
    [0.60, "#24365C", "#4A4F73", "#A98376"],
    [0.80, "#4A5A86", "#A98376", "#EBC08A"],
    [1.00, "#9FB0C8", "#E7C9A8", "#F5E3C2"]];
  const hx = function (h) { return [1, 3, 5].map(function (i) { return parseInt(h.slice(i, i + 2), 16); }); };
  const mix = function (a, b, t) { return a.map(function (v, i) { return Math.round(v + (b[i] - v) * t); }); };
  const rgb = function (a) { return "rgb(" + a[0] + "," + a[1] + "," + a[2] + ")"; };
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const c = document.createElement("canvas");
  c.className = "af-sky"; c.setAttribute("aria-hidden", "true");
  document.body.insertBefore(c, document.body.firstChild);
  document.documentElement.classList.add("has-sky");
  const x = c.getContext("2d");
  let W, H, stars = [], p = 0, tp = 0, t0 = performance.now();
  let seed = 11;
  function rnd() { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }
  function size() {
    const d = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth; H = window.innerHeight;
    document.documentElement.style.setProperty("--hz", Math.round(H * 0.74) + "px");
    c.width = W * d; c.height = H * d; x.setTransform(d, 0, 0, d, 0, 0);
    seed = 11; stars = [];
    const n = Math.round(W * H / 5200);
    for (let i = 0; i < n; i++) stars.push({ x: rnd() * W, y: Math.pow(rnd(), 1.4) * H * 0.7, r: rnd() * 1.1 + 0.3, s: rnd() * 6.28, f: 0.4 + rnd() * 1.2 });
  }
  function col(q) {
    let i = 0; while (i < K.length - 2 && q > K[i + 1][0]) i++;
    const a = K[i], b = K[i + 1], t = Math.min(1, Math.max(0, (q - a[0]) / (b[0] - a[0])));
    return [1, 2, 3].map(function (j) { return mix(hx(a[j]), hx(b[j]), t); });
  }
  function draw(now) {
    p += (tp - p) * (reduce ? 1 : 0.06);
    const cs = col(p), top = cs[0], mid = cs[1], hor = cs[2];
    const base = 0.74;
    const hy = H * (base + (1.06 - base) * Math.min(1, p / 0.22));
    const g = x.createLinearGradient(0, 0, 0, hy);
    g.addColorStop(0, rgb(top)); g.addColorStop(0.55, rgb(mid)); g.addColorStop(1, rgb(hor));
    x.fillStyle = g; x.fillRect(0, 0, W, hy);
    const sp = Math.max(0.18, (p - 0.5) / 0.5);
    const sy = hy + 40 - sp * 120, r = Math.max(W, H) * (0.25 + sp * 0.5);
    const s = x.createRadialGradient(W * 0.5, sy, 0, W * 0.5, sy, r);
    s.addColorStop(0, "rgba(238,167,58," + (0.55 * sp) + ")"); s.addColorStop(0.35, "rgba(235,192,138," + (0.28 * sp) + ")"); s.addColorStop(1, "rgba(235,192,138,0)");
    x.fillStyle = s; x.fillRect(0, 0, W, hy);
    const sa = Math.max(0, 1 - p / 0.62), tm = (now - t0) / 1000;
    if (sa > 0) {
      x.fillStyle = "#F5EFE4";
      for (let i = 0; i < stars.length; i++) {
        const st = stars[i], tw = reduce ? 1 : 0.55 + 0.45 * Math.sin(tm * st.f + st.s);
        x.globalAlpha = sa * tw * (1 - st.y / (H * 0.8));
        x.beginPath(); x.arc(st.x, st.y, st.r, 0, 6.283); x.fill();
      }
      x.globalAlpha = 1;
    }
    if (hy < H) {
      const k = Math.max(0, (p - 0.55) / 0.45);
      const sea = x.createLinearGradient(0, hy, 0, H);
      sea.addColorStop(0, rgb(mix(mix(hor, top, 0.55), mix(hor, [245, 239, 228], 0.45), k)));
      sea.addColorStop(1, rgb(mix(mix(top, [10, 14, 26], 0.35), mix(hor, [245, 239, 228], 0.3), k)));
      x.fillStyle = sea; x.fillRect(0, hy, W, H - hy);
      x.strokeStyle = "rgba(245,239,228," + (0.10 + 0.12 * p) + ")"; x.lineWidth = 1;
      for (let j = 0; j < 3; j++) {
        const yy = hy + 18 + j * ((H - hy) / 3.4);
        x.beginPath();
        for (let xx = 0; xx <= W; xx += 8) { const yv = yy + Math.sin(xx / 38 + tm * (reduce ? 0 : 0.6) + j) * 2.2; if (xx) x.lineTo(xx, yv); else x.moveTo(xx, yv); }
        x.stroke();
      }
      x.fillStyle = "rgba(245,239,228," + (0.35 + 0.35 * p) + ")"; x.fillRect(0, hy, W, 1);
    }
    if (!reduce || Math.abs(tp - p) > 0.001) requestAnimationFrame(draw);
  }
  function onScroll() {
    const end = mark.offsetTop + mark.offsetHeight - window.innerHeight * 0.25;
    tp = end > 0 ? Math.min(1, Math.max(0, window.scrollY / end)) * 0.82 : 0;
    if (reduce) requestAnimationFrame(draw);
  }
  window.addEventListener("resize", function () { size(); onScroll(); });
  window.addEventListener("scroll", onScroll, { passive: true });
  size(); onScroll(); requestAnimationFrame(draw);
})();

// 헤더: 어두운 하늘(소개)·새벽 띠(프로그램·아카이빙) 위에서는 투명, 종이 구역에 닿으면 종이색 (12-19)
(function () {
  const root = document.documentElement;
  const header = document.querySelector(".site-header");
  const first = document.querySelector("main > section, main > article");
  if (!header || !first) return;
  const sky = root.classList.contains("has-sky");
  const band = first.matches(".hero, .page-hero, .lib-hero");
  if (!sky && !band) return;
  const mark = document.querySelector(".af-mark");
  function update() {
    const y = window.scrollY, hh = header.offsetHeight;
    const darkEnd = sky && mark ? mark.offsetTop + mark.offsetHeight - hh - 160 : 40;
    root.classList.toggle("af-dark-head", y < darkEnd);
    root.classList.toggle("af-scrolled", y > 8);
  }
  window.addEventListener("scroll", update, { passive: true });
  window.addEventListener("resize", update);
  update();
})();
