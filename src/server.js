// Express 서버: 대시보드 + API 제공, 서버 내부에서 2시간마다 자동 수집
import express from 'express';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { collectAll, CollectBusyError } from './collector.js';
import { startScheduler } from './scheduler.js';
import { summaryStatus } from './summarizer.js';
import { translationStatus } from './translator.js';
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
  const limit = Math.min(parseInt(req.query.limit) || 100, 300);
  const offset = parseInt(req.query.offset) || 0;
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
    summary: summaryStatus(),
    translation: translationStatus(),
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
