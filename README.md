# 어바웃 프리덤 — 박규진 라이프 코칭 페이지

- `index.html` 홈, `about/` 소개, `programs/` 프로그램 목록, `programs/coaching/` 1:1 코칭 (모두 `src/pages/`에서 생성)
- `styles.css`, `app.js` (신청서 전송)
- `images/` 사이트용 사진 (EXIF 제거, 웹용 크기)
- `apps-script/` 신청서를 구글 시트에 기록하는 Apps Script 코드와 연결 방법

배포: main 브랜치에 push하면 Cloudflare Pages가 자동 배포합니다.

## 글 올리기

1. `posts/`에 마크다운 파일을 추가합니다. 맨 위 머리말에 title, date(YYYY-MM-DD), slug(영문 주소), summary를 적습니다. `draft: true`면 올리지 않습니다.
2. `pip install markdown pyyaml` 후 `python3 tools/build.py`를 실행하면 `writing/`(글)과 홈·소개·프로그램 페이지가 새로 만들어집니다. 페이지 원본은 `src/pages/`에 있습니다.
3. `posts/`와 `writing/`을 함께 커밋하고 push합니다. GitHub 웹에서 `posts/` 파일만 고쳐도 GitHub Actions(글 페이지 빌드)가 `writing/`을 자동으로 다시 만들어 커밋합니다. 주소는 `/writing/`, 글은 `/writing/<slug>/`입니다.
