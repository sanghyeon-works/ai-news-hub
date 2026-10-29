// AI 요약: summarize: true 인 소스의 새 글을 claude CLI(Claude Pro 구독 로그인)로 한국어 요약
//
// API 키 없이 로그인된 Claude Code 를 `claude -p` 비대화형으로 호출함.
// 요약 원문은 RSS 로 받은 제목 + 영상 설명(content). 자막은 사용하지 않음.
//
// 환경변수:
//   AI_SUMMARY          - off 면 요약 기능 끔 (기본 on)
//   CLAUDE_BIN          - claude 실행 파일 경로 (기본 'claude', src/claude.js)
//   SUMMARY_MODEL       - 요약 모델 (기본 'haiku', 구독 사용량 절약)
//   SUMMARY_MAX_PER_RUN - 한 번에 요약할 최대 개수 (기본 5)
import { runClaude } from './claude.js';
import { SOURCES } from './sources.js';
import { pendingSummaries, saveSummary, markSummary, summaryStats } from './storage.js';

const ENABLED = (process.env.AI_SUMMARY || 'on').toLowerCase() !== 'off';
const MODEL = process.env.SUMMARY_MODEL || 'haiku';
const MAX_PER_RUN = Number.isNaN(parseInt(process.env.SUMMARY_MAX_PER_RUN)) ? 5 : parseInt(process.env.SUMMARY_MAX_PER_RUN);
const TIMEOUT_MS = 120000;
const MIN_CONTENT = 40; // 링크 등을 뺀 설명이 이보다 짧으면 요약하지 않음

export function summarizeSourceIds() {
  return SOURCES.filter((s) => s.enabled && s.summarize).map((s) => s.id);
}

export function summaryStatus() {
  const ids = summarizeSourceIds();
  return { enabled: ENABLED, model: MODEL, ...summaryStats(ids) };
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

function buildPrompt(item, text) {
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

// 요약 대기 글을 최신순으로 MAX_PER_RUN 개까지 처리. 동시에 두 번 돌지 않음.
let running = false;
export async function summarizePending({ quiet = false, store = localSummaryStore } = {}) {
  if (!ENABLED || running) return { done: 0, skipped: 0, failed: 0 };
  running = true;
  const log = (...a) => { if (!quiet) console.log(...a); };
  const result = { done: 0, skipped: 0, failed: 0 };
  try {
    const items = await store.pendingSummaries(MAX_PER_RUN);
    if (!items.length) return result;
    log(`[AI 요약] ${items.length}건 시작 (모델: ${MODEL})`);

    for (const item of items) {
      const text = usefulText(item.content);
      if (text.length < MIN_CONTENT) {
        await store.markSummary(item.id, 'skip');
        result.skipped += 1;
        continue;
      }
      try {
        const summary = await runClaude(buildPrompt(item, text), { model: MODEL, timeoutMs: TIMEOUT_MS });
        await store.saveSummary(item.id, summary);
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
