// 생각의 방: 개념 카드 → 내 생각 먼저 쓰기 → 다른 사람들의 포스트잇 보기
// 저장: SUPABASE에 주소와 공개 키(anon)가 있으면 Supabase, 없으면 app.js의 ENDPOINT(구글 Apps Script)
// Supabase 테이블과 보안 규칙은 supabase/schema.sql
// 미리보기용 예시 포스트잇은 주소 끝에 ?demo 를 붙였을 때만 보임 (시트로 보내지 않음)
const SUPABASE = {
  url: "https://xkoffuobejuugrmzcuaa.supabase.co",
  key: "sb_publishable_AhbJovGNYyx87VYwtAQO7w_rW4M0eQ-"  // 공개 키(publishable). 사이트에 공개돼도 되는 키이고, 할 수 있는 일은 supabase/schema.sql 규칙으로 제한됩니다
};
window.ROOM_SB = SUPABASE;

document.addEventListener("DOMContentLoaded", function () {
  const DEMO = new URLSearchParams(location.search).has("demo");
  const PAPERS = document.querySelector(".forest")
    ? ["#D8D4CC", "#C9C3B8", "#E2DDD3", "#CFCAC0", "#DAD2C4", "#C4C8C6"]   // 돌 색
    : ["#FFF1B8", "#FFD9C9", "#D9F0D5", "#D6E6FA", "#EADCF7", "#FBE3EE"]; // 포스트잇 색
  const BAD = [
    [/(https?:\/\/|www\.|\.(com|net|kr|io|me|ly|co)\b)/i, "링크는 적을 수 없어요."],
    [/\d{2,4}[\s.-]?\d{3,4}[\s.-]?\d{4}/, "전화번호처럼 보이는 숫자는 적을 수 없어요."],
    [/[\w.+-]+@[\w-]+\.[\w.]+/, "이메일 주소는 적을 수 없어요."],
    [/(카톡|카카오톡|오픈채팅|텔레그램|인스타)\s*(아이디|id|:)/i, "연락처는 적을 수 없어요."]
  ];

  const $ = id => document.getElementById(id);
  const room = document.querySelector(".room");
  // 한 번 들어온 사람은 다음부터 바로 방 안으로
  try { if (sessionStorage.getItem("room-in")) room.classList.add("is-in"); } catch (e) {}
  // 닉네임: 숲 입구에서 정하고 이 브라우저에 기억 (돌을 올릴 때 이름 칸에 미리 채움)
  const NICK_KEY = "room-nick";
  const getNick = () => { try { return localStorage.getItem(NICK_KEY) || ""; } catch (e) { return ""; } };
  function showNick() {
    const nick = getNick(), chip = $("nick-chip");
    if (chip) { chip.hidden = false; chip.textContent = (nick || "익명") + " · 이름 바꾸기"; }
    document.dispatchEvent(new CustomEvent("room:nick", { detail: nick }));
  }
  function enter() {
    room.classList.add("is-in");
    try { sessionStorage.setItem("room-in", "1"); } catch (e) {}
    showNick();
  }
  const doorForm = $("door-nick");
  if (doorForm) {
    $("nick").value = getNick();
    doorForm.addEventListener("submit", e => {
      e.preventDefault();
      const v = $("nick").value.trim().slice(0, 12), st = $("nick-status");
      for (const [re, msg] of BAD) if (re.test(v)) { st.textContent = msg; st.className = "room-status is-error"; return; }
      try { localStorage.setItem(NICK_KEY, v); } catch (err) {}
      st.textContent = "";
      enter();
    });
    $("nick-chip").addEventListener("click", () => {
      room.classList.remove("is-in");
      $("nick").value = getNick();
      setTimeout(() => $("nick").focus(), 50);
    });
  } else {
    $("enter").addEventListener("click", enter);
  }
  if (room.classList.contains("is-in")) setTimeout(showNick, 0);
  const board = $("board"), form = $("note-form"), area = $("notes-area"), list = $("notes");
  const text = $("n-text"), nameInput = $("n-name"), status = $("n-status");
  let notes = [];          // { id, c, text, name, t }
  let current = null;      // 지금 열린 개념 버튼

  const store = {
    get: k => { try { return JSON.parse(localStorage.getItem(k)) || []; } catch (e) { return []; } },
    set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  };
  const mine = () => store.get("room-mine");
  const reported = () => store.get("room-reported");

  const SB = SUPABASE.url && SUPABASE.key;
  function sb(path, body) {
    return fetch(SUPABASE.url + "/rest/v1/" + path, {
      method: body ? "POST" : "GET",
      headers: Object.assign({ apikey: SUPABASE.key }, SUPABASE.key.startsWith("sb_") ? {} : { Authorization: "Bearer " + SUPABASE.key },
        body ? { "Content-Type": "application/json", Prefer: "return=minimal" } : {}),
      body: body ? JSON.stringify(body) : undefined
    }).then(r => { if (!r.ok) throw new Error(r.status); return r.status === 204 || body ? null : r.json(); });
  }

  function post(params) {
    if (DEMO) return Promise.resolve();
    if (SB) {
      if (params.kind === "note") return sb("notes", { id: params.id, concept: params.concept, body: params.text, name: params.name || "" });
      if (params.kind === "report") return sb("rpc/report_note", { note_id: params.id });
      if (params.kind === "metoo") return sb("rpc/metoo_note", { note_id: params.id });
      if (params.kind === "suggest") return sb("suggestions", { word: params.word, why: params.why || "" });
    }
    if (typeof ENDPOINT === "undefined") return Promise.resolve();
    const data = new URLSearchParams(params);
    data.append("page", location.href);
    return fetch(ENDPOINT, { method: "POST", mode: "no-cors", body: data });
  }

  function hash(s) { let h = 0; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) | 0; return Math.abs(h); }

  function visible(c) {
    const hidden = reported();
    const all = notes.concat(mine().filter(m => !notes.some(n => n.id === m.id)));
    return all.filter(n => n.c === c && !hidden.includes(n.id)).sort((a, b) => b.t - a.t);
  }

  function updateCounts() {
    const counts = {};
    document.querySelectorAll(".concept").forEach(btn => { counts[btn.dataset.id] = visible(btn.dataset.id).length; });
    document.dispatchEvent(new CustomEvent("room:counts", { detail: counts }));
    document.querySelectorAll(".concept").forEach(btn => {
      const n = visible(btn.dataset.id).length;
      let tag = btn.querySelector(".concept-count");
      if (!tag) { tag = document.createElement("span"); tag.className = "concept-count"; btn.append(tag); }
      tag.textContent = n ? "포스트잇 " + n + "장" : "";
    });
  }

  function noteEl(n, i) {
    const li = document.createElement("li");
    const h = hash(n.id);
    li.className = "note" + (mine().some(m => m.id === n.id) ? " is-mine" : "");
    li.style.setProperty("--paper", PAPERS[h % PAPERS.length]);
    li.style.setProperty("--tilt", ((h % 7) - 3) * 0.7 + "deg");
    li.style.setProperty("--delay", Math.min(i, 12) * 0.04 + "s");
    li.textContent = n.text;
    const by = document.createElement("span");
    by.className = "note-by";
    by.textContent = n.name || "익명";
    li.append(by);
    if (!li.classList.contains("is-mine")) {
      const rep = document.createElement("button");
      rep.type = "button"; rep.className = "note-report"; rep.textContent = "신고";
      rep.addEventListener("click", () => {
        if (!confirmReport(rep)) return;
        store.set("room-reported", reported().concat(n.id));
        post({ kind: "report", id: n.id });
        li.remove();
        updateCounts();
      });
      li.append(rep);
    }
    return li;
  }

  // 브라우저 확인창 대신 두 번 누르기로 확인
  let armed = null;
  function confirmReport(btn) {
    if (armed === btn) { armed = null; return true; }
    if (armed) armed.textContent = "신고";
    armed = btn; btn.textContent = "한 번 더 누르면 신고돼요";
    return false;
  }

  function showNotes(afterWriting) {
    const shown = visible(current.dataset.id);
    list.replaceChildren(...shown.map(noteEl));
    const others = shown.filter(n => !mine().some(m => m.id === n.id)).length;
    $("notes-lead").textContent = others
      ? (afterWriting ? (document.querySelector(".forest") ? "이 돌탑에 쌓인 정의들이에요. 나와 비슷한 것도, 전혀 다른 것도 있을 거예요." : "다른 사람들은 이렇게 생각했어요. 나와 비슷한 생각도, 전혀 다른 생각도 있을 거예요.") : "다른 사람들은 이렇게 생각했어요.")
      : (document.querySelector(".forest") ? "아직 이 돌탑엔 다른 사람의 돌이 없어요. " : "아직 다른 사람의 포스트잇이 없어요. ") + (afterWriting ? (document.querySelector(".forest") ? "첫 돌을 올려 주셔서 고마워요." : "첫 번째로 붙여 주셔서 고마워요.") : "첫 번째가 되어 주세요.");
    form.hidden = true;
    area.hidden = false;
    $("again").hidden = !afterWriting && !shown.some(n => mine().some(m => m.id === n.id));
  }

  function openBoard(btn) {
    current = btn;
    $("board-word").textContent = btn.firstChild.textContent.trim();
    $("board-q").textContent = btn.dataset.q;
    const grp = btn.closest(".word-house");
    if ($("board-group") && grp) $("board-group").textContent = grp.dataset.name;
    form.reset(); $("n-count").textContent = "0 / 140";
    nameInput.value = getNick();
    status.textContent = ""; status.className = "room-status";
    form.hidden = false; area.hidden = true;
    board.showModal();
    text.focus();
  }

  document.querySelectorAll(".concept").forEach(btn => btn.addEventListener("click", () => openBoard(btn)));
  board.querySelector(".board-close").addEventListener("click", () => board.close());
  board.addEventListener("click", e => { if (e.target === board) board.close(); });
  const FOREST = !!document.querySelector(".forest");
  // 숲에서는 정의를 한꺼번에 보여 주지 않고, 돌을 하나씩 눌러 읽음 (room3d.js)
  window.ROOM_NOTES = c => visible(c).slice().reverse(); // 오래된 돌부터 = 아래 돌부터
  window.ROOM_MINE = id => mine().some(m => m.id === id);
  // '나도 그래' 공감: 한 사람이 돌 하나에 한 번
  window.ROOM_METOO_DONE = id => store.get("room-metoo").includes(id);
  window.ROOM_METOO = id => {
    if (window.ROOM_METOO_DONE(id)) return null;
    const n = notes.find(x => x.id === id) || mine().find(x => x.id === id);
    if (!n) return null;
    store.set("room-metoo", store.get("room-metoo").concat(id));
    n.m = (n.m || 0) + 1;
    post({ kind: "metoo", id }).catch(() => {});
    return n.m;
  };
  window.ROOM_REPORT = id => { store.set("room-reported", reported().concat(id)); post({ kind: "report", id }); updateCounts(); };
  $("just-look").addEventListener("click", () => {
    if (!FOREST) return showNotes(false);
    board.close();
    document.dispatchEvent(new CustomEvent("room:look", { detail: current.dataset.id }));
  });
  $("again").addEventListener("click", () => {
    form.reset(); $("n-count").textContent = "0 / 140"; nameInput.value = getNick();
    form.hidden = false; area.hidden = true; text.focus();
  });
  text.addEventListener("input", () => { $("n-count").textContent = text.value.length + " / 140"; });

  form.addEventListener("submit", e => {
    e.preventDefault();
    const t = text.value.trim(), nm = nameInput.value.trim();
    const say = (m, type) => { status.textContent = m; status.className = "room-status is-" + type; };
    if (form.website.value) return;
    if (t.length < 2) return say("한 줄만 적어 주세요.", "error");
    for (const [re, msg] of BAD) if (re.test(t) || re.test(nm)) return say(msg, "error");
    const n = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7), c: current.dataset.id, text: t, name: nm, t: Date.now() };
    store.set("room-mine", mine().concat(n).slice(-50));
    document.dispatchEvent(new CustomEvent("room:note", { detail: { concept: n.c, house: current.dataset.house } }));
    post({ kind: "note", id: n.id, concept: n.c, text: t, name: nm }).catch(() => {
      store.set("room-mine", mine().filter(m => m.id !== n.id));
      updateCounts();
      if (current && current.dataset.id === n.c && board.open) showNotes(true);
    });
    updateCounts();
    if (FOREST) { board.close(); return; }
    showNotes(true);
  });

  // 단어 제안
  const sf = $("suggest-form");
  sf.addEventListener("submit", e => {
    e.preventDefault();
    const st = sf.querySelector(".room-status");
    if (sf.website.value) return;
    const w = sf.word.value.trim();
    if (!w) { st.textContent = "단어를 적어 주세요."; st.className = "room-status is-error"; return; }
    post({ kind: "suggest", word: w, why: sf.why.value.trim() });
    sf.reset();
    st.textContent = "제안을 받았어요. 고마워요. 골라서 벽에 붙여 둘게요.";
    st.className = "room-status is-ok";
  });

  // 포스트잇 불러오기
  if (DEMO) {
    const sample = {
      freedom: ["눈치 안 보고 '아니요'라고 말할 수 있는 것", "아침에 알람 없이 일어나는 날", "선택지가 많은 것보다, 내가 고른 걸 믿을 수 있는 것", "책임질 수 있을 만큼만 자유롭고 싶다"],
      boundary: ["퇴근 후 업무 연락에 바로 답하지 않기", "싫다는 말을 미안해하지 않는 연습 중", "가까운 사람일수록 경계가 흐려지는 것 같아요"],
      fear: ["지금 그만두면 다시는 기회가 없을 것 같은 마음", "남들이 다 아는 걸 나만 모를까 봐"],
      work: ["나를 증명하는 곳이었는데, 요즘은 그냥 생활", "좋아하는 사람들과 함께 무언가를 만드는 것"],
      relationship: ["말하지 않아도 편한 사이", "서로의 다름을 고치려 하지 않는 관계"],
      myself: ["혼자 있을 때의 나와 사람들 앞의 내가 크게 다르지 않을 때"]
    };
    let k = 0;
    for (const [c, arr] of Object.entries(sample))
      arr.forEach((txt, i) => notes.push({ id: "demo" + k++, c, text: txt, name: i % 2 ? "" : ["봄", "J", "산책하는 사람", "하루"][k % 4], t: Date.now() - k * 6e6, m: (k * 7) % 13 }));
    updateCounts();
  } else if (SB) {
    sb("notes?select=id,concept,body,name,created_at,metoo&order=created_at.desc&limit=1000")
      .then(rows => {
        notes = rows.map(r => ({ id: r.id, c: r.concept, text: r.body, name: r.name, t: Date.parse(r.created_at), m: r.metoo || 0 }));
        // 서버에 이미 있는 내 포스트잇은 로컬 목록에서 정리
        updateCounts();
      })
      .catch(() => {});
  } else if (typeof ENDPOINT !== "undefined") {
    fetch(ENDPOINT + "?action=notes")
      .then(r => r.json())
      .then(data => { if (Array.isArray(data)) { notes = data; updateCounts(); } })
      .catch(() => {});
  }
  updateCounts();
});
