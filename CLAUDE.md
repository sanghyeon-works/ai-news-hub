# AI 뉴스 허브 — 작업 인수인계 (Claude 세션용)

다른 PC/노트북의 Claude 세션이 이어서 작업할 수 있도록 지금까지의 변경 내용과 방향성을 정리한 문서.
사용법·설치법 자체는 [README.md](README.md) 에 있으니 여기서는 **맥락·결정·남은 일**만 다룬다.
(최종 갱신: 2026-12-02)

## 프로젝트 한 줄 요약

OpenAI·Anthropic·Google·xAI·Hugging Face·AI타임스·GeekNews·YouTube 등의 소식을 **2시간마다 자동 수집**해
웹 대시보드로 보여주는 Node.js(Express) 서버. DB 는 Node 내장 `node:sqlite` (별도 설치 없음).

- 실행: `npm install` → `npm start` → http://localhost:3000
- 수집만 1회: `npm run collect`
- 요구: **Node 22.5 이상** (개발은 Node 24.17~24.19)

## 최종 목표 (사용자 방향성)

1. **갤럭시 탭에서 서버를 상시 실행** (proot 없이 Termux 기본 Node + Claude Code 2.1.112 — 아래 "중요한 결정" 참고)
2. **휴대폰(다른 와이파이/LTE)에서 접속** → Tailscale 사용. 기기마다 고정 `100.x.x.x` 주소라
   휴대폰·탭의 네트워크가 바뀌어도 같은 주소로 접속됨. 포트포워딩·공개 터널은 비추천
   (대시보드에 인증이 없어 "지금 수집" 버튼까지 누구나 누를 수 있음).
3. **유튜브 영상을 한국어로 요약해서 보여주기** — API 키 없이 **사용자의 Claude Pro 구독**으로
   (`claude -p` CLI 호출). → 구현 완료, PC 에서 검증됨. 탭 환경은 아직 미검증.

## 수집 기준 (자주 헷갈리는 부분)

- 기본은 `src/sources.js` 에 `enabled: true` 로 등록된 소스의 새 글을 **전부** 가져옴.
  예외: `keywords` 정규식이 있는 소스(GeekNews)는 제목이 맞는 글만. 사용자 목적은 "AI 소식 파악" → AI 외 글이 많은 소스는 빼거나 필터.
- 형식 조건만 있음: RSS 는 링크 있는 글만, 스크래핑(Anthropic)은 제목 3자 이상·최대 40개.
- 중복 제거: `소스ID::guid(또는 링크)` 를 PK 로 `INSERT OR IGNORE`.
- 보관: **14일**(`RETENTION_DAYS`). 발행일이 14일 지난 글은 수집 단계에서 아예 저장 안 하고, 저장된 글도 `prune` 으로 삭제.
  날짜 없는 스크래핑 글(Anthropic)은 `seen_at`(마지막으로 목록에 보인 시각) 기준 — 목록에 남아 있는 동안은 유지
  (수집시각 기준으로 지우면 다음 수집 때 '신규'로 다시 들어오기 때문).
- **보관함**: `saved_at` 이 있는 글은 정리 대상에서 제외. 카드의 "보관" 체크박스 → `POST /api/save {id, saved}`,
  "★ 보관함" 탭 → `GET /api/items?saved=1` (보관한 순 정렬).
- 비활성 소스: Meta AI(RSS 400), Threads(JS 렌더링이라 서버로 받으면 본문 없음, RSSHub 403, 공식 API 는 앱 심사 필요 — 사용자에게 설명함).
- 소스를 빼거나 끄면 `pruneInactive` 가 그 소스 글을 다음 수집 때 삭제(보관함 글 제외).

## 2026-10-28 작업 내역 (유튜브 AI 요약 기능)

| 파일 | 변경 |
|------|------|
| `src/summarizer.js` (신규) | `summarize: true` 소스의 요약 대기 글을 `claude -p --model haiku --tools "" --no-session-persistence --output-format text` 로 요약. 프롬프트는 stdin 으로 전달, cwd 는 OS 임시폴더(프로젝트 CLAUDE.md 를 읽지 않게). Windows 는 `claude.cmd` 라 shell 경유(인자 고정값을 한 줄 문자열로 → DEP0190 경고 회피). 동시 실행 잠금, 실패 시 그 회차 즉시 중단. |
| `src/storage.js` | `ensureColumn()` 마이그레이션으로 `content`(요약용 원문), `ai_summary`, `ai_status`(null/done/skip/error), `ai_tries` 컬럼 추가. 기존 글의 비어 있는 summary/content 백필. `pendingSummaries / saveSummary / markSummary / summaryStats` 추가. 검색에 `ai_summary` 포함. `/api/items` 응답에서 `content` 제외. |
| `src/collector.js` | **버그 수정**: 유튜브 설명이 `<media:group><media:description>` 안에 있어 기존엔 summary 가 비어 있었음 → `mediaDescriptionOf()` 로 추출. 줄바꿈 살린 원문을 `content` 로 저장(`plain()`, 최대 5000자). |
| `src/sources.js` | 유튜브 3개 채널에 `summarize: true`. 필드 설명 주석 추가. |
| `src/server.js` / `scheduler.js` / `collect-once.js` | 수집 후 `summarizePending()` 이어서 실행. 서버 시작 시 밀린 요약 처리. `/api/refresh` 는 응답 먼저 보내고 요약은 백그라운드. `/api/status` 에 `summary` 현황 추가. |
| `public/app.js`, `styles.css` | 카드에 "AI 요약" 박스(있으면 원래 설명 대신 표시), 사이드 상자에 "AI 요약 n건 완료 · 대기 n". |
| `README.md`, `.env.example` | AI 요약 설명, 환경변수, **갤럭시 탭 설치 가이드**(proot 우분투·Claude Code 로그인·Termux:Boot 자동시작·Tailscale) 추가. |

환경변수: `AI_SUMMARY`(on/off), `CLAUDE_BIN`, `SUMMARY_MODEL`(기본 haiku), `SUMMARY_MAX_PER_RUN`(기본 5).
번역(10-30 추가): `AI_TRANSLATE`, `TRANSLATE_MODEL`, `TRANSLATE_BATCH`(5), `TRANSLATE_MAX_PER_RUN`(0=무제한).

검증: PC(Windows, Claude Code 2.1.x Pro 로그인)에서 `npm run collect` → 9건 요약 성공, 대시보드 표시 확인.

## 2026-10-30 작업 내역

- **DeepMind 피드 수집 실패 수정**: 서버가 요청 안 해도 gzip 으로 응답 → `rss.parseURL` 이 압축을 못 풀어 깨짐.
  `collector.js` 에서 `fetch`(자동 압축 해제)로 받은 뒤 `rss.parseString`. 스크래핑도 같은 `fetchText()` 사용.
- 보관 기간 90일 → 14일 + 수집 단계 사전 필터 (OpenAI·HF 대량 insert/삭제 반복 문제 해소).
- 보관함 기능 (`saved_at` 컬럼, `/api/save`, 보관함 탭, 카드 체크박스).
- Windows 요약 시간 초과 시 `taskkill /T` 로 claude 프로세스까지 종료.
- `ai-news-hub.zip` git 추적 해제 + `.gitignore` 에 `*.zip`.
- **제목·설명 한국어 번역** (`src/translator.js`): 모든 소스의 title/summary 를 `claude -p` 로 번역해 `title_ko`/`summary_ko`
  저장. 구독 사용량 절약을 위해 **5건을 JSON 배열로 묶어 1회 호출**(10건은 1~2분 걸려 느린 탭에서 시간 초과 우려), 회차당 개수 제한 없음(사용자 요청 — 수집된 글은 전부 번역, `TRANSLATE_MAX_PER_RUN` 으로 제한 가능), 실패 시 회차 중단·3회 재시도.
  번역은 DB 에 저장되므로 대시보드를 볼 때는 claude 를 호출하지 않음.
  제목에 한글이 있으면 skip. 유튜브 요약 소스는 설명 대신 AI 요약이 보이므로 설명은 번역 안 함.
  claude 호출은 `src/claude.js` 로 분리, 수집 후 `src/ai-jobs.js` 의 `runAiJobs()` 가 요약 → 번역 순서로 한 번에 하나씩 실행.
- 대시보드 디자인 개편: Pretendard 폰트(CDN), 카테고리별 색, 소스 이니셜 아바타, 수집 현황 통계 타일, "원문 보기" 토글
  (브라우저 localStorage 에 기억), 다크/라이트·모바일 대응.

## 2026-10-31 작업 내역 (기사 본문 AI 요약)

- 사용자 요청: 유튜브뿐 아니라 **모든 기사도 원문을 긁어와 한국어 요약·해설**, 번역과 마찬가지로 **회차 제한 없이 전부 자동**.
  (사용량 많다는 점 안내함 — 줄이려면 `SUMMARY_MAX_PER_RUN`)
- `src/article.js`(신규): 기사 페이지에서 nav/footer/script 등 제거 후 article→main→body 의 p·제목·li 텍스트 추출(최대 8000자).
- `summarizer.js`: 피드 본문 1500자 이상이면 그대로, 아니면 기사 페이지 본문(더 긴 쪽). 받기 실패 시 그 글만 error(회차 중단 안 함).
  기사 프롬프트는 핵심 3~5줄 + `→` 중요성 한 줄. 유튜브(링크로 판별)는 기존 프롬프트 그대로. `SUMMARY_MAX_PER_RUN` 기본 0(무제한).
- `sources.js`: `summarize` 는 이제 기본 on, `false` 로만 제외. `summarizeSourceIds()` 를 여기로 옮김(번역기도 사용).
- `collector.js`: 모든 소스의 피드 본문을 `content` 에 저장. `storage.pendingSummaries` 는 content 없는 글도 대상, link 반환, 보관함 글 우선.
- `ai-jobs.js`/`remote-ai.js`: 순서를 **번역 → 요약**으로 변경 (요약 대기가 많아도 제목은 금방 한국어가 되게).

### 같은 날 소스 정리
- 뺌: GitHub Blog, GitHub 릴리스 3종. 추가: AI타임스(요약 o, 제목 한국어라 번역은 자동 skip), GeekNews(제목 AI 키워드 필터),
  xAI 는 x.ai/news(403) 대신 `docs.x.ai/docs/release-notes` 스크래핑 — `entryUp` 으로 항목 블록의 날짜("October 27")·본문 수집,
  링크가 `#앵커` 라 요약 시 페이지 재요청 안 함.
- 사용자가 고르지 않은 추천 후보(참고): Hacker News AI 인기글(hnrss), Simon Willison, MIT Tech Review AI, Mistral.

## 중요한 결정 / 제약 — 이어서 작업할 때 지킬 것

- **영상 자막은 사용하지 않는다.** 유튜브 player API 를 안드로이드 앱 클라이언트로 위장해 자막을 받는 방식을
  시도했으나 Claude Code 안전 검사(봇 차단 우회)에 막혔고 그 방향은 포기함. 공식 Data API 로는 남의 영상
  자막을 받을 수 없음. → 요약 원문은 **공식 RSS 의 제목 + 설명**만. 설명이 짧은(링크 제외 40자 미만) 영상은
  `skip`. 자막 기반 요약을 원하면 사용자가 yt-dlp 등을 직접 판단해 도입해야 함(정책 리스크 안내 필요).
- **구독 사용량 보호**: Pro 한도는 claude.ai·다른 Claude Code 사용과 공유. 그래서 Haiku 기본, 실패 시 즉시 중단,
  최대 3회 재시도. 회차당 개수는 10-31 사용자 요청으로 **제한 없음**(`SUMMARY_MAX_PER_RUN`·`TRANSLATE_MAX_PER_RUN` 기본 0) —
  사용량이 빠듯하면 이 값으로 줄이도록 안내. 모델·재시도 등 나머지 보수적 기본값은 함부로 늘리지 말 것.
- **공유 잠금(`~/.claude-lock`, 12-02)**: 같은 탭에서 형제 프로젝트 `../book-graph-hub`(독서 모임 프로젝트, 포트 3001)도
  claude 를 부름. 두 프로젝트가 같은 잠금 파일로 **기기 전체에서 claude 를 한 번에 하나만** 실행
  (`src/claude-lock.js` — book-graph-hub 의 같은 파일과 방식을 맞출 것). 잠금 대기는 claude 시간 초과에 포함되지 않음.
- (폐기된 계획) 처음엔 Claude Code 가 Termux 에서 직접 안 돌 거라 보고 proot-distro 우분투 안에서 실행하려 했으나,
  아래 32비트 탭 사정으로 proot 없이 Termux 기본 Node 로 바꿈.
- **사용자의 실제 탭은 SM-P585(갤럭시 탭 A 10.1, 2016) — 안드로이드가 32비트 전용**(abilist `armeabi-v7a`).
  nodesource Node·최신 Claude Code(2.1.113~ 네이티브 바이너리)는 arm64/x64 만 지원 → proot 우분투 방식 불가.
  해결: proot 없이 **Termux 기본 `nodejs-lts`(v24.22.1)** + **순수 JS 마지막 버전 Claude Code 2.1.112**
  (`npm install -g --omit=optional @anthropic-ai/claude-code@2.1.112`). Pro 구독 로그인·`claude -p --model haiku` 탭에서 확인(2026-10-30).
  **`DISABLE_AUTOUPDATER=1` 필수** (자동 업데이트되면 네이티브 버전이라 실행 불가) — `src/claude.js` 가 claude 를 부를 때 항상 env 로 넣음. 비공식 우회라 옛 버전이 막히면 번역이 멈출 수 있음
  → 대비책으로 `npm run remote-ai -- http://100.80.1.30:3000` (PC 의 claude 로 탭 서버 글을 대신 처리, `POST /api/ai/:op`) 구현.
  설치 시 주의: `pkg update` 만 하면 libc++ 가 낡아 node 가 `CANNOT LINK` → `pkg upgrade` 필요.
  저장소가 비공개라 탭은 읽기 전용 fine-grained PAT 로 clone. 부팅 스크립트: `~/.termux/boot/start-news.sh`(`DISABLE_AUTOUPDATER=1 TMPDIR=$PREFIX/tmp` export 후 `npm start`), 로그 `~/news.log`.
  탭 Tailscale 주소 `100.80.1.30`, 휴대폰 접속 확인됨.

## 남은 일 / 다음 후보

- [ ] 탭: 재부팅 후 자동 시작 확인. (탭에서 번역·유튜브 요약이 도는 것은 10-31 확인, 기사 요약은 미확인)
- [x] 공유 잠금 `~/.claude-lock` (12-02). PC 에서 book-graph-hub 와 서로 기다리는 것 확인(실제 claude 호출 없이 잠금만 시험).
  탭에서 두 서버를 함께 돌리는 것은 미확인.
- [ ] 레포를 GitHub 올가니제이션 `sanghyeon-works` 로 옮길 예정(사용자가 직접). 옮기면 README 의 clone 주소,
  PC·탭의 `git remote`, 탭의 fine-grained 토큰(Resource owner = sanghyeon-works)을 바꿔야 함.
- [x] README 탭 설치 안내를 Termux 기본 Node + Claude Code 2.1.112 방식으로 교체, `remote-ai` 사용법 추가.
- 메모: `/api/ai/:op` 는 작업별 인자 검사 + try/catch 필수 (Express 4 는 async 예외를 못 잡아 잘못된 요청 하나로 서버가 죽던 버그 수정, 10-30).
- [ ] 커밋/푸시는 사용자 요청 시에만 (origin: `shju0924-ai/ai-news-hub`, 첫 커밋 `4e9608f` 있음).
- [x] GeekNews + AI 키워드 필터 (10-31).

## 다른 노트북에서 이어서 할 때

1. `git clone` 후 `npm install`. `data/` 는 gitignore 라 DB 는 새로 생성되고 첫 실행 시 자동 수집됨.
2. AI 요약을 쓰려면 그 PC 에 Claude Code 설치 + Pro 로그인 필요 (`echo hi | claude -p --model haiku` 로 확인).
   요약 없이 개발만 할 땐 `AI_SUMMARY=off npm start` (PowerShell: `$env:AI_SUMMARY="off"; npm start`).
3. 사용자 소통은 한국어. 사용자는 단계별 설명과 복사해 쓸 수 있는 명령을 선호.
