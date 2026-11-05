import { tmpdir } from "node:os";
import { join } from "node:path";

import { E2E_PORT } from "./ports";

/**
 * e2e 의 로그인. 창은 로컬 어댑터로 뜨고(`playwright.config.ts` 의 `AUTH_ADAPTER=local`), 서버가 뜰 때 시드 계정 둘과 조직 둘이 선다
 * (커널의 `auth/seed.ts`). 모든 e2e 는 「나」로 들어간 상태(`STATE`)로 돈다.
 *
 * ⚠ 상태 파일은 포트마다 임시 폴더에 둔다. 다른 작업 트리가 같은 컴퓨터에서 e2e 를 돌려도 섞이지 않는다.
 */
export const STATE = join(tmpdir(), "os-playground-e2e", `state-${E2E_PORT}.json`);

export const SEED_PASSWORD = "playground";

export const ME = { email: "me@playground.local", name: "나" } as const;

export const NEIGHBOR = { email: "neighbor@playground.local", name: "이웃" } as const;

/** 같은 조직(Playground)의 둘째 사람(12b). 소유자가 아닌 구성원이다 */
export const COLLEAGUE = { email: "colleague@playground.local", name: "동료" } as const;

/** 시드 조직. 「나」는 둘 다의 구성원이고 「동료」는 Playground 만의, 「이웃」은 이웃 조직만의 구성원이다 */
export const PLAYGROUND = { id: "00000000-0000-4000-8000-000000000001", name: "Playground" } as const;

export const NEIGHBORHOOD = { id: "00000000-0000-4000-8000-000000000002", name: "이웃 조직" } as const;
