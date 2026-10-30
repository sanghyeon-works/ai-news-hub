// 원격 AI 처리: claude 가 안 도는 기기(32비트 갤럭시 탭 등)에서 도는 서버의 글을
// 이 PC 의 claude CLI(Claude Pro 구독 로그인, API 키 아님)로 대신 요약·번역해서 그 서버 DB 에 돌려줌.
//
// 사용: npm run remote-ai -- http://100.80.1.30:3000          (30분마다 반복, Ctrl+C 로 종료)
//       npm run remote-ai -- http://100.80.1.30:3000 --once   (1회만)
//
// 환경변수:
//   REMOTE_AI_URL      - 대상 서버 주소 (명령줄 인자가 없을 때)
//   REMOTE_AI_INTERVAL - 반복 간격(분, 기본 30)
//   그 밖의 요약·번역 설정(SUMMARY_MODEL, TRANSLATE_BATCH 등)은 이 PC 에서 그대로 적용
import { summarizePending } from './summarizer.js';
import { translatePending } from './translator.js';

const args = process.argv.slice(2);
const once = args.includes('--once');
const base = (args.find((a) => !a.startsWith('--')) || process.env.REMOTE_AI_URL || '').replace(/\/+$/, '');
const intervalMin = Math.max(1, parseInt(process.env.REMOTE_AI_INTERVAL) || 30);

if (!/^https?:\/\//.test(base)) {
  console.error('대상 서버 주소가 필요합니다. 예) npm run remote-ai -- http://100.80.1.30:3000');
  process.exit(1);
}

// 서버의 POST /api/ai/:op 호출 (src/server.js)
async function call(op, ...callArgs) {
  const res = await fetch(`${base}/api/ai/${op}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ args: callArgs }),
    signal: AbortSignal.timeout(30000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
  return body.result;
}

const store = Object.fromEntries(
  ['pendingSummaries', 'saveSummary', 'markSummary', 'pendingTranslations', 'saveTranslation', 'markTranslation']
    .map((op) => [op, (...a) => call(op, ...a)]),
);

// 번역할 글이 많으면 한 회차가 반복 간격보다 길어질 수 있음 → 앞 회차가 끝나기 전엔 건너뜀 (같은 글 이중 번역 방지)
let running = false;
async function runOnce() {
  const at = new Date().toLocaleString('ko-KR');
  if (running) {
    console.log(`[${at}] 이전 회차가 아직 진행 중이라 건너뜀`);
    return;
  }
  try {
    await fetch(`${base}/api/status`, { signal: AbortSignal.timeout(10000) });
  } catch (e) {
    console.log(`[${at}] ${base} 에 연결 안 됨 (Tailscale·서버 확인) — ${e.cause?.code || e.message}`);
    return;
  }
  console.log(`[${at}] ${base} 처리 시작`);
  running = true;
  try {
    await summarizePending({ store });
    await translatePending({ store });
  } catch (e) {
    console.error('  ✗ 처리 중 오류 —', e.message);
  } finally {
    running = false;
  }
}

await runOnce();
if (!once) {
  console.log(`${intervalMin}분마다 반복합니다. 끄려면 Ctrl+C`);
  setInterval(runOnce, intervalMin * 60 * 1000);
}
