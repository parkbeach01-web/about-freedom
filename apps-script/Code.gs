/**
 * 어바웃 프리덤 코칭 신청서·후기 → 구글 시트 기록
 * 이 코드는 구글 시트의 [확장 프로그램 > Apps Script]에 붙여넣어 사용합니다.
 *
 * 후기: /review/ 작성 화면에서 보낸 후기는 '후기' 시트에 쌓입니다.
 * '게재' 칸을 체크한 후기만 사이트(코칭 상세, 홈)에 보입니다. 체크를 풀면 내려갑니다.
 */

const SHEET_NAME = "신청";
const HEADERS = ["접수 시각", "이름", "연락처", "이메일", "나이대", "연차", "고민", "희망 방식", "통화 가능 시간대", "알게 된 경로", "개인정보 동의", "진행 상태", "메모"];
const NOTIFY = true; // 새 신청이 들어오면 시트 주인에게 메일 알림

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const p = e.parameter || {};
    if (p.website) return ok_(); // 스팸 방지
    if (tooMany_()) return ok_(); // 짧은 시간에 몰리는 자동 제출 차단(시트·메일 한도 보호)
    if (p.kind === "review") return saveReview_(p);
    if (p.kind === "note") return saveNote_(p);
    if (p.kind === "report") return reportNote_(p);
    if (p.kind === "suggest") return saveSuggest_(p);
    if (p.kind === "recommend") return saveRecommend_(p);

    const sheet = getSheet_();
    const row = [
      new Date(),
      clean_(p.name), clean_(p.phone), clean_(p.email),
      clean_(p.age), clean_(p.career), clean_(p.concern),
      clean_(p.mode), clean_(p.callTime), clean_(p.source),
      clean_(p.consent), "신규", ""
    ];
    sheet.appendRow(row);

    if (NOTIFY) {
      const to = Session.getEffectiveUser().getEmail();
      const body = HEADERS.slice(1, 11).map((h, i) => h + ": " + row[i + 1]).join("\n");
      MailApp.sendEmail(to, "[어바웃 프리덤] 새 코칭 신청: " + row[1], body + "\n\n시트: " + SpreadsheetApp.getActive().getUrl());
    }
    return ok_();
  } finally {
    lock.releaseLock();
  }
}

function getSheet_() {
  const ss = SpreadsheetApp.getActive();
  let sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) sheet = ss.insertSheet(SHEET_NAME);
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(HEADERS);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

// 수식 주입 방지: =, +, -, @ 로 시작하면 앞에 작은따옴표
function clean_(v) {
  v = String(v || "").slice(0, 2000);
  return /^[=+\-@]/.test(v) ? "'" + v : v;
}

// 10분 동안 전체 제출이 FLOOD_LIMIT건을 넘으면 그 뒤 제출은 저장하지 않습니다.
// 처음 넘을 때 한 번만 메일로 알립니다. 실제 방문자가 이만큼 몰릴 일은 거의 없습니다.
const FLOOD_LIMIT = 40;
function tooMany_() {
  const cache = CacheService.getScriptCache();
  const key = "flood-" + Math.floor(Date.now() / 600000);
  const n = Number(cache.get(key) || 0) + 1;
  cache.put(key, String(n), 900);
  if (n === FLOOD_LIMIT + 1) {
    try {
      MailApp.sendEmail(Session.getEffectiveUser().getEmail(), "[어바웃 프리덤] 제출이 몰려 잠시 막았습니다",
        "10분 안에 제출이 " + FLOOD_LIMIT + "건을 넘어 그 뒤 제출은 저장하지 않았습니다. 시트를 확인해 보세요.\n" + SpreadsheetApp.getActive().getUrl());
    } catch (err) {}
  }
  return n > FLOOD_LIMIT;
}

function ok_() {
  return ContentService.createTextOutput("ok");
}

// ---------- 후기 ----------

const REVIEW_SHEET = "후기";
const REVIEW_HEADERS = ["접수 시각", "이름", "이름 표기", "코칭 전 고민", "달라진 점", "기억에 남는 순간", "추천하고 싶은 분", "회차", "게재 동의", "게재", "메모"];
const PUBLISH_COL = 10; // '게재' 체크박스 열 (J)

function saveReview_(p) {
  if (p.consent !== "동의") return ok_();
  const sheet = getReviewSheet_();
  const row = [
    new Date(), clean_(p.name), p.display === "실명" ? "실명" : "익명",
    clean_(p.before), clean_(p.after), clean_(p.moment), clean_(p.recommend),
    clean_(p.sessions), "동의", false, ""
  ];
  sheet.appendRow(row);
  sheet.getRange(sheet.getLastRow(), PUBLISH_COL).insertCheckboxes();
  if (NOTIFY) {
    const to = Session.getEffectiveUser().getEmail();
    const body = REVIEW_HEADERS.slice(1, 9).map((h, i) => h + ": " + row[i + 1]).join("\n");
    MailApp.sendEmail(to, "[어바웃 프리덤] 새 코칭 후기: " + row[1],
      body + "\n\n사이트에 올리려면 시트에서 '게재'를 체크하세요.\n" + SpreadsheetApp.getActive().getUrl());
  }
  return ok_();
}

function getReviewSheet_() {
  const ss = SpreadsheetApp.getActive();
  let sheet = ss.getSheetByName(REVIEW_SHEET);
  if (!sheet) sheet = ss.insertSheet(REVIEW_SHEET);
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(REVIEW_HEADERS);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

// 사이트가 게재된 후기를 읽어 가는 주소: ENDPOINT?action=reviews
// 공개되는 것은 표기 이름(실명 선택 시에만 이름), 작성 월, 회차, 후기 내용뿐입니다.
function doGet(e) {
  if ((e.parameter || {}).action === "notes") return notesJson_();
  if ((e.parameter || {}).action === "recs") return recsJson_();
  if ((e.parameter || {}).action !== "reviews") return ok_();
  const cache = CacheService.getScriptCache();
  let json = cache.get("reviews");
  if (!json) {
    const sheet = getReviewSheet_();
    const rows = sheet.getLastRow() > 1
      ? sheet.getRange(2, 1, sheet.getLastRow() - 1, REVIEW_HEADERS.length).getValues() : [];
    const list = rows
      .filter(r => r[PUBLISH_COL - 1] === true && r[8] === "동의")
      .map(r => ({
        name: r[2] === "실명" ? unclean_(r[1]) : "익명",
        month: Utilities.formatDate(new Date(r[0]), "Asia/Seoul", "yyyy. M."),
        sessions: unclean_(r[7]),
        before: unclean_(r[3]), after: unclean_(r[4]),
        moment: unclean_(r[5]), recommend: unclean_(r[6])
      }))
      .reverse(); // 최신 후기 먼저
    json = JSON.stringify(list);
    cache.put("reviews", json, 120); // 2분간 재사용. 체크 후 2분 안에 사이트에 반영
  }
  return ContentService.createTextOutput(json).setMimeType(ContentService.MimeType.JSON);
}

function unclean_(v) {
  v = String(v || "");
  return /^'[=+\-@]/.test(v) ? v.slice(1) : v;
}

// 처음 한 번 실행: 시트 머리글을 만들고 권한(시트, 메일)을 허용받습니다.
function setup() {
  getSheet_();
  getReviewSheet_();
  getNoteSheet_();
  getSuggestSheet_();
  getRecSheet_();
  MailApp.getRemainingDailyQuota();
}

// ---------- 생각의 방 (/room/) ----------
// 포스트잇은 바로 사이트에 보입니다. 신고가 들어오면 메일이 오고, 3번 쌓이면 자동으로 숨겨집니다.
// 직접 내리려면 '숨김'을 체크, 다시 올리려면 체크를 풉니다. (1분 안에 반영)

const NOTE_SHEET = "포스트잇";
const NOTE_HEADERS = ["접수 시각", "ID", "개념", "내용", "이름", "신고 수", "숨김", "메모"];
const NOTE_HIDE_COL = 7; // '숨김' 체크박스 열 (G)
const REPORT_LIMIT = 3;
const BLOCK = [/(https?:\/\/|www\.|\.(com|net|kr|io|me|ly|co)\b)/i, /\d{2,4}[\s.-]?\d{3,4}[\s.-]?\d{4}/, /[\w.+-]+@[\w-]+\.[\w.]+/];

const SUGGEST_SHEET = "주제 제안";
const SUGGEST_HEADERS = ["접수 시각", "단어", "이유", "메모"];

function saveNote_(p) {
  const text = String(p.text || "").trim().slice(0, 140);
  const name = String(p.name || "").trim().slice(0, 12);
  const id = String(p.id || "").replace(/[^a-z0-9]/g, "").slice(0, 20);
  const concept = String(p.concept || "").replace(/[^a-z0-9-]/g, "").slice(0, 30);
  if (text.length < 2 || !id || !concept) return ok_();
  if (BLOCK.some(re => re.test(text) || re.test(name))) return ok_();
  const sheet = getNoteSheet_();
  sheet.appendRow([new Date(), id, concept, clean_(text), clean_(name), 0, false, ""]);
  sheet.getRange(sheet.getLastRow(), NOTE_HIDE_COL).insertCheckboxes();
  CacheService.getScriptCache().remove("notes");
  return ok_();
}

function reportNote_(p) {
  const id = String(p.id || "").replace(/[^a-z0-9]/g, "");
  if (!id) return ok_();
  const sheet = getNoteSheet_();
  const found = sheet.getRange("B:B").createTextFinder(id).matchEntireCell(true).findNext();
  if (!found) return ok_();
  const r = found.getRow();
  const count = Number(sheet.getRange(r, 6).getValue() || 0) + 1;
  sheet.getRange(r, 6).setValue(count);
  if (count >= REPORT_LIMIT) sheet.getRange(r, NOTE_HIDE_COL).setValue(true);
  CacheService.getScriptCache().remove("notes");
  if (NOTIFY && (count === 1 || count === REPORT_LIMIT)) {
    const to = Session.getEffectiveUser().getEmail();
    const v = sheet.getRange(r, 1, 1, 5).getValues()[0];
    MailApp.sendEmail(to, "[어바웃 프리덤] 포스트잇 신고 " + count + "회" + (count >= REPORT_LIMIT ? " (자동 숨김)" : ""),
      "개념: " + v[2] + "\n내용: " + unclean_(v[3]) + "\n이름: " + unclean_(v[4]) +
      "\n\n내리려면 '포스트잇' 시트 " + r + "행의 '숨김'을 체크하세요. 문제없으면 체크를 풀고 신고 수를 0으로 고치면 됩니다.\n" +
      SpreadsheetApp.getActive().getUrl());
  }
  return ok_();
}

function saveSuggest_(p) {
  const word = String(p.word || "").trim().slice(0, 20);
  if (!word) return ok_();
  getSuggestSheet_().appendRow([new Date(), clean_(word), clean_(String(p.why || "").slice(0, 120)), ""]);
  if (NOTIFY) {
    MailApp.sendEmail(Session.getEffectiveUser().getEmail(), "[어바웃 프리덤] 생각의 방 단어 제안: " + word,
      "이유: " + (p.why || "(없음)") + "\n\n벽에 붙이려면 src/pages/room.html 목록에 한 줄 추가하면 됩니다.");
  }
  return ok_();
}

// 사이트가 읽어 가는 주소: ENDPOINT?action=notes  (숨기지 않은 포스트잇의 ID·개념·내용·이름·시각만 공개)
function notesJson_() {
  const cache = CacheService.getScriptCache();
  let json = cache.get("notes");
  if (!json) {
    const sheet = getNoteSheet_();
    const rows = sheet.getLastRow() > 1
      ? sheet.getRange(2, 1, sheet.getLastRow() - 1, NOTE_HEADERS.length).getValues() : [];
    const list = rows
      .filter(r => r[NOTE_HIDE_COL - 1] !== true && r[1])
      .map(r => ({ id: String(r[1]), c: String(r[2]), text: unclean_(r[3]), name: unclean_(r[4]), t: new Date(r[0]).getTime() }));
    json = JSON.stringify(list.slice(-1000));
    cache.put("notes", json, 60);
  }
  return ContentService.createTextOutput(json).setMimeType(ContentService.MimeType.JSON);
}

function getNoteSheet_() {
  const ss = SpreadsheetApp.getActive();
  let sheet = ss.getSheetByName(NOTE_SHEET);
  if (!sheet) sheet = ss.insertSheet(NOTE_SHEET);
  if (sheet.getLastRow() === 0) { sheet.appendRow(NOTE_HEADERS); sheet.setFrozenRows(1); }
  return sheet;
}

function getSuggestSheet_() {
  const ss = SpreadsheetApp.getActive();
  let sheet = ss.getSheetByName(SUGGEST_SHEET);
  if (!sheet) sheet = ss.insertSheet(SUGGEST_SHEET);
  if (sheet.getLastRow() === 0) { sheet.appendRow(SUGGEST_HEADERS); sheet.setFrozenRows(1); }
  return sheet;
}

// ---------- 서재 추천 (/library/) ----------
// 방문자가 남긴 추천은 '서재 추천' 시트에 쌓이고 바로 서재 아래 '함께 채우는 서재'에 보입니다.
// 내리려면 '숨김'을 체크, 다시 올리려면 체크를 풉니다. (1분 안에 반영) 링크·전화번호·이메일이 들어간 추천은 받지 않습니다.

const REC_SHEET = "서재 추천";
const REC_HEADERS = ["접수 시각", "제목", "종류", "만든 이", "추천 이유", "이럴 때", "이름", "숨김", "메모"];
const REC_HIDE_COL = 8; // '숨김' 체크박스 열 (H)

function saveRecommend_(p) {
  const f = {
    title: String(p.title || "").trim().slice(0, 80), type: String(p.type || "").trim().slice(0, 10),
    by: String(p.by || "").trim().slice(0, 60), why: String(p.why || "").trim().slice(0, 300),
    moment: String(p.moment || "").trim().slice(0, 100), name: String(p.name || "").trim().slice(0, 20)
  };
  if (!f.title || f.why.length < 2) return ok_();
  if (Object.values(f).some(v => BLOCK.some(re => re.test(v)))) return ok_();
  const sheet = getRecSheet_();
  const row = [new Date(), clean_(f.title), clean_(f.type), clean_(f.by), clean_(f.why), clean_(f.moment), clean_(f.name), false, ""];
  sheet.appendRow(row);
  sheet.getRange(sheet.getLastRow(), REC_HIDE_COL).insertCheckboxes();
  CacheService.getScriptCache().remove("recs");
  if (NOTIFY) {
    MailApp.sendEmail(Session.getEffectiveUser().getEmail(), "[어바웃 프리덤] 서재 추천: " + f.title,
      REC_HEADERS.slice(1, 7).map((h, i) => h + ": " + row[i + 1]).join("\n") +
      "\n\n사이트에 바로 올라갔습니다. 내리려면 '서재 추천' 시트 " + sheet.getLastRow() + "행의 '숨김'을 체크하세요.\n" + SpreadsheetApp.getActive().getUrl());
  }
  return ok_();
}

// 사이트가 읽어 가는 주소: ENDPOINT?action=recs  (숨기지 않은 추천의 제목·종류·만든 이·이유·상황·이름·작성 월만 공개)
function recsJson_() {
  const cache = CacheService.getScriptCache();
  let json = cache.get("recs");
  if (!json) {
    const sheet = getRecSheet_();
    const rows = sheet.getLastRow() > 1
      ? sheet.getRange(2, 1, sheet.getLastRow() - 1, REC_HEADERS.length).getValues() : [];
    const list = rows
      .filter(r => r[REC_HIDE_COL - 1] !== true && r[1])
      .map(r => ({
        title: unclean_(r[1]), type: unclean_(r[2]), by: unclean_(r[3]), why: unclean_(r[4]),
        moment: unclean_(r[5]), name: unclean_(r[6]),
        month: Utilities.formatDate(new Date(r[0]), "Asia/Seoul", "yyyy. M.")
      }))
      .reverse();
    json = JSON.stringify(list.slice(0, 300));
    cache.put("recs", json, 60);
  }
  return ContentService.createTextOutput(json).setMimeType(ContentService.MimeType.JSON);
}

function getRecSheet_() {
  const ss = SpreadsheetApp.getActive();
  let sheet = ss.getSheetByName(REC_SHEET);
  if (!sheet) sheet = ss.insertSheet(REC_SHEET);
  if (sheet.getLastRow() === 0) { sheet.appendRow(REC_HEADERS); sheet.setFrozenRows(1); }
  return sheet;
}
