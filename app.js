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
  const skies = document.querySelectorAll(".home-hero, .vision");
  if (!skies.length) return;
  // 하늘 쪽(위 45%)에 고르게 흩어진 자리. [가로%, 세로%, 크기px, 주기s, 시작 지연s]
  const STARS = [
    [6, 8, 2, 6.5, 0], [14, 26, 1.5, 7.8, 2.1], [23, 12, 2.5, 5.6, 3.4], [31, 34, 1.5, 8.4, 1.2],
    [42, 6, 2, 7.1, 4.6], [51, 22, 1.5, 6.2, 0.8], [58, 40, 2, 9.0, 2.9], [66, 10, 3, 6.8, 5.2],
    [73, 30, 1.5, 7.5, 1.7], [81, 16, 2, 5.9, 3.9], [88, 36, 1.5, 8.1, 0.4], [94, 7, 2.5, 6.4, 2.5],
    [37, 18, 1.5, 7.3, 6.1], [19, 42, 2, 8.7, 4.2]
  ];
  skies.forEach(function (sky) {
    const layer = document.createElement("div");
    layer.className = "sky-stars";
    layer.setAttribute("aria-hidden", "true");
    STARS.forEach(function (s, i) {
      const star = document.createElement("span");
      star.style.left = s[0] + "%";
      star.style.top = s[1] + "%";
      star.style.width = star.style.height = s[2] + "px";
      star.style.animationDuration = s[3] + "s";
      star.style.animationDelay = "-" + s[4] + "s";
      if (i % 2) star.className = "is-far"; // 휴대폰에서는 절반만
      layer.appendChild(star);
    });
    sky.classList.add("has-stars");
    sky.insertBefore(layer, sky.firstChild);
  });
})();
