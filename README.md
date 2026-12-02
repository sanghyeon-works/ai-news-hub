# 🗞️ AI 뉴스 허브

OpenAI · Anthropic · Google · xAI · Hugging Face · AI타임스 · GeekNews · YouTube 등 여러 소스를
**2시간마다 자동으로 모아** 웹 대시보드 한 화면에서 보여주는 Node.js 서버입니다.

- 전부 **Node.js** (Express 서버 + 자체 대시보드), 추가 DB 설치 불필요(Node 내장 SQLite 사용)
- 서버가 떠 있는 동안 **node-cron 으로 2시간마다 자동 수집**
- RSS/Atom 은 물론, RSS 가 없는 사이트(Anthropic 등)는 **링크 패턴 스크래핑**으로 수집
- **중복 제거**: 같은 글은 한 번만 저장
- **2주 보관**: 발행일 기준 14일이 지난 글은 자동 삭제 (`RETENTION_DAYS` 로 변경)
- **보관함**: 카드의 “보관” 체크박스로 담아 두면 "★ 보관함" 탭에서 모아 보고, 기간이 지나도 삭제되지 않음
- 범용 소스(GeekNews)는 **제목에 AI 관련 단어가 있는 글만** 수집 (`keywords`)
- 카테고리/소스 필터, 제목·내용 검색, "지금 수집" 버튼
- **기사·영상 AI 요약**: 기사는 원문 페이지 본문을 긁어와, Claude Pro 구독으로 로그인한 Claude Code(`claude -p`)로 한국어 요약 (API 키 불필요)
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
| `SUMMARY_MAX_PER_RUN` | `0` | 수집 1회당 요약할 최대 글 수 (0 = 제한 없음) |
| `AI_TRANSLATE` | `on` | `off` 면 제목·설명 번역 끔 |
| `TRANSLATE_MODEL` | `haiku` | 번역 모델 |
| `TRANSLATE_BATCH` | `5` | claude 1회 호출에 묶어 번역할 글 수 |
| `TRANSLATE_MAX_PER_RUN` | `0` | 수집 1회당 번역할 최대 글 수. `0` 이면 제한 없이 새로 수집된 글을 전부 번역 |
| `CLAUDE_LOCK` | `~/.claude-lock` | 공유 잠금 파일 (아래 참고) |
| `LOCK_STALE_MIN` | `15` | 이보다 오래된 잠금은 죽은 프로세스가 남긴 것으로 보고 치움 |
| `LOCK_WAIT_MIN` | `20` | 잠금을 기다리는 최대 시간 |

### 공유 잠금 (`~/.claude-lock`)

같은 기기에서 [book-graph-hub](https://github.com/sanghyeon-works/book-graph-hub)(독서 모임 프로젝트)도 claude 를 부릅니다.
둘이 동시에 claude 를 띄우면 낡은 탭이 버벅이고 Pro 사용량이 한꺼번에 몰리므로, claude 를 부르기 전에 이 파일을 만들어
차지하고 끝나면 지웁니다. 이미 있으면 다른 쪽이 끝날 때까지 기다립니다(로그에 `[잠금] ... 기다리는 중`).
두 프로젝트가 **같은 경로**를 써야 하므로 `CLAUDE_LOCK` 을 바꾸면 양쪽 모두 바꾸세요.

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
  - YouTube 채널: `https://www.youtube.com/feeds/videos.xml?channel_id=<채널ID>`
    - 채널ID 는 `UC...` 로 시작. 채널 페이지 소스보기에서 `channel_id` 검색하거나,
      채널 > 정보 > 공유 > 채널 ID 복사로 확인.
- **RSS 없는 사이트**: `type: 'scrape'` + `linkPattern`(글 경로 정규식) + `base`(도메인).
  목록 페이지에서 해당 패턴에 맞는 링크를 글로 추출합니다(날짜 없는 best-effort).
- 한 페이지에 글이 모인 릴리스 노트(xAI)는 `itemSelector` + `entryUp` 으로 항목별 날짜·본문까지 수집.
- `keywords: /정규식/` 을 넣으면 제목이 맞는 글만 수집 (AI 외 글이 섞이는 소스용).
- `enabled: false` 로 두면 수집에서 제외되고, 이미 저장된 그 소스 글도 다음 수집 때 정리됩니다(보관함 글 제외).

### 현재 상태 메모

- **동작 확인됨(11)**: OpenAI, Anthropic(스크래핑), Google(The Keyword·DeepMind),
  xAI(Grok) 릴리스 노트(docs.x.ai 스크래핑 — x.ai/news 는 봇 차단 403), Hugging Face,
  AI타임스(한국어, 하루 30건 안팎), GeekNews(AI 키워드 필터), YouTube 3종(OpenAI·DeepMind·Two Minute Papers).
- **뺀 소스(10-31)**: GitHub Blog, GitHub 릴리스 3종 — AI 외 글·저장소 공지라서.
- **기본 비활성**:
  - `Meta AI` — 넣어둔 RSS 주소가 400 반환. 올바른 피드 확인되면 `url` 수정 후 활성화.
  - `Threads` — 공개 RSS 없음. 프로필 페이지는 JS 로 글을 불러와 서버로 받으면 본문이 비어 있고,
    RSSHub 공개 서버는 403. 남의 계정 글을 받으려면 Meta Threads API(개발자 앱 + 앱 심사)가 필요.
- **Anthropic 스크래핑**: 제목이 가끔 지저분하게(네비게이션 문구 등) 잡힙니다.
  정확도를 높이려면 `src/collector.js` 의 `collectScrape` 에서 Anthropic 전용
  셀렉터를 추가하면 됩니다. (개선 여지 있는 부분)

## AI 요약 (기사·유튜브)

모든 소스(`summarize: false` 로 뺀 소스 제외)의 새 글을 수집 직후 한국어로 요약해
대시보드 카드에 **AI 요약** 상자로 보여줍니다. 수집 뒤 번역 → 요약 순서로 실행됩니다.

- **기사 원문**: 피드에 본문이 충분히(1500자 이상) 들어 있으면 그것을, 아니면 기사 페이지를 받아
  메뉴·푸터 등을 걷어낸 본문(최대 8000자)을 씁니다. 핵심 3~5줄 + "→ 왜 중요한지" 한 줄로 요약·해설.
  사이트가 막거나 본문을 못 찾으면 피드 설명으로 대신하고, 그것도 없으면 다음 회차에 재시도(최대 3회).
- **유튜브 원문**: 유튜브 공식 RSS 의 **제목 + 영상 설명**. 자막은 쓰지 않습니다
  (공식 API 로는 남의 영상 자막을 받을 수 없음). 그래서 설명이 충실한 영상일수록 요약이 좋고,
  설명이 거의 없는 영상(쇼츠 등)은 요약하지 않고 건너뜁니다.
- **호출 방식**: `claude -p --model haiku --tools ""` 를 비대화형으로 실행. 서버가 도는 기기에
  Claude Code 가 설치돼 있고 **Claude Pro 계정으로 로그인**돼 있어야 합니다.
- **사용량**: claude.ai·다른 Claude Code 사용과 Pro 한도를 공유합니다. 기본은 수집된 글을 **전부** 요약하므로
  사용량이 많습니다 — 한도가 빠듯하면 `SUMMARY_MAX_PER_RUN=5` 처럼 제한하세요. 실패하면(한도 초과·로그인 만료 등) 그 회차는 바로 멈춘 뒤 다음 회차에 재시도(최대 3회)합니다.
- 진행 상황은 대시보드 오른쪽 "마지막 수집" 상자의 **AI 요약 n건 완료 · 대기 n** 에서 확인.

## 갤럭시 탭(안드로이드)에서 상시 운영

탭의 **Termux 안에서 바로** 서버와 Claude Code 를 실행합니다(우분투/proot 불필요).
실제 운영 기기: **SM-P585 (갤럭시 탭 A 10.1, 2016, 안드로이드 32비트)** 에서 확인한 순서입니다.

> **32비트 탭 주의**: 최신 Claude Code(2.1.113~)는 arm64/x64 전용 네이티브 프로그램이라 32비트에서 안 돕니다.
> 그래서 **순수 JS 로 된 마지막 버전 2.1.112 에 고정**해서 씁니다(비공식 우회). 자동 업데이트되면 멈추므로
> `DISABLE_AUTOUPDATER=1` 이 필요합니다 — 서버가 claude 를 부를 땐 코드(`src/claude.js`)가 항상 켜 줍니다.
> 64비트 탭이면 2.1.112 고정 없이 최신 버전을 설치해도 됩니다. (`uname -m` 이 `aarch64` 면 64비트)

1. **F-Droid** 에서 **Termux**, **Termux:Boot** 설치 (플레이스토어 버전 X, 둘 다 같은 곳에서 받을 것).
   Termux:Boot 는 설치 후 **한 번 열었다 닫기**. 플레이스토어에서 **Tailscale** 설치.
2. (Termux) 패키지 최신화 + Node·git 설치 — `pkg update` 만 하면 라이브러리가 낡아 node 가 `CANNOT LINK` 오류를 냄
   ```bash
   pkg update && pkg upgrade -y
   pkg install -y nodejs-lts git
   ```
3. (Termux) Claude Code 2.1.112 설치 후 **Pro 계정으로 로그인** — 표시되는 주소를 탭 브라우저에서 열어 승인
   ```bash
   npm install -g --omit=optional @anthropic-ai/claude-code@2.1.112
   echo 'export DISABLE_AUTOUPDATER=1' >> ~/.bashrc && source ~/.bashrc
   claude                                            # 로그인 후 /exit
   echo "안녕" | claude -p --model haiku             # 답이 나오면 성공
   ```
4. (Termux) 프로젝트 받고 실행 — 저장소가 비공개라 GitHub **읽기 전용 fine-grained 토큰**(Contents: Read-only)을
   비밀번호 자리에 입력
   ```bash
   git config --global credential.helper store
   git clone https://github.com/shju0924-ai/ai-news-hub.git ~/ai-news-hub
   cd ~/ai-news-hub && npm install && npm start
   ```
   PC 에서 고친 코드 반영: `cd ~/ai-news-hub && git pull && npm install` 후 서버 재시작.
5. **꺼지지 않게**: 설정 → 애플리케이션 → Termux → 배터리 **제한 없음**, 디바이스 케어에서
   Termux 를 **절전 예외 앱** 에 추가, 충전기 연결.
6. **재부팅 시 자동 시작** — Termux:Boot 가 부팅 때 이 스크립트를 실행 (로그는 `~/news.log`)
   ```bash
   mkdir -p ~/.termux/boot
   printf '%s\n' '#!/data/data/com.termux/files/usr/bin/sh' 'termux-wake-lock' 'export DISABLE_AUTOUPDATER=1 TMPDIR=$PREFIX/tmp' 'cd ~/ai-news-hub && npm start >> ~/news.log 2>&1' > ~/.termux/boot/start-news.sh
   chmod +x ~/.termux/boot/start-news.sh
   ```
7. **밖에서 보기**: 탭과 휴대폰 모두 **Tailscale** 앱에서 같은 계정 로그인(탭은 상시 VPN 켜기)
   → 휴대폰에서 `http://<탭의 100.x.x.x 주소>:3000`

**항상 켜 둘 것**: Termux(서버가 이 안에서 돔, 알림창에 Termux 알림이 있으면 동작 중)와 Tailscale 연결.
Termux:Boot 는 부팅 순간에만 일하므로 열어 둘 필요 없음.

### 탭에서 Claude 가 안 될 때: PC 가 대신 번역·요약 (`remote-ai`)

옛 버전 우회가 막히는 등 탭에서 claude 가 실패하면, **PC 의 claude(같은 Pro 구독)** 로 탭 서버의 글을
대신 처리할 수 있습니다. PC 와 탭이 Tailscale 로 연결돼 있어야 하고, PC 가 켜져 있는 동안만 동작합니다.

```bash
npm run remote-ai -- http://100.x.x.x:3000          # 30분마다 반복 (Ctrl+C 로 종료)
npm run remote-ai -- http://100.x.x.x:3000 --once   # 1회만
```

탭의 claude 가 정상일 땐 켜지 마세요 — 같은 글을 양쪽에서 처리해 사용량이 낭비될 수 있습니다.
탭 쪽 AI 를 끄려면 탭에서 `AI_SUMMARY=off AI_TRANSLATE=off npm start`.

## 구조

```
src/
  sources.js      수집 대상 소스 정의 (여기만 고치면 됨)
  storage.js      node:sqlite 저장소 + 중복제거/조회/정리(14일)/보관함
  collector.js    RSS 파싱 + 스크래핑, 전체 수집 1회
  claude.js       claude -p 호출 공통 모듈
  summarizer.js   기사·유튜브 AI 요약
  article.js      기사 페이지에서 본문만 추출 (요약용)
  translator.js   제목·설명 한국어 번역 (묶음 호출)
  ai-jobs.js      수집 뒤 번역 → 요약 순서로 실행
  remote-ai.js    다른 기기 서버의 글을 이 PC 의 claude 로 대신 요약·번역 (npm run remote-ai)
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
| POST | `/api/ai/:op` | `remote-ai` 전용: 요약·번역 대기 글 조회/결과 저장. 본문 `{ "args": [...] }` |
| POST | `/api/save` | 보관함 넣기/빼기. 본문 `{ "id": "...", "saved": true }` |
