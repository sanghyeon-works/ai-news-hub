// node-cron 으로 주기적 수집 (기본 2시간마다). 수집 후 AI 요약·번역까지 이어서 실행
import cron from 'node-cron';
import { collectAll, CollectBusyError } from './collector.js';
import { runAiJobs } from './ai-jobs.js';

export function startScheduler(expr = '0 */2 * * *') {
  if (!cron.validate(expr)) {
    console.error(`cron 표현식이 올바르지 않습니다: "${expr}" → 기본값(2시간) 사용`);
    expr = '0 */2 * * *';
  }
  const task = cron.schedule(expr, () => {
    collectAll()
      .then(() => runAiJobs())
      .catch((e) => {
        if (e instanceof CollectBusyError) console.log('[스케줄] 수집이 이미 진행 중이라 이번 회차는 건너뜀');
        else console.error('[스케줄 수집 오류]', e);
      });
  });
  return task;
}
