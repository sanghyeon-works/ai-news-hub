// AI 번역: 수집한 글의 제목·설명을 claude CLI(Claude Pro 구독 로그인)로 한국어 번역
//
// 구독 사용량을 아끼려고 글 여러 개를 한 번의 claude 호출로 묶어서 번역함 (JSON 배열로 주고받음).
//
// 환경변수:
//   AI_TRANSLATE           - off 면 번역 기능 끔 (기본 on)
//   TRANSLATE_MODEL        - 번역 모델 (기본 'haiku')
//   TRANSLATE_BATCH        - claude 1회 호출에 묶는 글 수 (기본 5, 느린 기기에서도 시간 초과 안 나게)
//   TRANSLATE_MAX_PER_RUN  - 수집 1회당 번역할 최대 글 수 (기본 0 = 제한 없음, 수집된 글을 전부 번역)
import { runClaude } from './claude.js';
import { SOURCES } from './sources.js';
import { pendingTranslations, saveTranslation, markTranslation, translationStats } from './storage.js';

const int = (v, d) => (Number.isNaN(parseInt(v)) ? d : parseInt(v));
const ENABLED = (process.env.AI_TRANSLATE || 'on').toLowerCase() !== 'off';
const MODEL = process.env.TRANSLATE_MODEL || 'haiku';
const BATCH = Math.max(1, int(process.env.TRANSLATE_BATCH, 5));
const MAX_PER_RUN = int(process.env.TRANSLATE_MAX_PER_RUN, 0);
const TIMEOUT_MS = 180000;

const HANGUL = /[가-힣]/;
// 유튜브 요약 소스는 AI 요약(한국어)이 설명 대신 보이므로 설명은 번역하지 않음
// (요약을 건너뛰었거나 3회 실패해 요약이 안 생길 영상만 설명까지 번역)
const SUMMARIZE_IDS = new Set(SOURCES.filter((s) => s.summarize).map((s) => s.id));

export function translationStatus() {
  return { enabled: ENABLED, model: MODEL, ...translationStats() };
}

// 번역 대기 글을 읽고 결과를 쓰는 곳. 기본은 이 기기의 DB (summarizer.js 의 localSummaryStore 와 같은 방식)
export const localTranslationStore = { pendingTranslations, saveTranslation, markTranslation };

function needsSummary(item) {
  if (!item.summary) return false;
  const noAiSummary = item.ai_status === 'skip' || (item.ai_status === 'error' && item.ai_tries >= 3);
  if (SUMMARIZE_IDS.has(item.source_id) && !noAiSummary) return false;
  return true;
}

function buildPrompt(batch) {
  const input = batch.map((it, i) => ({ i, title: it.title, summary: needsSummary(it) ? it.summary : null }));
  return [
    '아래 JSON 배열은 AI 관련 뉴스·블로그·릴리스 글의 제목(title)과 설명(summary)이다.',
    '각 항목의 title 과 summary 를 자연스러운 한국어로 번역해라.',
    '- 회사·제품·모델·라이브러리 이름, 버전 번호, 코드, 명령어는 원문 그대로 둘 것',
    '- summary 가 null 이면 결과도 null',
    '- 원문에 없는 내용을 덧붙이지 말 것',
    '- 출력은 JSON 배열만: [{"i": 번호, "title": "번역", "summary": "번역 또는 null"}, ...]',
    '- 코드블록(```)이나 설명 문장 없이 JSON 만 출력',
    '',
    JSON.stringify(input),
  ].join('\n');
}

// 응답에서 JSON 배열만 뽑아 { i: {title, summary} } 로 변환
function parseResult(text) {
  const start = text.indexOf('[');
  const end = text.lastIndexOf(']');
  if (start < 0 || end < start) throw new Error('응답에 JSON 배열이 없음');
  const arr = JSON.parse(text.slice(start, end + 1));
  return new Map(arr.map((r) => [Number(r.i), r]));
}

// 번역 대기 글을 최신순으로 (MAX_PER_RUN 이 있으면 그 개수까지) BATCH 개씩 묶어 처리
export async function translatePending({ quiet = false, store = localTranslationStore } = {}) {
  const result = { done: 0, skipped: 0, failed: 0 };
  if (!ENABLED) return result;
  const log = (...a) => { if (!quiet) console.log(...a); };

  const items = await store.pendingTranslations(MAX_PER_RUN > 0 ? MAX_PER_RUN : -1); // SQLite LIMIT -1 = 제한 없음
  // 제목이 이미 한국어면 번역할 필요 없음
  const todo = [];
  for (const it of items) {
    if (HANGUL.test(it.title)) {
      await store.markTranslation(it.id, 'skip');
      result.skipped += 1;
    } else todo.push(it);
  }
  if (!todo.length) return result;
  log(`[AI 번역] ${todo.length}건 시작 (모델: ${MODEL}, ${BATCH}건씩)`);

  for (let k = 0; k < todo.length; k += BATCH) {
    const batch = todo.slice(k, k + BATCH);
    try {
      const map = parseResult(await runClaude(buildPrompt(batch), { model: MODEL, timeoutMs: TIMEOUT_MS }));
      for (const [i, it] of batch.entries()) {
        const r = map.get(i);
        const title = typeof r?.title === 'string' ? r.title.trim() : '';
        if (!title) {
          await store.markTranslation(it.id, 'error');
          result.failed += 1;
          continue;
        }
        const summary = needsSummary(it) && typeof r.summary === 'string' ? r.summary.trim() || null : null;
        await store.saveTranslation(it.id, title, summary);
        result.done += 1;
      }
      log(`  ✓ ${batch.length}건 번역`);
    } catch (e) {
      for (const it of batch) await store.markTranslation(it.id, 'error');
      result.failed += batch.length;
      // 한도 초과·로그인 만료 등은 남은 묶음도 똑같이 실패하므로 이번 회차는 중단
      log(`  ✗ ${batch.length}건 번역 실패 — ${e.message}`);
      break;
    }
  }
  log(`[AI 번역] 완료 — 번역 ${result.done} · 건너뜀 ${result.skipped} · 실패 ${result.failed}`);
  return result;
}
