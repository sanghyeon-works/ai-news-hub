// claude CLI(Claude Pro 구독 로그인) 비대화형 호출 공통 모듈 — 요약(summarizer.js)·번역(translator.js)에서 사용
//
// 환경변수:
//   CLAUDE_BIN - claude 실행 파일 경로 (기본 'claude')
//   CLAUDE_LOCK / LOCK_STALE_MIN / LOCK_WAIT_MIN - 공유 잠금 설정 (src/claude-lock.js)
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { withClaudeLock } from './claude-lock.js';

const CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude';
const IS_WIN = process.platform === 'win32';

// claude -p 실행. 프롬프트는 stdin 으로 넘김 (명령줄 길이 제한 회피)
// 같은 기기의 다른 프로젝트(book-graph-hub)와 겹치지 않도록 공유 잠금 안에서 실행 — 잠금 대기 시간은 timeoutMs 에 포함되지 않음
export function runClaude(prompt, opts = {}) {
  return withClaudeLock('ai-news-hub', () => spawnClaude(prompt, opts));
}

function spawnClaude(prompt, { model = 'haiku', timeoutMs = 120000 } = {}) {
  // --tools "" : 도구 없이 답만 받음. Windows 는 shell 경유라 빈 인자를 따옴표로 감싸야 함
  const args = ['-p', '--model', model, '--tools', IS_WIN ? '""' : '', '--no-session-persistence', '--output-format', 'text'];
  return new Promise((resolve, reject) => {
    const opts = {
      cwd: tmpdir(), // 프로젝트 CLAUDE.md 등을 읽지 않도록 빈 위치에서 실행
      windowsHide: true,
      // 자동 업데이트 끔: 32비트 탭은 순수 JS 마지막 버전(2.1.112)에 고정해야 하는데, 업데이트되면
      // 네이티브(arm64/x64 전용) 버전이 깔려 번역·요약이 멈춤. 서버를 어떻게 켜든 항상 적용되도록 여기서 지정
      env: { ...process.env, DISABLE_AUTOUPDATER: '1' },
    };
    // Windows 의 claude 는 .cmd 래퍼라 shell 경유. 인자는 고정값이라 한 줄로 합쳐 넘김
    const child = IS_WIN
      ? spawn(`"${CLAUDE_BIN}" ${args.join(' ')}`, { ...opts, shell: true })
      : spawn(CLAUDE_BIN, args, opts);
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      // Windows 는 shell(cmd.exe) 아래에 claude 가 떠 있어 child.kill() 로는 claude 가 남음 → 트리째 종료
      if (IS_WIN) spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
      else child.kill();
      reject(new Error(`시간 초과(${timeoutMs / 1000}초)`));
    }, timeoutMs);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e.code === 'ENOENT' ? new Error(`'${CLAUDE_BIN}' 명령을 찾을 수 없음 (Claude Code 설치/PATH 확인)`) : e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      const text = out.trim();
      if (code === 0 && text) resolve(text);
      else reject(new Error((err || out).trim().slice(0, 300) || `종료 코드 ${code}`));
    });
    child.stdin.end(prompt);
  });
}
