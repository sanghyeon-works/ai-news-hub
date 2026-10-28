// 수집을 1회만 실행하고 종료 (수동 실행 / 외부 스케줄러용). 새 영상 AI 요약까지 실행
//   npm run collect
import { collectAll } from './collector.js';
import { summarizePending } from './summarizer.js';

const r = await collectAll();
console.log(`\n결과: 신규 ${r.newCount}건, 성공 ${r.ok}, 실패 ${r.err}`);
await summarizePending();
process.exit(0);
