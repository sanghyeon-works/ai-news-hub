// AI 요약: 수집한 글을 claude CLI(Claude Pro 구독 로그인)로 한국어 요약
//
// API 키 없이 로그인된 Claude Code 를 `claude -p` 비대화형으로 호출함.
// 요약 원문:
//   - 유튜브: RSS 로 받은 제목 + 영상 설명(content). 자막은 사용하지 않음.
//   - 기사: 피드에 본문이 충분히 있으면 그것, 아니면 기사 페이지를 받아 본문만 추출(src/article.js)
//
// 환경변수:
//   AI_SUMMARY          - off 면 요약 기능 끔 (기본 on)
//   CLAUDE_BIN          - claude 실행 파일 경로 (기본 'claude', src/claude.js)
//   SUMMARY_MODEL       - 요약 모델 (기본 'haiku', 구독 사용량 절약)
//   SUMMARY_MAX_PER_RUN - 한 번에 요약할 최대 개수 (기본 0 = 제한 없음, 수집된 글을 전부 요약)
import { runClaude } from './claude.js';
import { summarizeSourceIds } from './sources.js';
import { fetchArticleText } from './article.js';
import { pendingSummaries, saveSummary, markSummary, summaryStats } from './storage.js';

const ENABLED = (process.env.AI_SUMMARY || 'on').toLowerCase() !== 'off';
const MODEL = process.env.SUMMARY_MODEL || 'haiku';
const MAX_PER_RUN = Number.isNaN(parseInt(process.env.SUMMARY_MAX_PER_RUN)) ? 0 : parseInt(process.env.SUMMARY_MAX_PER_RUN);
const TIMEOUT_MS = 180000;
const MIN_CONTENT = 40;       // 링크 등을 뺀 원문이 이보다 짧으면 요약하지 않음
const FEED_ENOUGH = 1500;     // 피드 본문이 이만큼 있으면 기사 페이지를 따로 받지 않음

export function summaryStatus() {
  return { enabled: ENABLED, model: MODEL, ...summaryStats(summarizeSourceIds()) };
}

// 링크·해시태그만 있는 줄은 요약에 쓸모없어서 걷어냄
function usefulText(content) {
  return (content || '')
    .split('\n')
    .map((l) => l.replace(/https?:\/\/\S+/g, '').trim())
    .filter((l) => l && !/^(#\S+\s*)+$/.test(l))
    .join('\n');
}

// 요약 대기 글을 읽고 결과를 쓰는 곳. 기본은 이 기기의 DB,
// 다른 기기 서버를 대신 처리할 땐 src/remote-ai.js 가 HTTP 로 같은 함수들을 넘겨줌
export const localSummaryStore = {
  pendingSummaries: (limit) => pendingSummaries(summarizeSourceIds(), limit),
  saveSummary,
  markSummary,
};

const isVideo = (item) => /^https?:\/\/(www\.)?(youtube\.com|youtu\.be)\//.test(item.link || '');
// #앵커 링크는 여러 글이 모인 페이지(xAI 릴리스 노트 등)의 한 항목 → 페이지 전체가 아니라 수집 때 저장한 항목 본문만 씀
const isSection = (item) => (item.link || '').includes('#');

// 요약할 원문. 기사 페이지를 못 받으면 피드 본문으로 대신하고, 그것도 없으면 예외(재시도 대상)
async function sourceText(item) {
  const feed = usefulText(item.content);
  if (isVideo(item) || isSection(item) || feed.length >= FEED_ENOUGH) return feed;
  try {
    const page = await fetchArticleText(item.link);
    return page.length > feed.length ? page : feed;
  } catch (e) {
    if (feed.length >= MIN_CONTENT) return feed;
    throw new Error(`본문 받기 실패 (${e.message})`);
  }
}

function buildPrompt(item, text) {
  if (isVideo(item)) {
    return [
      '아래는 유튜브 영상의 제목과 설명이다. 이 영상이 무엇에 관한 내용인지 한국어로 요약해라.',
      '- 2~4개의 짧은 줄로, 각 줄은 "• " 로 시작하는 한 문장',
      '- 제목과 설명에 없는 내용은 절대 지어내지 말 것',
      '- 구독 안내, 링크, SNS 홍보, 스폰서 문구는 무시',
      '- 요약만 출력하고 머리말이나 맺음말은 쓰지 말 것',
      '',
      `채널: ${item.source_name}`,
      `제목: ${item.title}`,
      '설명:',
      text,
    ].join('\n');
  }
  return [
    '아래는 AI 관련 뉴스·블로그·릴리스 글의 본문이다. 영어를 몰라도 내용을 알 수 있게 한국어로 요약·해설해라.',
    '- 핵심 내용 3~5줄, 각 줄은 "• " 로 시작하는 한두 문장 (무엇을 발표/변경했는지, 주요 수치·기능·대상)',
    '- 마지막 줄은 "→ " 로 시작해 이 글이 왜 중요한지 또는 누구에게 쓸모 있는지 한 문장',
    '- 회사·제품·모델·라이브러리 이름, 버전 번호는 원문 그대로',
    '- 본문에 없는 내용은 절대 지어내지 말 것. 메뉴·쿠키 안내·공유 버튼·저자 소개 같은 페이지 잡음은 무시',
    '- 요약만 출력하고 머리말이나 맺음말은 쓰지 말 것',
    '',
    `출처: ${item.source_name}`,
    `제목: ${item.title}`,
    '본문:',
    text,
  ].join('\n');
}

// 요약 대기 글을 최신순으로 (MAX_PER_RUN 이 있으면 그 개수까지) 처리. 동시에 두 번 돌지 않음.
let running = false;
export async function summarizePending({ quiet = false, store = localSummaryStore } = {}) {
  if (!ENABLED || running) return { done: 0, skipped: 0, failed: 0 };
  running = true;
  const log = (...a) => { if (!quiet) console.log(...a); };
  const result = { done: 0, skipped: 0, failed: 0 };
  try {
    const items = await store.pendingSummaries(MAX_PER_RUN > 0 ? MAX_PER_RUN : -1); // SQLite LIMIT -1 = 제한 없음
    if (!items.length) return result;
    log(`[AI 요약] ${items.length}건 시작 (모델: ${MODEL})`);

    for (const item of items) {
      let text;
      try {
        text = await sourceText(item);
      } catch (e) {
        // 사이트 차단·일시 오류는 이 글만 실패 처리하고 다음 글로 (claude 문제가 아니므로 중단하지 않음)
        await store.markSummary(item.id, 'error');
        result.failed += 1;
        log(`  ✗ ${item.title.slice(0, 50)} — ${e.message}`);
        continue;
      }
      if (text.length < MIN_CONTENT) {
        await store.markSummary(item.id, 'skip');
        result.skipped += 1;
        continue;
      }
      try {
        const summary = await runClaude(buildPrompt(item, text), { model: MODEL, timeoutMs: TIMEOUT_MS });
        // 줄 사이 빈 줄은 카드만 길어지게 하므로 한 줄로 붙임
        await store.saveSummary(item.id, summary.replace(/\n\s*\n/g, '\n').trim());
        result.done += 1;
        log(`  ✓ ${item.title.slice(0, 50)}`);
      } catch (e) {
        await store.markSummary(item.id, 'error');
        result.failed += 1;
        // 한도 초과·로그인 만료 등은 남은 글도 똑같이 실패하므로 이번 회차는 중단
        log(`  ✗ ${item.title.slice(0, 50)} — ${e.message}`);
        break;
      }
    }
    log(`[AI 요약] 완료 — 요약 ${result.done} · 건너뜀 ${result.skipped} · 실패 ${result.failed}`);
    return result;
  } finally {
    running = false;
  }
}
