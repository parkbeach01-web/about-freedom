"""사이트 빌드 스크립트

실행: python3 tools/build.py   (pip install markdown pyyaml 필요)

1) src/pages/*.html (머리말 + 본문 조각)  → 공통 머리글·바닥글을 붙여 각 주소에 index.html 생성
   home → /, about → /about/, programs → /programs/, coaching → /programs/coaching/
   library → /library/ (서재 목록은 src/library.md 한 파일만 고치면 됩니다)
2) posts/*.md (머리말 + 마크다운)          → /writing/ 목록, /writing/essay/, /writing/record/, /writing/<slug>/

posts/ 머리말 예시:
---
title: 글 제목
date: 2026-12-05
category: essay           # essay(에세이), record(오늘의 기록, 말로 남긴 그날의 생각)
slug: first-post          # 주소에 쓰일 영문 이름 (writing/first-post/)
summary: 목록에 보일 한두 줄 소개
linebreaks: true          # 블로그 원문처럼 문장마다 줄을 바꾼 글: 문단으로 이어 붙이고 인용만 줄바꿈 유지 (선택)
draft: false              # true면 사이트에 올리지 않음
---

프로그램 카드는 아래 PROGRAMS에서 고칩니다.
"""
import html
import json
import re
import shutil
from pathlib import Path

import markdown

try:
    import yaml  # pip install pyyaml (없으면 한 줄씩 읽는 방식으로 대신 읽음)
except ImportError:
    yaml = None

ROOT = Path(__file__).resolve().parent.parent


def asset(path):
    """CSS·JS 주소 뒤에 파일 내용 해시를 붙여, 고칠 때마다 브라우저가 새 파일을 받게 합니다."""
    import hashlib
    data = (ROOT / path.lstrip("/")).read_bytes()
    return f"{path}?v={hashlib.md5(data).hexdigest()[:8]}"
POSTS = ROOT / "posts"
PAGES = ROOT / "src" / "pages"
OUT = ROOT / "writing"
CATS = {"essay": "에세이", "record": "오늘의 기록"}
SITE = "https://about-freedom.com"   # 대표 주소. canonical·공유 미리보기·사이트맵에 씁니다
DEFAULT_OG = "/images/vision-dock.jpg"
SITEMAP = []  # (주소, 수정일) — 빌드하면서 모읍니다. noindex 페이지는 넣지 않습니다

# 검색엔진·AI 검색이 읽는 구조화 데이터(JSON-LD). 모든 페이지에 사이트·사람·브랜드를 넣고,
# 글에는 BlogPosting, 프로그램 페이지에는 Service를 더합니다.
PERSON = {"@type": "Person", "@id": SITE + "/#person", "name": "박규진", "url": SITE + "/about/",
          "jobTitle": "라이프 코치, 교육 기획자", "image": SITE + "/images/profile.jpg",
          "worksFor": {"@id": SITE + "/#org"}}
ORG = {"@type": "Organization", "@id": SITE + "/#org", "name": "어바웃프리덤",
       "alternateName": ["About Freedom", "어바웃 프리덤", "About Freedom 어바웃 프리덤"], "url": SITE + "/",
       "logo": SITE + "/images/icons/logo-512.png", "founder": {"@id": SITE + "/#person"}}
# 구글 검색 결과 맨 위 사이트 이름은 이 name을 씁니다(2026-12-18 규진 지정)
WEBSITE = {"@type": "WebSite", "@id": SITE + "/#website", "name": "어바웃프리덤",
           "alternateName": ["About Freedom", "about-freedom.com"], "url": SITE + "/", "inLanguage": "ko-KR", "publisher": {"@id": SITE + "/#org"}}
SERVICES = {  # 주소 → (서비스 이름, 설명, 1회 가격). 가격이 바뀌면 여기도 고칩니다
    "/programs/coaching/": ("1:1 라이프 코칭", "나의 선택과 방향에 확신을 갖고 자유롭게 살아가도록 돕는 1:1 라이프 코칭", 55000),
    "/programs/bookclub/": ("독서모임", "고전 한 권을 읽고 나를 함께 들여다보는 소규모 독서모임", 30000),
}


def json_ld(url, title, desc, og_type, lastmod, img):
    graph = [WEBSITE, ORG, PERSON]
    if og_type == "article":
        graph.append({"@type": "BlogPosting", "headline": title.split(" | ")[0], "description": desc,
                      "datePublished": lastmod, "dateModified": lastmod, "inLanguage": "ko-KR",
                      "url": SITE + url, "mainEntityOfPage": SITE + url, "image": SITE + img,
                      "author": {"@id": SITE + "/#person"}, "publisher": {"@id": SITE + "/#org"}})
    if url in SERVICES:
        name, sdesc, price = SERVICES[url]
        graph.append({"@type": "Service", "name": name, "description": sdesc, "url": SITE + url,
                      "provider": {"@id": SITE + "/#org"}, "areaServed": "KR", "inLanguage": "ko-KR",
                      "offers": {"@type": "Offer", "price": price, "priceCurrency": "KRW"}})
    data = json.dumps({"@context": "https://schema.org", "@graph": graph}, ensure_ascii=False)
    return '\n<script type="application/ld+json">' + data.replace("</", "<\\/") + "</script>"

PROGRAMS = [
    {
        "id": "coaching", "name": "1:1 라이프 코칭", "status": "open", "label": "신청 가능",
        "desc": "나의 자유로운 삶을 위한 정리와 설계. 지금의 고민을 함께 들여다보고 나만의 기준과 다음 방향을 찾습니다.",
        "meta": "90분 · 회당 55,000원 · 서울 오프라인 / 온라인",
        "href": "/programs/coaching/", "cta": "자세히 보고 신청하기",
    },
    {
        "id": "workshop", "name": "워크숍: 경계", "status": "soon", "label": "준비 중",
        "hidden": True,  # 2026-12-11 잠시 내림. 다시 올릴 때 이 줄만 지우면 됩니다.
        "desc": "나를 지키면서도 관계를 잃지 않는 법. 내 경계가 어디까지인지 알아보고, 그것을 말로 꺼내는 연습을 소규모로 함께합니다.",
        "meta": "소규모 · 오프라인",
        "href": "/programs/#notify", "cta": "열리면 알림 받기",
    },
    {
        "id": "bookclub", "name": "독서모임", "status": "open", "label": "1회차 신청 중",
        "desc": "한 달에 한 번, 고전 한 권을 읽고 각자의 삶에 비추어 이야기 나눕니다. 회차마다 신청합니다.",
        "meta": "진행자 포함 4명 · 회당 30,000원 · 회차별 신청",
        "href": "/programs/bookclub/", "cta": "자세히 보고 신청하기",
    },
]

NAV = [("about", "소개", "/about/"), ("writing", "글", "/writing/"), ("library", "아카이빙", "/library/"), ("programs", "프로그램", "/programs/")]
# 사색의 숲(/forest/)은 12-12 사용자 요청으로 메뉴에서 내림. 페이지는 남아 있음. 다시 올리려면 위 목록 끝에 ("forest", "사색의 숲", "/forest/") 추가

BRAND_SVG = ('<svg class="brand-mark" viewBox="0 0 32 32" fill="none" aria-hidden="true">'
             '<path d="M16 2.5Q16 10.5 23.5 10.5Q16 10.5 16 18.5Q16 10.5 8.5 10.5Q16 10.5 16 2.5Z" fill="currentColor"/>'
             '<path d="M4.5 23.5q2.875-2.6 5.75 0t5.75 0t5.75 0t5.75 0" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>'
             '<path d="M7.4 28.8q2.875-2.6 5.75 0t5.75 0t5.75 0" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" opacity=".55"/></svg>')


def yaml_meta(src):
    """머리말을 YAML로 읽습니다. 모바일 편집 화면(Pages CMS)이 긴 소개를 여러 줄로 접거나
    따옴표를 붙여 저장해도 같은 값으로 읽히게 합니다. PyYAML이 없거나 YAML이 아니면 None."""
    if yaml is None:
        return None
    try:
        data = yaml.safe_load(src)
    except yaml.YAMLError:
        return None
    if not isinstance(data, dict):
        return None
    meta = {}
    for k, v in data.items():
        if isinstance(v, bool):
            v = "true" if v else "false"
        elif v is None:
            v = ""
        elif hasattr(v, "isoformat"):
            v = v.isoformat()[:10]
        meta[str(k)] = str(v).strip()
    return meta


def front_matter(text, name):
    m = re.match(r"^---\s*\n(.*?)\n---\s*\n(.*)$", text, re.S)
    if not m:
        raise SystemExit(f"{name}: 맨 위에 --- 머리말이 없습니다")
    meta = yaml_meta(m.group(1))
    if meta is not None:
        return meta, m.group(2)
    meta = {}
    for line in m.group(1).splitlines():
        line = line.split(" #", 1)[0].strip()
        if ":" in line:
            k, v = line.split(":", 1)
            v = v.strip()
            if len(v) >= 2 and v[0] == v[-1] and v[0] in "\"'":  # 양끝이 같은 따옴표일 때만 벗김
                v = v[1:-1]
            meta[k.strip()] = v
    return meta, m.group(2)


def page(title, desc, body, nav, extra_css=(), og_image=None, noindex_always=False, app=None, url="/", og_type="website", lastmod=None):
    links = "\n      ".join(
        f'<a href="{href}"{" aria-current=\"page\"" if key == nav else ""}>{label}</a>'
        for key, label, href in NAV)
    css = "".join(f'\n<link rel="stylesheet" href="{asset(c)}">' for c in extra_css)
    # 후기 작성 화면처럼 공개 후에도 검색에 안 잡혀야 하는 페이지
    robots = '\n<meta name="robots" content="noindex"><!-- 공개 후에도 유지 -->' if noindex_always else ""
    if not noindex_always:
        SITEMAP.append((url, lastmod))
    img = og_image or DEFAULT_OG
    ld = "" if noindex_always else json_ld(url, title, desc, og_type, lastmod, img)
    og = (f'\n<meta property="og:image" content="{SITE}{img}">'
          '\n<meta name="twitter:card" content="summary_large_image">')
    # 사색의 숲: 휴대폰 홈 화면에 추가하면 앱처럼 전체화면으로 열림
    app_head = ('\n<link rel="manifest" href="/manifest-forest.webmanifest">'
                '\n<meta name="theme-color" content="#070B17">'
                '\n<meta name="mobile-web-app-capable" content="yes">'
                '\n<meta name="apple-mobile-web-app-capable" content="yes">'
                '\n<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">'
                '\n<meta name="apple-mobile-web-app-title" content="사색의 숲">'
                '\n<link rel="apple-touch-icon" href="/images/app/apple-touch-icon.png">') if app == "forest" else ""
    # 사색의 숲은 위 app_head에 자기 아이콘이 있음
    touch_icon = "" if app == "forest" else '\n<link rel="apple-touch-icon" href="/images/icons/apple-touch-icon.png">'
    viewport = "width=device-width, initial-scale=1, viewport-fit=cover" if app else "width=device-width, initial-scale=1"
    return f"""<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="naver-site-verification" content="111ff857278054283662b13c5b281bb0970d3cfc">
<meta name="viewport" content="{viewport}">
<title>{html.escape(title)}</title>
<meta name="description" content="{html.escape(desc)}">{robots}
<link rel="canonical" href="{SITE}{url}">
<meta property="og:type" content="{og_type}">
<meta property="og:site_name" content="어바웃프리덤">
<meta property="og:locale" content="ko_KR">
<meta property="og:url" content="{SITE}{url}">
<meta property="og:title" content="{html.escape(title)}">
<meta property="og:description" content="{html.escape(desc)}">{og}{ld}{app_head}
<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css">
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/images/icons/favicon-96.png" type="image/png" sizes="96x96">{touch_icon}
<link rel="stylesheet" href="{asset('/styles.css')}">{css}
<script>document.documentElement.classList.add("js")</script>
</head>
<body>

<a class="skip" href="#main">본문으로 건너뛰기</a>

<header class="site-header">
  <div class="wrap header-inner">
    <a class="brand" href="/">
      {BRAND_SVG}<span class="brand-name">About Freedom</span>
      <span class="brand-sub">어바웃 프리덤</span>
    </a>
    <div class="header-right">
      <nav class="header-nav" id="site-nav" aria-label="주요 메뉴">
      {links}
      </nav>
      <a class="nav-cta" href="/programs/">신청하기</a>
      <!-- 휴대폰에서는 메뉴를 접고 이 버튼으로 엽니다 (app.js) -->
      <button class="nav-toggle" type="button" aria-expanded="false" aria-controls="site-nav" aria-label="메뉴 열기"><span></span></button>
    </div>
  </div>
</header>

<main id="main">
{body}
</main>

<footer class="site-footer">
  <div class="wrap footer-grid">
    <div>
      <p class="footer-brand">{BRAND_SVG}About Freedom</p>
      <p>자유로운 삶에 대하여</p>
    </div>
    <div class="footer-info">
      <p>상호 어바웃프리덤 / 대표 박규진 / 사업자등록번호 <span class="nowrap">136-13-71653</span></p>
      <p>이메일 <a href="mailto:parkbeach01@gmail.com">parkbeach01@gmail.com</a></p>
      <!-- TODO: 전화번호, 통신판매업 신고번호, 공정위 사업자정보 확인 링크 추가 (주소는 보류) -->
      <!-- TODO: 블로그, 유튜브 주소가 생기면 링크 추가 -->
      <p>호스팅 서비스 제공자 Cloudflare, Inc.</p>
      <p><a href="/terms.html">이용약관</a> &nbsp; <a href="/privacy.html">개인정보처리방침</a></p>
    </div>
  </div>
</footer>

<script src="{asset('/app.js')}" defer></script>
</body>
</html>
"""


def fmt_date(d):
    y, mo, da = d.split("-")
    return f"{y}. {int(mo)}. {int(da)}."


# ---------- 글 ----------

def parse_post(path):
    meta, body = front_matter(path.read_text(encoding="utf-8"), path.name)
    for key in ("title", "date", "slug"):
        if not meta.get(key):
            raise SystemExit(f"{path.name}: 머리말에 {key}가 없습니다")
    meta.setdefault("category", "essay")
    if meta["category"] not in CATS:
        raise SystemExit(f"{path.name}: category는 essay, record 중 하나입니다")
    if meta["slug"] in CATS or not re.fullmatch(r"[a-z0-9-]+", meta["slug"]):
        raise SystemExit(f"{path.name}: slug는 영문 소문자, 숫자, 하이픈만 쓰고 essay/record는 쓸 수 없습니다")
    exts = ["extra", "sane_lists"]
    if meta.get("linebreaks", "false").lower() == "true":
        # 블로그 원문은 문장마다 줄을 바꿔 두었는데, 화면 폭보다 긴 줄이 다시 꺾이면서
        # 짧은 꼬리 줄이 생깁니다. 그래서 본문은 빈 줄 기준 문단으로만 나누고 줄 안은 이어 붙입니다.
        # 인용(> 로 시작하는 줄, 노랫말 등)만 원문 줄바꿈을 그대로 살립니다.
        lines = body.split("\n")
        for i, line in enumerate(lines[:-1]):
            if line.startswith(">") and lines[i + 1].startswith(">") and lines[i + 1].strip() != ">":
                lines[i] = line.rstrip() + "  "
        body = "\n".join(lines)
    meta["body"] = markdown.markdown(body, extensions=exts)
    return meta


def post_items(posts):
    if not posts:
        return '    <p class="post-empty">첫 글을 준비하고 있습니다.</p>'
    items = "\n".join(
        f"""      <li class="post-item">
        <a href="/writing/{p['slug']}/">
          <span class="post-meta"><time datetime="{p['date']}">{fmt_date(p['date'])}</time> · {CATS[p['category']]}</span>
          <h3>{html.escape(p['title'])}</h3>
          {f'<p>{html.escape(p["summary"])}</p>' if p.get("summary") else ''}
        </a>
      </li>""" for p in posts)
    return f'    <ul class="post-list">\n{items}\n    </ul>'


CTA = """
  <aside class="post-cta">
    <p class="post-cta-kicker">1:1 라이프 코칭</p>
    <p class="post-cta-text">글을 읽으며 떠오른 고민이 있다면, 90분 동안 함께 정리해 볼 수 있습니다.</p>
    <a class="btn" href="/programs/coaching/">코칭 알아보기</a>
  </aside>"""


def build_writing(posts):
    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir()
    css = ["/writing.css"]
    for p in posts:
        body = f"""  <article class="post wrap-narrow">
    <header class="post-head">
      <p class="post-kicker"><a href="/writing/">글</a> · <a href="/writing/{p['category']}/">{CATS[p['category']]}</a></p>
      <h1>{html.escape(p['title'])}</h1>
      <p class="post-date"><time datetime="{p['date']}">{fmt_date(p['date'])}</time> · 박규진</p>
    </header>
    <div class="post-body">
{p['body']}
    </div>
{CTA}
    <p class="post-back"><a href="/writing/">← 글 목록으로</a></p>
  </article>"""
        d = OUT / p["slug"]
        d.mkdir()
        (d / "index.html").write_text(
            page(f"{p['title']} | 박규진, About Freedom", p.get("summary") or p["title"], body, "writing", css,
                 og_image=p.get("og_image"), url=f"/writing/{p['slug']}/", og_type="article", lastmod=p["date"]),
            encoding="utf-8")

    leads = {
        None: "나를 알아가는 일, 선택과 방향, 일과 삶에 대해 생각하고 쓴 글을 모읍니다.",
        "essay": "",
        "record": "그날 든 생각을 말로 털어놓고 받아 적은 기록입니다.",
    }
    for sel in [None, *CATS]:
        # '전체' 탭 없음(12-09 사용자 요청): /writing/ 첫 화면은 에세이 목록
        cur = sel or "essay"
        shown = [p for p in posts if p["category"] == cur]
        tabs = [("essay", "에세이", "/writing/essay/"), ("record", "오늘의 기록", "/writing/record/")]
        tab_html = "".join(
            f'<a href="{href}"{" aria-current=\"page\"" if key == cur else ""}>{label}</a>' for key, label, href in tabs)
        # 목록은 다른 페이지처럼 왼쪽 정렬 넓은 틀(wrap) 안에, 읽기 좋은 폭으로 둡니다. 글 본문만 가운데 좁은 단
        body = f"""  <section class="wrap writing-hero">
    <h1>글</h1>
    <p class="writing-lead">{leads[cur]}</p>
    <nav class="writing-tabs" aria-label="글 분류">{tab_html}</nav>
  </section>
  <section class="wrap writing-list">
{post_items(shown)}
  </section>"""
        out = OUT if sel is None else OUT / sel
        out.mkdir(exist_ok=True)
        title = "글" if sel is None else CATS[sel]
        latest = shown[0]["date"] if shown else None
        (out / "index.html").write_text(
            page(f"{title} | 박규진, About Freedom", "박규진이 자유롭게 살아가는 것에 대해 쓴 에세이와 기록", body, "writing", css,
                 url="/writing/" if sel is None else f"/writing/{sel}/", lastmod=latest),
            encoding="utf-8")


# ---------- 페이지 ----------

def program_cards():
    cards = "\n".join(
        f"""        <li class="prog-card is-{p['status']}" id="{p['id']}">
          <span class="prog-status">{p['label']}</span>
          <h3>{html.escape(p['name'])}</h3>
          <p class="prog-desc">{html.escape(p['desc'])}</p>
          {f'<p class="prog-meta">{html.escape(p["meta"])}</p>' if p.get("meta") else ''}
          <a class="{'btn' if p['status'] == 'open' else 'text-link'}" href="{p['href']}">{p['cta']}{'' if p['status'] == 'open' else ' →'}</a>
        </li>""" for p in PROGRAMS if not p.get("hidden"))
    return f'      <ul class="prog-cards">\n{cards}\n      </ul>'


def room_words():
    """src/room-words.json → 사색의 숲 단어 버튼 목록 (빈터별로 묶음)"""
    import json
    src = ROOT / "src" / "room-words.json"
    if not src.exists():
        return ""
    data = json.loads(src.read_text(encoding="utf-8"))
    out = []
    for h in data["groups"]:
        items = "".join(
            f'<li><button class="concept" type="button" data-id="{w["id"]}" data-house="{h["id"]}" data-q="{html.escape(w["q"])}">{html.escape(w["word"])}</button></li>'
            for w in h["words"])
        out.append(f'        <li class="word-house" data-house="{h["id"]}" data-name="{html.escape(h["name"])}" data-color="{h["color"]}">'
                   f'<span class="word-house-name">{html.escape(h["name"])}</span><ul>{items}</ul></li>')
    return "\n".join(out)


# ---------- 서재 ----------

LIB_FIELDS = {"종류": "kind", "만든 이": "by", "주제": "topics", "이럴 때": "moments",
              "함께": "links", "한 줄": "line", "추천": "for", "이미지": "img", "링크": "url"}
LIB_KINDS = ["책", "영화", "드라마", "웹툰", "유튜브", "영상", "강연", "음악"]


def parse_library():
    """src/library.md → 서재 항목 목록. '## 제목' 아래 '- 항목: 내용' 줄들."""
    src = ROOT / "src" / "library.md"
    if not src.exists():
        return []
    items, cur = [], None
    for n, raw in enumerate(src.read_text(encoding="utf-8").splitlines(), 1):
        line = raw.strip()
        if line.startswith("## "):
            cur = {"title": line[3:].strip()}
            items.append(cur)
        elif line.startswith("#") or not line:
            continue
        elif cur is not None and line.startswith("-") and ":" in line:
            k, v = line.lstrip("- ").split(":", 1)
            key = LIB_FIELDS.get(k.strip())
            if not key:
                raise SystemExit(f"src/library.md {n}번째 줄: '{k.strip()}'은 모르는 항목입니다 ({', '.join(LIB_FIELDS)})")
            v = v.strip()
            cur[key] = [t.strip() for t in v.split(",") if t.strip()] if key in ("topics", "moments", "links") else v
    titles = {i["title"] for i in items}
    for i, it in enumerate(items):
        it["id"] = f"i{i + 1}"
        it.setdefault("kind", "")
        for key in ("topics", "moments", "links"):
            it.setdefault(key, [])
        if it["kind"] and it["kind"] not in LIB_KINDS:
            raise SystemExit(f"src/library.md '{it['title']}': 종류는 {', '.join(LIB_KINDS)} 중 하나입니다")
        for l in it["links"]:
            if l not in titles:
                raise SystemExit(f"src/library.md '{it['title']}': 함께에 쓴 '{l}'이 목록에 없습니다")
    return items


LINK_SITES = [("youtube.com", "유튜브에서 보기"), ("youtu.be", "유튜브에서 보기"), ("aladin.co.kr", "알라딘에서 보기"),
              ("comic.naver.com", "네이버웹툰에서 보기"), ("webtoon.kakao.com", "카카오웹툰에서 보기"),
              ("page.kakao.com", "카카오페이지에서 보기"), ("watcha.com", "왓챠피디아에서 보기")]


def link_btn(url):
    if not url:
        return ""
    label = next((l for host, l in LINK_SITES if host in url), "보러 가기")
    return f'<a class="lib-link" href="{html.escape(url)}" target="_blank" rel="noopener">{label} ↗</a>'


def library_html():
    import json
    items = parse_library()
    if not items:
        return '<p class="post-empty">목록을 준비하고 있습니다.</p>'
    by_title = {i["title"]: i for i in items}
    # 서로 이어진 콘텐츠: 함께(양방향) + 같은 주제 수가 많은 순
    for it in items:
        rel = {}
        for o in items:
            if o is it:
                continue
            score = len(set(it["topics"]) & set(o["topics"])) + len(set(it["moments"]) & set(o["moments"]))
            if o["title"] in it["links"] or it["title"] in o["links"]:
                score += 10
            if score:
                rel[o["title"]] = score
        it["related"] = [t for t, _ in sorted(rel.items(), key=lambda x: -x[1])[:4]]

    def chips(name, values, cls):
        b = "".join(f'<button type="button" class="lib-chip {cls}" data-{name}="{html.escape(v)}">{html.escape(v)}</button>'
                    for v in values)
        return b

    def ordered(key):
        seen = []
        for it in items:
            for v in it[key]:
                if v not in seen:
                    seen.append(v)
        return seen

    kinds = [k for k in LIB_KINDS if any(i["kind"] == k for i in items)]
    topics, moments = ordered("topics"), ordered("moments")
    filt = f"""    <div class="lib-filters" id="lib-filters">
      <div class="lib-row"><span class="lib-row-label">종류</span><div class="lib-chips">
        <button type="button" class="lib-chip is-on" data-kind="">전체</button>{chips("kind", kinds, "")}</div></div>
      <div class="lib-row"><span class="lib-row-label">주제</span><div class="lib-chips">{chips("tag", topics, "is-topic")}</div></div>
      {f'<div class="lib-row"><span class="lib-row-label">이럴 때</span><div class="lib-chips">{chips("tag", moments, "is-moment")}</div></div>' if moments else ''}
      <div class="lib-row lib-tools">
        <input type="search" id="lib-q" placeholder="제목이나 이름으로 찾기" aria-label="아카이빙 검색">
        <div class="lib-view" role="tablist" aria-label="보기 방식">
          <button type="button" class="is-on" data-view="list">목록</button><button type="button" data-view="map">연결 지도</button>
        </div>
      </div>
      <p class="lib-state" id="lib-state" aria-live="polite"></p>
    </div>"""
    cards = []
    for it in items:
        tags = "".join(f'<button type="button" class="lib-tag is-topic" data-tag="{html.escape(t)}">#{html.escape(t)}</button>' for t in it["topics"])
        tags += "".join(f'<button type="button" class="lib-tag is-moment" data-tag="{html.escape(t)}">{html.escape(t)}</button>' for t in it["moments"])
        rel = "".join(f'<a href="#{by_title[t]["id"]}" data-goto="{by_title[t]["id"]}">{html.escape(t)}</a>' for t in it["related"])
        img = it.get("img", "")
        if img and not img.startswith(("http://", "https://", "/")):
            if not (ROOT / "images" / "library" / img).exists():
                raise SystemExit(f"src/library.md '{it['title']}': images/library/{img} 파일이 없습니다")
            img = f"/images/library/{img}"
        thumb = (f'<img src="{html.escape(img)}" alt="" loading="lazy" referrerpolicy="no-referrer">' if img
                 else f'<span>{html.escape(it["kind"][:1] or "✦")}</span>')
        cards.append(f"""      <li class="lib-card" id="{it['id']}" data-kind="{html.escape(it['kind'])}" data-tags="{html.escape('|'.join(it['topics'] + it['moments']))}">
        <div class="lib-head">
          <div class="lib-thumb{'' if img else ' is-empty'}" aria-hidden="true">{thumb}</div>
          <div>
            <p class="lib-kind">{html.escape(it['kind'])}{f' · {html.escape(it["by"])}' if it.get('by') else ''}</p>
            <h3>{html.escape(it['title'])}</h3>
          </div>
        </div>
        {f'<p class="lib-line">{html.escape(it["line"])}</p>' if it.get('line') else ''}
        {f'<p class="lib-for"><span>이런 분께</span>{html.escape(it["for"])}</p>' if it.get('for') else ''}
        {f'<div class="lib-tags">{tags}</div>' if tags else ''}
        {link_btn(it.get("url", ""))}
        {f'<p class="lib-rel"><span>관련 콘텐츠</span>{rel}</p>' if rel else ''}
      </li>""")
    data = json.dumps([{k: it[k] for k in ("id", "title", "kind", "topics", "moments", "links")} for it in items], ensure_ascii=False).replace("</", "<\\/")
    return f"""{filt}
    <ul class="lib-list" id="lib-list">
{chr(10).join(cards)}
    </ul>
    <div class="lib-map" id="lib-map" hidden><svg id="lib-svg" role="img" aria-label="콘텐츠와 주제의 연결 지도"></svg>
      <p class="lib-map-hint">주제(금색)를 누르면 그 주제의 콘텐츠만 보이고, 콘텐츠를 누르면 목록에서 찾아 줍니다. 끌어서 옮길 수 있습니다.</p></div>
    <script id="lib-data" type="application/json">{data}</script>"""


def build_pages(posts):
    recent = post_items(posts[:3]).replace("    <", "      <", 1)
    for src in sorted(PAGES.glob("*.html")):
        meta, body = front_matter(src.read_text(encoding="utf-8"), src.name)
        body = body.replace("{{RECENT_POSTS}}", recent).replace("{{PROGRAM_CARDS}}", program_cards()).replace("{{ROOM_WORDS}}", room_words())
        if "{{LIBRARY}}" in body:
            body = body.replace("{{LIBRARY}}", library_html())
        for a in ("/room.css", "/room.js", "/room3d.js", "/library.css", "/library.js"):
            body = body.replace(f'"{a}"', f'"{asset(a)}"')
        out = ROOT / meta.get("path", "").strip("/")
        out.mkdir(parents=True, exist_ok=True)
        (out / "index.html").write_text(
            page(meta["title"], meta.get("description", ""), body.rstrip("\n"), meta.get("nav"),
                 ["/writing.css"] if "{{RECENT_POSTS}}" in src.read_text(encoding="utf-8") else (),
                 og_image=meta.get("og_image"), noindex_always=meta.get("noindex") == "always", app=meta.get("app"),
                 url="/" + (meta.get("path", "").strip("/") + "/").lstrip("/")),
            encoding="utf-8")


def build_sitemap():
    """sitemap.xml과 robots.txt. 이용약관·개인정보처리방침은 직접 쓴 파일이라 여기서 더합니다."""
    # "/"는 _redirects로 /about/에 이동하므로 뺌(홈을 다시 쓰면 이 거르기 삭제)
    urls = sorted(set([x for x in SITEMAP if x[0] != "/"] + [("/terms.html", None), ("/privacy.html", None)]))
    rows = "\n".join(
        f"  <url><loc>{SITE}{u}</loc>{f'<lastmod>{d}</lastmod>' if d else ''}</url>" for u, d in urls)
    (ROOT / "sitemap.xml").write_text(
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + rows + "\n</urlset>\n", encoding="utf-8")
    (ROOT / "robots.txt").write_text(
        "User-agent: *\nAllow: /\nDisallow: /review/\n\nSitemap: " + SITE + "/sitemap.xml\n", encoding="utf-8")


def build_llms(posts):
    """llms.txt: AI 검색·챗봇이 사이트를 한눈에 읽도록 정리한 안내문(llmstxt.org 형식)."""
    def line(url, title, desc=""):
        return f"- [{title}]({SITE}{url})" + (f": {desc}" if desc else "")
    progs = [line(u, n, d) + f" (1회 {p:,}원)" for u, (n, d, p) in SERVICES.items()]
    essays = [line(f"/writing/{p['slug']}/", p["title"], p.get("summary", "")) for p in posts]
    text = "\n".join([
        "# About Freedom 어바웃 프리덤",
        "",
        "> 박규진이 운영하는 1인 브랜드. 자유롭게 살아가는 것에 대해 묻고, 쓰고, 나눕니다. "
        "1:1 라이프 코칭과 독서모임을 진행하고, 에세이와 기록을 씁니다. 서울에서 오프라인·온라인으로 진행합니다.",
        "",
        "## 소개",
        line("/about/", "소개", "어바웃 프리덤과 박규진 소개, 경험과 이력"),
        "",
        "## 프로그램",
        line("/programs/", "프로그램", "진행 중인 프로그램 목록"),
        *progs,
        "",
        "## 글",
        *essays,
        "",
        "## Optional",
        line("/library/", "아카이빙", "박규진이 읽고 보며 인상 깊었던 책·영상·글 모음"),
        line("/forest/", "사색의 숲", "가치에 대한 생각을 남기는 3D 참여 공간"),
        line("/terms.html", "이용약관"),
        line("/privacy.html", "개인정보처리방침"),
        "",
    ])
    (ROOT / "llms.txt").write_text(text, encoding="utf-8")


def main():
    posts = [parse_post(p) for p in sorted(POSTS.glob("*.md"))] if POSTS.exists() else []
    posts = [p for p in posts if p.get("draft", "false").lower() != "true"]
    slugs = [p["slug"] for p in posts]
    if len(slugs) != len(set(slugs)):
        raise SystemExit("slug가 겹치는 글이 있습니다")
    posts.sort(key=lambda p: p["date"], reverse=True)
    build_writing(posts)
    build_pages(posts)
    build_sitemap()
    build_llms(posts)
    print(f"글 {len(posts)}편, 페이지 {len(list(PAGES.glob('*.html')))}개 빌드 완료")


if __name__ == "__main__":
    main()
