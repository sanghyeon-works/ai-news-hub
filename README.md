# 🗞️ AI 뉴스 허브

OpenAI · Anthropic · Google · GitHub · Hugging Face · YouTube 등 여러 소스를
**2시간마다 자동으로 모아** 웹 대시보드 한 화면에서 보여주는 Node.js 서버입니다.

- 전부 **Node.js** (Express 서버 + 자체 대시보드), 추가 DB 설치 불필요(Node 내장 SQLite 사용)
- 서버가 떠 있는 동안 **node-cron 으로 2시간마다 자동 수집**
- RSS/Atom 은 물론, RSS 가 없는 사이트(Anthropic 등)는 **링크 패턴 스크래핑**으로 수집
- **중복 제거**: 같은 글은 한 번만 저장
- **2주 보관**: 발행일 기준 14일이 지난 글은 자동 삭제 (`RETENTION_DAYS` 로 변경)
- **보관함**: 카드의 “보관” 체크박스로 담아 두면 "★ 보관함" 탭에서 모아 보고, 기간이 지나도 삭제되지 않음
- 카테고리/소스 필터, 제목·내용 검색, "지금 수집" 버튼
- **유튜브 새 영상 AI 요약**: Claude Pro 구독으로 로그인한 Claude Code(`claude -p`)로 한국어 요약 (API 키 불필요)
- **제목·설명 한국어 번역**: 같은 방식으로 모든 글의 제목·설명을 번역(5건씩 묶어 1회 호출). 대시보드 "원문 보기" 버튼으로 전환

## 요구 사항

- **Node.js 22.5 이상** (내장 `node:sqlite` 사용). 개발·확인은 Node 24에서 진행함.

## 실행

```bash
npm install
npm start
```

→ 브라우저에서 **http://localhost:3000** 접속.
처음 실행 시 DB 가 비어 있으면 자동으로 1차 수집을 돌리고, 이후 **2시간마다** 갱신합니다.

### 수집만 1회 (서버 없이)

```bash
npm run collect
```

## 설정 (환경변수)

`.env.example` 참고. 실행 시 환경변수로 넘기면 됩니다.

| 변수 | 기본값 | 설명 |
|------|--------|------|
| `PORT` | `3000` | 웹 서버 포트 |
| `CRON` | `0 */2 * * *` | 자동 수집 주기(cron 5필드). 예: 매시간 `0 * * * *`, 30분마다 `*/30 * * * *` |
| `RETENTION_DAYS` | `14` | 보관 기간(일). 지난 글은 저장하지 않고 정리함 (보관함에 넣은 글은 제외) |
| `AI_SUMMARY` | `on` | `off` 면 AI 요약 끔 |
| `CLAUDE_BIN` | `claude` | claude 실행 파일 경로 (PATH 에 없을 때) |
| `SUMMARY_MODEL` | `haiku` | 요약 모델. 구독 사용량 절약용으로 haiku 기본 |
| `SUMMARY_MAX_PER_RUN` | `5` | 수집 1회당 요약할 최대 영상 수 |
| `AI_TRANSLATE` | `on` | `off` 면 제목·설명 번역 끔 |
| `TRANSLATE_MODEL` | `haiku` | 번역 모델 |
| `TRANSLATE_BATCH` | `5` | claude 1회 호출에 묶어 번역할 글 수 |
| `TRANSLATE_MAX_PER_RUN` | `0` | 수집 1회당 번역할 최대 글 수. `0` 이면 제한 없이 새로 수집된 글을 전부 번역 |

예) 포트 8080 + 1시간마다:

```bash
PORT=8080 CRON="0 * * * *" npm start
```
(Windows PowerShell: `$env:PORT=8080; $env:CRON="0 * * * *"; npm start`)

## 2시간마다 돌리는 방법

이 프로젝트는 **서버 내부 스케줄러(node-cron)** 로 돕니다. 즉 `npm start` 로
서버를 띄워 두기만 하면 2시간마다 알아서 수집합니다. PC 가 켜져 있고 서버가
떠 있는 동안 동작하며, 평소엔 대시보드만 열어 보면 됩니다.

> PC 부팅 시 자동 시작까지 원하면 Windows "작업 스케줄러"에 `npm start` 를
> 등록하거나, `pm2` 같은 프로세스 매니저로 상주시키면 됩니다.

## 소스 추가 / 수정

모든 소스는 [`src/sources.js`](src/sources.js) 한 곳에서 관리합니다.

- **RSS/Atom 추가**: `type: 'rss'` 로 `url` 에 피드 주소만 넣으면 됩니다.
  - GitHub 저장소 릴리스: `https://github.com/<owner>/<repo>/releases.atom`
  - YouTube 채널: `https://www.youtube.com/feeds/videos.xml?channel_id=<채널ID>`
    - 채널ID 는 `UC...` 로 시작. 채널 페이지 소스보기에서 `channel_id` 검색하거나,
      채널 > 정보 > 공유 > 채널 ID 복사로 확인.
- **RSS 없는 사이트**: `type: 'scrape'` + `linkPattern`(글 경로 정규식) + `base`(도메인).
  목록 페이지에서 해당 패턴에 맞는 링크를 글로 추출합니다(날짜 없는 best-effort).
- `enabled: false` 로 두면 수집에서 제외됩니다.

### 현재 상태 메모

- **동작 확인됨(12)**: OpenAI, Anthropic(스크래핑), Google(The Keyword·DeepMind),
  GitHub Blog, Hugging Face, GitHub 릴리스 3종(ollama·langchain·transformers),
  YouTube 3종(OpenAI·DeepMind·Two Minute Papers).
- **기본 비활성**:
  - `xAI(Grok)` — x.ai 가 봇 차단(HTTP 403)으로 직접 스크래핑을 막음. 공식 RSS/API 가
    생기거나 우회 방법을 쓰면 `enabled: true`.
  - `Meta AI` — 넣어둔 RSS 주소가 400 반환. 올바른 피드 확인되면 `url` 수정 후 활성화.
  - `Threads` — 공개 RSS·무료 공식 API 가 사실상 없음. Meta Threads API(앱 심사 필요)나
    RSS 브리지 서비스를 연결해야 함.
- **Anthropic 스크래핑**: 제목이 가끔 지저분하게(네비게이션 문구 등) 잡힙니다.
  정확도를 높이려면 `src/collector.js` 의 `collectScrape` 에서 Anthropic 전용
  셀렉터를 추가하면 됩니다. (개선 여지 있는 부분)

## 유튜브 AI 요약

`summarize: true` 인 소스(기본: 유튜브 3개 채널)의 새 영상을 수집 직후 한국어 2~4줄로 요약해
대시보드 카드에 **AI 요약** 상자로 보여줍니다.

- **요약 원문**: 유튜브 공식 RSS 의 **제목 + 영상 설명**. 자막은 쓰지 않습니다
  (공식 API 로는 남의 영상 자막을 받을 수 없음). 그래서 설명이 충실한 영상일수록 요약이 좋고,
  설명이 거의 없는 영상(쇼츠 등)은 요약하지 않고 건너뜁니다.
- **호출 방식**: `claude -p --model haiku --tools ""` 를 비대화형으로 실행. 서버가 도는 기기에
  Claude Code 가 설치돼 있고 **Claude Pro 계정으로 로그인**돼 있어야 합니다.
- **사용량**: claude.ai·다른 Claude Code 사용과 Pro 한도를 공유합니다. 수집 1회(2시간)에 최대 5건만
  처리하고, 실패하면(한도 초과·로그인 만료 등) 그 회차는 바로 멈춘 뒤 다음 회차에 재시도(최대 3회)합니다.
- 진행 상황은 대시보드 오른쪽 "마지막 수집" 상자의 **AI 요약 n건 완료 · 대기 n** 에서 확인.

## 갤럭시 탭(안드로이드)에서 상시 운영

Claude Code 는 Termux 에서 바로 돌지 않으므로, Termux 안에 **우분투(proot-distro)** 를 띄우고
그 안에서 서버와 Claude Code 를 함께 실행합니다. (공식 지원 환경은 아니므로 막히면 이슈 메모)

1. **F-Droid** 에서 **Termux**, **Termux:Boot** 설치 (플레이스토어 버전은 쓰지 말 것)
2. Termux 에서 우분투 설치·진입
   ```bash
   pkg update && pkg install proot-distro && proot-distro install ubuntu
   proot-distro login ubuntu
   ```
3. (우분투 안) Node 24 + 도구 설치
   ```bash
   apt update && apt install -y curl git ca-certificates
   curl -fsSL https://deb.nodesource.com/setup_24.x | bash - && apt install -y nodejs
   ```
4. (우분투 안) Claude Code 설치 후 **Pro 계정으로 로그인** — 표시되는 주소를 탭 브라우저에서 열어 승인
   ```bash
   curl -fsSL https://claude.ai/install.sh | bash     # 안 되면: npm install -g @anthropic-ai/claude-code
   claude                                            # 로그인 후 /exit
   echo "안녕" | claude -p --model haiku             # 답이 나오면 성공
   ```
5. (우분투 안) 프로젝트 받고 실행 — PC 에서 최신 코드를 GitHub 에 push 해 둔 상태여야 함
   ```bash
   git clone https://github.com/shju0924-ai/ai-news-hub.git ~/ai-news-hub
   cd ~/ai-news-hub && npm install
   npm start
   ```
   나중에 PC 에서 고친 코드를 반영할 땐 `cd ~/ai-news-hub && git pull && npm install` 후 서버 재시작.
   (저장소가 비공개면 clone 할 때 GitHub 아이디와 **Personal Access Token**(비밀번호 대신)을 입력)
6. **꺼지지 않게**: 설정 → 애플리케이션 → Termux → 배터리 **제한 없음**, 삼성 디바이스 케어에서
   Termux 를 **절전 예외 앱** 에 추가, 충전기 연결.
7. **재부팅 시 자동 시작** (Termux 쪽에서, 우분투 밖):
   ```bash
   mkdir -p ~/.termux/boot
   printf '%s\n' '#!/data/data/com.termux/files/usr/bin/sh' 'termux-wake-lock' "proot-distro login ubuntu -- bash -lc 'export PATH=\$HOME/.local/bin:\$PATH; cd ~/ai-news-hub && npm start >> ~/news.log 2>&1'" > ~/.termux/boot/start-news.sh
   chmod +x ~/.termux/boot/start-news.sh
   ```
8. **밖에서 보기**: 탭과 휴대폰 모두 **Tailscale** 앱 설치·같은 계정 로그인(탭은 Always-on VPN 켜기)
   → 휴대폰에서 `http://<탭의 100.x.x.x 주소 또는 탭 이름>:3000`

## 구조

```
src/
  sources.js      수집 대상 소스 정의 (여기만 고치면 됨)
  storage.js      node:sqlite 저장소 + 중복제거/조회/정리(14일)/보관함
  collector.js    RSS 파싱 + 스크래핑, 전체 수집 1회
  claude.js       claude -p 호출 공통 모듈
  summarizer.js   유튜브 새 영상 AI 요약
  translator.js   제목·설명 한국어 번역 (묶음 호출)
  ai-jobs.js      수집 뒤 요약 → 번역 순서로 실행
  scheduler.js    node-cron (기본 2시간마다)
  server.js       Express 서버 + API + 스케줄러 시작
  collect-once.js 수집 1회 후 종료 (npm run collect)
public/
  index.html / styles.css / app.js   대시보드 (다크/라이트 자동)
data/
  news.db         SQLite (자동 생성, .gitignore)
```

### API

| 메서드 | 경로 | 설명 |
|--------|------|------|
| GET | `/api/items?category=&source=&q=&saved=1&limit=&offset=` | 뉴스 목록 (`saved=1` 이면 보관함만, 응답의 `matched` 는 필터에 맞는 전체 개수) |
| GET | `/api/sources` | 소스 목록 + 소스별 수집 통계 |
| GET | `/api/status` | 전체 개수, 수집 주기, AI 요약 현황, 마지막 수집 결과 |
| POST | `/api/refresh` | 지금 즉시 수집 (이미 수집 중이면 409) |
| POST | `/api/save` | 보관함 넣기/빼기. 본문 `{ "id": "...", "saved": true }` |
