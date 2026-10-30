// Express 서버: 대시보드 + API 제공, 서버 내부에서 2시간마다 자동 수집
import express from 'express';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { collectAll, CollectBusyError } from './collector.js';
import { startScheduler } from './scheduler.js';
import { summaryStatus, localSummaryStore } from './summarizer.js';
import { translationStatus, localTranslationStore } from './translator.js';
import { runAiJobs } from './ai-jobs.js';
import { getItems, sourceStats, countItems, lastRun, setSaved, countSaved, RETENTION_DAYS } from './storage.js';
import { SOURCES, CATEGORIES } from './sources.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = process.env.PORT || 3000;
const CRON = process.env.CRON || '0 */2 * * *'; // 기본: 2시간마다

app.use(express.static(resolve(__dirname, '..', 'public')));
app.use(express.json());

// 뉴스 목록 (필터: category, source, q, saved=1(보관함만), limit, offset)
app.get('/api/items', (req, res) => {
  const { category, source, q } = req.query;
  const saved = req.query.saved === '1';
  // 음수 limit 은 SQLite 에서 '제한 없음'이라 1~300 으로 고정
  const limit = Math.min(Math.max(parseInt(req.query.limit) || 100, 1), 300);
  const offset = Math.max(parseInt(req.query.offset) || 0, 0);
  const filter = { category, source_id: source, q, saved };
  const items = getItems({ ...filter, limit, offset });
  // matched: 이 필터에 맞는 전체 개수 ('더 보기' 판단용)
  res.json({ items, total: countItems(), matched: countItems(filter), saved: countSaved() });
});

// 보관함 넣기/빼기. id 에 '/' 가 들어 있어(링크 기반) 경로 대신 본문으로 받음: { id, saved }
app.post('/api/save', (req, res) => {
  const { id, saved } = req.body || {};
  if (typeof id !== 'string' || typeof saved !== 'boolean') {
    return res.status(400).json({ error: 'id(문자열)와 saved(true/false)가 필요합니다.' });
  }
  if (!setSaved(id, saved)) return res.status(404).json({ error: '해당 뉴스를 찾을 수 없습니다.' });
  res.json({ ok: true, saved: countSaved() });
});

// 소스 목록 + 소스별 수집 통계
app.get('/api/sources', (req, res) => {
  const stats = sourceStats();
  const byId = Object.fromEntries(stats.map((s) => [s.source_id, s]));
  const sources = SOURCES.map((s) => ({
    id: s.id,
    name: s.name,
    category: s.category,
    type: s.type,
    homepage: s.homepage,
    enabled: !!(s.enabled && s.url),
    count: byId[s.id]?.count || 0,
    latest: byId[s.id]?.latest || null,
  }));
  res.json({ sources, categories: CATEGORIES });
});

// 원격 AI 처리: claude 가 안 도는 기기(32비트 탭 등)의 서버를 PC 가 대신 요약·번역할 때 쓰는 API (src/remote-ai.js)
// 본문 { args: [...] } 로 아래 함수 중 하나를 호출하고 { result } 로 돌려줌
const AI_STORE = { ...localSummaryStore, ...localTranslationStore };
// 작업별 인자 검사. 형식이 틀린 값이 DB 까지 가면 예외가 나므로 여기서 걸러냄
const isStr = (v) => typeof v === 'string';
const isStatus = (v) => v === 'skip' || v === 'error';
const AI_ARGS = {
  pendingSummaries: [Number.isInteger],
  pendingTranslations: [Number.isInteger],
  saveSummary: [isStr, isStr],
  markSummary: [isStr, isStatus],
  saveTranslation: [isStr, isStr, (v) => v === null || isStr(v)],
  markTranslation: [isStr, isStatus],
};
let remoteAiAt = 0; // 마지막 원격 처리 시각 — 이 기기에서 AI 가 꺼져 있어도 대시보드에 현황을 보여주려고
app.post('/api/ai/:op', async (req, res) => {
  const { op } = req.params;
  const fn = Object.hasOwn(AI_STORE, op) ? AI_STORE[op] : null;
  const args = req.body?.args;
  if (!fn || !Array.isArray(args)) return res.status(400).json({ error: '알 수 없는 작업이거나 args 배열이 없습니다.' });
  const checks = AI_ARGS[op];
  if (args.length !== checks.length || !checks.every((ok, i) => ok(args[i]))) {
    return res.status(400).json({ error: '잘못된 인자입니다.' });
  }
  // Express 4 는 async 핸들러의 예외를 잡지 못해 그대로 두면 서버 프로세스가 죽음 → 여기서 잡아 500 으로
  try {
    remoteAiAt = Date.now();
    res.json({ result: (await fn(...args)) ?? null });
  } catch (e) {
    console.error(`[원격 AI] ${op} 실패 —`, e.message);
    res.status(500).json({ error: e.message });
  }
});
const withRemote = (status) =>
  Date.now() - remoteAiAt < 24 * 60 * 60 * 1000 ? { ...status, enabled: true, remote: true } : status;

// 상태 (총 개수, 마지막 수집 결과, 수집 주기)
app.get('/api/status', (req, res) => {
  const run = lastRun();
  let detail = [];
  try { detail = JSON.parse(run?.detail || '[]'); } catch { /* ignore */ }
  res.json({
    total: countItems(),
    saved: countSaved(),
    retentionDays: RETENTION_DAYS,
    cron: CRON,
    summary: withRemote(summaryStatus()),
    translation: withRemote(translationStatus()),
    lastRun: run ? { ...run, detail } : null,
  });
});

// 수동 '지금 수집' (자동 수집이 돌고 있으면 409)
app.post('/api/refresh', async (req, res) => {
  try {
    const r = await collectAll({ quiet: true });
    res.json({ ok: true, ...r });
    runAiJobs(); // 응답은 먼저 보내고 요약·번역은 뒤에서
  } catch (e) {
    res.status(e instanceof CollectBusyError ? 409 : 500).json({ error: e.message });
  }
});

app.listen(PORT, () => {
  console.log(`\n🗞️  AI 뉴스 허브  →  http://localhost:${PORT}`);
  console.log(`    수집 주기(cron): ${CRON}  (CRON 환경변수로 변경 가능)`);
  if (countItems() === 0) {
    console.log('    DB 가 비어 있어 최초 수집을 실행합니다…');
    collectAll().then(() => runAiJobs()).catch((e) => console.error(e));
  } else {
    runAiJobs(); // 밀린 요약·번역 처리
  }
  startScheduler(CRON);
});
