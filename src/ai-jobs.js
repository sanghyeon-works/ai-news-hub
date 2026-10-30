// 수집 뒤에 이어서 돌리는 claude 작업 묶음: 제목·설명 번역 → AI 요약
// 번역이 빠르고 가벼워서 먼저 (요약할 글이 많아도 대시보드 제목은 금방 한국어가 되게)
// 둘이 동시에 돌면 구독 사용량이 몰리므로 한 번에 하나씩, 겹쳐 호출되면 건너뜀.
import { summarizePending } from './summarizer.js';
import { translatePending } from './translator.js';

let running = false;
export async function runAiJobs(opts = {}) {
  if (running) return;
  running = true;
  try {
    await translatePending(opts);
    await summarizePending(opts);
  } catch (e) {
    console.error('[AI 작업 오류]', e);
  } finally {
    running = false;
  }
}
