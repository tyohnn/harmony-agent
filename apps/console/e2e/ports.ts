/**
 * 콘솔 e2e 가 실행하는 서버의 포트. 콘솔은 `E2E_CONSOLE_PORT`(기본 3831), 셸은 그 다음 포트(3832), 본보기 앱은 콘솔에 19 를 더한 포트(3850)다.
 *
 * ⚠ 셸의 e2e(3801 · 3820)와 겹치지 않는다. 다만 두 e2e 는 같은 셸을 빌드하므로 함께 실행하지 않는다(`apps/console/CLAUDE.md`).
 */
export const CONSOLE_PORT = Number(process.env.E2E_CONSOLE_PORT ?? "3831");

export const SHELL_PORT = CONSOLE_PORT + 1;

export const SAMPLE_APP_PORT = CONSOLE_PORT + 19;

export const CONSOLE_URL = `http://127.0.0.1:${CONSOLE_PORT}`;

export const SHELL_URL = `http://127.0.0.1:${SHELL_PORT}`;

export const SAMPLE_APP_URL = `http://127.0.0.1:${SAMPLE_APP_PORT}`;
