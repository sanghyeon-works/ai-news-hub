// 공유 잠금: 같은 기기에서 도는 여러 프로젝트(book-graph-hub 등)가 claude 를 동시에 띄우지 않게 한다.
// 낡은 탭이 버벅이지 않고, Pro 구독 사용량이 한꺼번에 몰리지 않도록 기기 전체에서 claude 를 한 번에 하나만.
// 잠금 파일을 'wx'(없을 때만 생성)로 만들어 차지하고, 끝나면 지운다. 이미 있으면 기다린다.
// 프로세스가 죽어 남은 잠금은 LOCK_STALE_MIN 이 지나면 치운다.
// book-graph-hub 의 src/claude-lock.js 와 같은 방식·같은 파일을 쓴다 (한쪽을 고치면 다른 쪽도 맞출 것).
//
// 환경변수:
//   CLAUDE_LOCK    - 잠금 파일 경로 (기본 ~/.claude-lock)
//   LOCK_STALE_MIN - 이보다 오래된 잠금은 버려진 것으로 보고 치움 (기본 15분, claude 1회 호출 시간 초과 3분보다 넉넉히)
//   LOCK_WAIT_MIN  - 잠금을 기다리는 최대 시간 (기본 20분)
import { openSync, writeSync, closeSync, readFileSync, unlinkSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const CLAUDE_LOCK = process.env.CLAUDE_LOCK || join(homedir(), '.claude-lock');
const LOCK_STALE_MIN = parseInt(process.env.LOCK_STALE_MIN) || 15;
const LOCK_WAIT_MIN = parseInt(process.env.LOCK_WAIT_MIN) || 20;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function tryAcquire(owner) {
  try {
    const fd = openSync(CLAUDE_LOCK, 'wx');
    writeSync(fd, JSON.stringify({ owner, pid: process.pid, at: new Date().toISOString() }));
    closeSync(fd);
    return true;
  } catch (e) {
    if (e.code !== 'EEXIST') throw e;
    // 오래된 잠금이면 치우고 다음 시도에 다시 잡는다
    try {
      const age = Date.now() - statSync(CLAUDE_LOCK).mtimeMs;
      if (age > LOCK_STALE_MIN * 60_000) unlinkSync(CLAUDE_LOCK);
    } catch {}
    return false;
  }
}

export function lockHolder() {
  try {
    return JSON.parse(readFileSync(CLAUDE_LOCK, 'utf8'));
  } catch {
    return null;
  }
}

// fn 을 잠금 안에서 실행. 잠금을 못 잡으면 LOCK_WAIT_MIN 동안 기다리다 실패.
export async function withClaudeLock(owner, fn) {
  const deadline = Date.now() + LOCK_WAIT_MIN * 60_000;
  let waited = false;
  while (!tryAcquire(owner)) {
    if (Date.now() > deadline) {
      const h = lockHolder();
      throw new Error(`claude 잠금 대기 시간 초과${h ? ` (사용 중: ${h.owner})` : ''}`);
    }
    if (!waited) {
      const h = lockHolder();
      console.log(`[잠금] 다른 작업이 claude 사용 중${h ? ` (${h.owner})` : ''} — 기다리는 중`);
      waited = true;
    }
    await sleep(3000);
  }
  try {
    return await fn();
  } finally {
    try {
      const h = lockHolder();
      if (!h || h.pid === process.pid) unlinkSync(CLAUDE_LOCK);
    } catch {}
  }
}
