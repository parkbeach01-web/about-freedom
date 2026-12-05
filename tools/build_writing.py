"""글 섹션 빌드 스크립트

posts/*.md (머리말 + 마크다운 본문)를 읽어
  writing/index.html          글 목록
  writing/<slug>/index.html   글 페이지
를 만든다. 실행: python3 tools/build_writing.py  (pip install markdown 필요)

posts/ 파일 머리말 예시:
---
title: 글 제목
date: 2026-12-05
slug: first-post          # 주소에 쓰일 영문 이름 (writing/first-post/)
category: essay           # essay(에세이, 남을 위한 글) 또는 diary(일기, 나를 위한 글)
summary: 목록에 보일 한두 줄 소개
draft: false              # true면 사이트에 올리지 않음
linebreaks: true          # 원문 줄바꿈을 그대로 살릴 때 (선택)
---
"""
import html
import re
import shutil
from pathlib import Path

import markdown

ROOT = Path(__file__).resolve().parent.parent
CATS = {"essay": "에세이", "diary": "일기"}
POSTS = ROOT / "posts"
OUT = ROOT / "writing"

BRAND_SVG = ('<svg class="brand-mark" viewBox="0 0 32 32" fill="none" aria-hidden="true">'
             '<path d="M16 2.5Q16 10.5 23.5 10.5Q16 10.5 16 18.5Q16 10.5 8.5 10.5Q16 10.5 16 2.5Z" fill="currentColor"/>'
             '<path d="M4.5 23.5q2.875-2.6 5.75 0t5.75 0t5.75 0t5.75 0" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>'
             '<path d="M7.4 28.8q2.875-2.6 5.75 0t5.75 0t5.75 0" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" opacity=".55"/></svg>')


def parse(path):
    text = path.read_text(encoding="utf-8")
    m = re.match(r"^---\s*\n(.*?)\n---\s*\n(.*)$", text, re.S)
    if not m:
        raise SystemExit(f"{path.name}: 맨 위에 --- 머리말이 없습니다")
    meta = {}
    for line in m.group(1).splitlines():
        line = line.split(" #", 1)[0].strip()
        if ":" in line:
            k, v = line.split(":", 1)
            meta[k.strip()] = v.strip().strip('"').strip("'")
    for key in ("title", "date", "slug"):
        if not meta.get(key):
            raise SystemExit(f"{path.name}: 머리말에 {key}가 없습니다")
    if meta.get("category", "essay") not in CATS:
        raise SystemExit(f"{path.name}: category는 essay 또는 diary입니다")
    meta.setdefault("category", "essay")
    if meta["slug"] in CATS:
        raise SystemExit(f"{path.name}: slug로 essay, diary는 쓸 수 없습니다")
    if not re.fullmatch(r"[a-z0-9-]+", meta["slug"]):
        raise SystemExit(f"{path.name}: slug는 영문 소문자, 숫자, 하이픈만 씁니다")
    exts = ["extra", "sane_lists"]
    if meta.get("linebreaks", "false").lower() == "true":
        exts.append("nl2br")  # 블로그식 줄바꿈 유지: 한 줄 바꿈 = 줄바꿈, 빈 줄 = 문단
    meta["body"] = markdown.markdown(m.group(2), extensions=exts)
    return meta


def fmt_date(d):
    y, mo, da = d.split("-")
    return f"{y}. {int(mo)}. {int(da)}."


def page(title, desc, body, depth):
    up = "../" * depth
    return f"""<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{html.escape(title)}</title>
<meta name="description" content="{html.escape(desc)}">
<!-- 오픈 전까지 검색 노출 막기. 공개할 때 index.html과 함께 이 줄을 지웁니다 -->
<meta name="robots" content="noindex">
<meta property="og:title" content="{html.escape(title)}">
<meta property="og:description" content="{html.escape(desc)}">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css">
<link rel="icon" href="{up}favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="{up}styles.css">
<link rel="stylesheet" href="{up}writing.css">
</head>
<body>

<a class="skip" href="#main">본문으로 건너뛰기</a>

<header class="site-header">
  <div class="wrap header-inner">
    <a class="brand" href="{up}">
      {BRAND_SVG}<span class="brand-name">About Freedom</span>
      <span class="brand-sub">어바웃 프리덤</span>
    </a>
    <nav class="header-nav" aria-label="주요 메뉴">
      <a class="nav-keep" href="{up}writing/" aria-current="page">글</a>
      <a href="{up}">코칭 소개</a>
      <a class="nav-cta" href="{up}#apply">코칭 신청</a>
    </nav>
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
      <p>상호 어바웃프리덤 / 대표 박규진 / 사업자등록번호 136-13-71653</p>
      <p>이메일 <a href="mailto:parkbeach01@gmail.com">parkbeach01@gmail.com</a></p>
      <p>호스팅 서비스 제공자 Cloudflare, Inc.</p>
      <p><a href="{up}terms.html">이용약관</a> &nbsp; <a href="{up}privacy.html">개인정보처리방침</a></p>
    </div>
  </div>
</footer>
</body>
</html>
"""


CTA = """
  <aside class="post-cta">
    <p class="post-cta-kicker">1:1 라이프 코칭</p>
    <p class="post-cta-text">글을 읽으며 떠오른 고민이 있다면, 90분 동안 함께 정리해 볼 수 있습니다.</p>
    <a class="btn" href="../../#apply">코칭 신청하기</a>
  </aside>"""


def main():
    posts = [parse(p) for p in sorted(POSTS.glob("*.md"))] if POSTS.exists() else []
    posts = [p for p in posts if p.get("draft", "false").lower() != "true"]
    slugs = [p["slug"] for p in posts]
    if len(slugs) != len(set(slugs)):
        raise SystemExit("slug가 겹치는 글이 있습니다")
    posts.sort(key=lambda p: p["date"], reverse=True)

    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir()

    for p in posts:
        desc = p.get("summary") or p["title"]
        body = f"""  <article class="post wrap-narrow">
    <header class="post-head">
      <p class="post-kicker"><a href="../">글</a> · <a href="../{p['category']}/">{CATS[p['category']]}</a></p>
      <h1>{html.escape(p['title'])}</h1>
      <p class="post-date"><time datetime="{p['date']}">{fmt_date(p['date'])}</time> · 박규진</p>
    </header>
    <div class="post-body">
{p['body']}
    </div>
{CTA}
    <p class="post-back"><a href="../">← 글 목록으로</a></p>
  </article>"""
        d = OUT / p["slug"]
        d.mkdir()
        (d / "index.html").write_text(
            page(f"{p['title']} | 박규진, About Freedom", desc, body, 2), encoding="utf-8")

    def listing_page(sel, out_dir, depth):
        shown = [p for p in posts if sel is None or p["category"] == sel]
        up = "../" * (depth - 1)
        if shown:
            items = "\n".join(
                f"""      <li class="post-item">
        <a href="{up}{p['slug']}/">
          <span class="post-meta"><time datetime="{p['date']}">{fmt_date(p['date'])}</time> · {CATS[p['category']]}</span>
          <h2>{html.escape(p['title'])}</h2>
          {f'<p>{html.escape(p["summary"])}</p>' if p.get("summary") else ''}
        </a>
      </li>""" for p in shown)
            listing = f'    <ul class="post-list">\n{items}\n    </ul>'
        else:
            listing = '    <p class="post-empty">첫 글을 준비하고 있습니다.</p>'
        tabs = [(None, "전체", f"{up}"), ("essay", "에세이", f"{up}essay/"), ("diary", "일기", f"{up}diary/")]
        tab_html = "".join(
            f'<a href="{href}"{" aria-current=\"page\"" if key == sel else ""}>{label}</a>'
            for key, label, href in tabs)
        lead = {
            None: "나를 알아가는 일, 선택과 방향, 일과 삶에 대해 생각하고 쓴 글을 모읍니다.",
            "essay": "읽는 분과 나누고 싶은 생각을 정리한 글입니다.",
            "diary": "나를 위해 남겨 둔 기억과 감정의 기록입니다.",
        }[sel]
        body = f"""  <section class="writing-hero wrap-narrow">
    <p class="post-kicker">글</p>
    <h1>자유로운 삶에 대하여</h1>
    <p class="writing-lead">{lead}</p>
    <nav class="writing-tabs" aria-label="글 분류">{tab_html}</nav>
  </section>
  <section class="wrap-narrow writing-list">
{listing}
  </section>"""
        title = "글" if sel is None else CATS[sel]
        out_dir.mkdir(exist_ok=True)
        (out_dir / "index.html").write_text(
            page(f"{title} | 박규진, About Freedom", "박규진 코치가 자유로운 삶, 나를 아는 일, 선택과 방향에 대해 쓴 글", body, depth),
            encoding="utf-8")

    listing_page(None, OUT, 1)
    for key in CATS:
        listing_page(key, OUT / key, 2)
    print(f"글 {len(posts)}편 빌드 완료")


if __name__ == "__main__":
    main()
