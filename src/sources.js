// 수집 대상 소스 정의
//
// type:
//   'rss'     - 표준 RSS/Atom 피드 (RSS 주소를 url 에). YouTube 채널도 이 타입.
//   'scrape'  - RSS 가 없는 사이트. 페이지를 받아 href 가 linkPattern 에 맞는 링크를 글로 추출 (best-effort).
//
// 공통 필드:
//   id        - 고유 식별자 (영문/숫자)
//   name      - 화면 표시 이름
//   category  - 대시보드 그룹/필터용 분류
//   homepage  - '이 소스 열기' 링크
//   enabled   - false 면 수집 건너뜀 (키/주소가 준비되면 true 로)
//   keywords  - 정규식. 지정하면 제목이 이것에 맞는 글만 수집 (AI 외 글이 섞이는 범용 소스용)
//   summarize - false 면 AI 요약 안 함. 기본은 모든 소스의 새 글을 claude CLI 로 한국어 요약 (src/summarizer.js)
//               유튜브는 제목+설명, 기사는 피드 본문 또는 기사 페이지에서 받은 본문으로 요약
//
// scrape 전용:
//   linkPattern - href(경로)에 적용할 정규식 (문자열). 예: '^/news/'
//   base        - 상대경로를 절대 URL 로 만들 기준 도메인
//   entryUp     - 제목 요소에서 몇 단계 위가 글 하나(날짜·본문 포함)인지. 지정하면 그 블록의
//                 글을 content 로, 맨 앞 "October 14" 같은 날짜를 발행일로 씀 (한 페이지에 글이 모여 있는 릴리스 노트용)

export const SOURCES = [
  // ───────────── AI 랩 공식 소식 ─────────────
  {
    id: 'openai',
    name: 'OpenAI',
    category: 'AI 랩',
    type: 'rss',
    url: 'https://openai.com/news/rss.xml',
    homepage: 'https://openai.com/news/',
    enabled: true,
  },
  {
    id: 'anthropic',
    name: 'Anthropic',
    category: 'AI 랩',
    type: 'scrape',
    url: 'https://www.anthropic.com/news',
    // 제목 요소(data-component="Headline") 기준으로 추출 → 토픽/네비 링크 노이즈 제거.
    // 링크는 제목을 감싼 가장 가까운 <a> 에서 자동으로 가져옴.
    itemSelector: '[data-component="Headline"]',
    base: 'https://www.anthropic.com',
    homepage: 'https://www.anthropic.com/news',
    enabled: true,
  },
  {
    id: 'google-ai',
    name: 'Google · The Keyword (AI)',
    category: 'AI 랩',
    type: 'rss',
    url: 'https://blog.google/technology/ai/rss/',
    homepage: 'https://blog.google/technology/ai/',
    enabled: true,
  },
  {
    id: 'deepmind',
    name: 'Google DeepMind',
    category: 'AI 랩',
    type: 'rss',
    url: 'https://deepmind.google/blog/rss.xml',
    homepage: 'https://deepmind.google/discover/blog/',
    enabled: true,
  },
  {
    id: 'xai',
    name: 'xAI (Grok) 릴리스 노트',
    category: 'AI 랩',
    type: 'scrape',
    // x.ai/news 는 봇 차단(HTTP 403) → 개발자 문서의 릴리스 노트(Grok 모델·API 소식)를 대신 수집.
    // 항목마다 제목(h3, 링크는 #앵커) + 위쪽 블록에 날짜·본문이 있음
    url: 'https://docs.x.ai/docs/release-notes',
    itemSelector: 'h3[id]',
    entryUp: 3,
    base: 'https://docs.x.ai/docs/release-notes',
    homepage: 'https://docs.x.ai/docs/release-notes',
    enabled: true,
  },
  {
    id: 'meta-ai',
    name: 'Meta AI',
    category: 'AI 랩',
    type: 'rss',
    url: 'https://ai.meta.com/blog/rss/',
    homepage: 'https://ai.meta.com/blog/',
    // 해당 RSS 주소가 400 을 반환 → 기본 비활성. 올바른 피드 확인되면 url 수정 후 true.
    enabled: false,
  },

  // ───────────── 개발 / 플랫폼 ─────────────
  // GitHub Blog·GitHub 릴리스(ollama·langchain·transformers)는 AI 외 글·저장소 공지라 뺌 (10-31)
  {
    id: 'huggingface',
    name: 'Hugging Face Blog',
    category: '개발/플랫폼',
    type: 'rss',
    url: 'https://huggingface.co/blog/feed.xml',
    homepage: 'https://huggingface.co/blog',
    enabled: true,
  },

  // ───────────── 뉴스 / 커뮤니티 ─────────────
  {
    id: 'aitimes',
    name: 'AI타임스',
    category: '뉴스',
    type: 'rss',
    // 한국어 AI 전문 매체. 제목이 한국어라 번역은 자동으로 건너뛰고 요약만 함. 하루 30건 안팎이라 요약 사용량이 큼
    url: 'https://www.aitimes.com/rss/allArticle.xml',
    homepage: 'https://www.aitimes.com/',
    enabled: true,
  },
  {
    id: 'geeknews',
    name: 'GeekNews',
    category: '뉴스',
    type: 'rss',
    // 한국어 개발·IT 뉴스 큐레이션. AI 외 글이 많아 제목에 AI 관련 단어가 있는 글만
    url: 'https://news.hada.io/rss/news',
    keywords: /\bAI\b|LLM|GPT|Claude|Anthropic|OpenAI|Gemini|DeepMind|Llama|Mistral|DeepSeek|Qwen|Grok|xAI|Copilot|\bMCP\b|\bRAG\b|[Aa]gent|에이전트|인공지능|머신러닝|딥러닝|생성형|언어 ?모델|트랜스포머|파인튜닝|프롬프트|Hugging ?Face|엔비디아|NVIDIA|\bGPU/,
    homepage: 'https://news.hada.io/',
    enabled: true,
  },

  // ───────────── YouTube 채널 (RSS, API 키 불필요) ─────────────
  // 채널 RSS: https://www.youtube.com/feeds/videos.xml?channel_id=<CHANNEL_ID>
  // 채널 ID 찾는 법은 README 참고. (@handle 이 아니라 UC... 로 시작하는 ID 필요)
  {
    id: 'yt-openai',
    name: 'YouTube · OpenAI',
    category: '유튜브',
    type: 'rss',
    url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCXZCJLdBC09xxGZ6gcdrc6A',
    homepage: 'https://www.youtube.com/@OpenAI',
    enabled: true,
  },
  {
    id: 'yt-deepmind',
    name: 'YouTube · Google DeepMind',
    category: '유튜브',
    type: 'rss',
    url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCP7jMXSY2xbc3KCAE0MHQ-A',
    homepage: 'https://www.youtube.com/@Google_DeepMind',
    enabled: true,
  },
  {
    id: 'yt-twominute',
    name: 'YouTube · Two Minute Papers',
    category: '유튜브',
    type: 'rss',
    url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCbfYPyITQ-7l4upoX8nvctg',
    homepage: 'https://www.youtube.com/@TwoMinutePapers',
    enabled: true,
  },

  // ───────────── SNS ─────────────
  // Threads 는 공개 RSS/무료 공식 API 가 사실상 없음. 자리만 잡아둠.
  // 대안: Meta Threads API(승인 필요) 또는 RSS 브리지 서비스. README 참고.
  {
    id: 'threads',
    name: 'Threads (미지원)',
    category: 'SNS',
    type: 'rss',
    url: '',
    homepage: 'https://www.threads.net/',
    enabled: false,
  },
];

export const CATEGORIES = [...new Set(SOURCES.map((s) => s.category))];

export function enabledSources() {
  return SOURCES.filter((s) => s.enabled && s.url);
}

// AI 요약 대상 소스 id
export function summarizeSourceIds() {
  return SOURCES.filter((s) => s.enabled && s.summarize !== false).map((s) => s.id);
}
