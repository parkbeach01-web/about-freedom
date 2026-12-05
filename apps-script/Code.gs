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
    if (p.kind === "review") return saveReview_(p);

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
  MailApp.getRemainingDailyQuota();
}
