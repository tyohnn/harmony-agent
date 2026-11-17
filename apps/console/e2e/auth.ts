import { tmpdir } from "node:os";
import { join } from "node:path";

import { CONSOLE_PORT } from "./ports";

/**
 * 콘솔 e2e 의 로그인. 시드 계정 「나」(김지수)로 들어간 상태(`STATE`)로 실행된다. 쿠키는 호스트(127.0.0.1)의 것이라 같은 컴퓨터의 셸(3832)에도 담긴다.
 */
export const STATE = join(tmpdir(), "os-playground-e2e", `state-console-${CONSOLE_PORT}.json`);

export const SEED_PASSWORD = "playground";

export const ME = { email: "me@playground.local", name: "김지수" } as const;
