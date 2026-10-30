// 수집 대상 소스 정의
//
// type:
//   'rss'     - 표준 RSS/Atom 피드 (RSS 주소를 url 에). YouTube 채널, GitHub 릴리스도 전부 이 타입.
//   'scrape'  - RSS 가 없는 사이트. 페이지를 받아 href 가 linkPattern 에 맞는 링크를 글로 추출 (best-effort).
//
// 공통 필드:
//   id        - 고유 식별자 (영문/숫자)
//   name      - 화면 표시 이름
//   category  - 대시보드 그룹/필터용 분류
//   homepage  - '이 소스 열기' 링크
//   enabled   - false 면 수집 건너뜀 (키/주소가 준비되면 true 로)
//   summarize - false 면 AI 요약 안 함. 기본은 모든 소스의 새 글을 claude CLI 로 한국어 요약 (src/summarizer.js)
//               유튜브는 제목+설명, 기사는 피드 본문 또는 기사 페이지에서 받은 본문으로 요약
//
// scrape 전용:
//   linkPattern - href(경로)에 적용할 정규식 (문자열). 예: '^/news/'
//   base        - 상대경로를 절대 URL 로 만들 기준 도메인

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
    name: 'xAI (Grok)',
    category: 'AI 랩',
    type: 'scrape',
    url: 'https://x.ai/news',
    linkPattern: '^/news/[^/]+$',
    base: 'https://x.ai',
    homepage: 'https://x.ai/news',
    // x.ai 가 봇 차단(HTTP 403)으로 직접 스크래핑을 막음 → 기본 비활성.
    // 재연결 방법은 README '소스 추가/수정' 참고.
    enabled: false,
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
  {
    id: 'github-blog',
    name: 'GitHub Blog',
    category: '개발/플랫폼',
    type: 'rss',
    url: 'https://github.blog/feed/',
    homepage: 'https://github.blog/',
    enabled: true,
  },
  {
    id: 'huggingface',
    name: 'Hugging Face Blog',
    category: '개발/플랫폼',
    type: 'rss',
    url: 'https://huggingface.co/blog/feed.xml',
    homepage: 'https://huggingface.co/blog',
    enabled: true,
  },

  // ───────────── GitHub 릴리스 (Atom) ─────────────
  // 관심 저장소의 릴리스는 https://github.com/<owner>/<repo>/releases.atom 로 받을 수 있음
  {
    id: 'gh-ollama',
    name: 'ollama/ollama 릴리스',
    category: 'GitHub 릴리스',
    type: 'rss',
    url: 'https://github.com/ollama/ollama/releases.atom',
    homepage: 'https://github.com/ollama/ollama/releases',
    enabled: true,
  },
  {
    id: 'gh-langchain',
    name: 'langchain-ai/langchain 릴리스',
    category: 'GitHub 릴리스',
    type: 'rss',
    url: 'https://github.com/langchain-ai/langchain/releases.atom',
    homepage: 'https://github.com/langchain-ai/langchain/releases',
    enabled: true,
  },
  {
    id: 'gh-transformers',
    name: 'huggingface/transformers 릴리스',
    category: 'GitHub 릴리스',
    type: 'rss',
    url: 'https://github.com/huggingface/transformers/releases.atom',
    homepage: 'https://github.com/huggingface/transformers/releases',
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
