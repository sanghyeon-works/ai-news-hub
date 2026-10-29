// 수집을 1회만 실행하고 종료 (수동 실행 / 외부 스케줄러용). AI 요약·번역까지 실행
//   npm run collect
import { collectAll } from './collector.js';
import { runAiJobs } from './ai-jobs.js';

const r = await collectAll();
console.log(`\n결과: 신규 ${r.newCount}건, 성공 ${r.ok}, 실패 ${r.err}`);
await runAiJobs();
process.exit(0);
