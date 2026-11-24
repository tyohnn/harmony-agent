import { join } from "node:path";

import type { Store, UpkeepStore } from "@os-playground/agents";

import { fileStore } from "./file-store";
import { postgresStore } from "./postgres-store";

/**
 * DB 선택하기. 창과 콘솔이 서버가 뜰 때 한 번 호출한다(`apps/*\/src/instrumentation.ts`).
 *
 * | 변수 | 뜻 |
 * |---|---|
 * | `DATABASE_URL` | 있으면 Postgres DB. `postgres://` · `postgresql://` 로 시작해야 한다 |
 * | `VERCEL` | Vercel 이 넣는다. 있으면 파일 DB 로 물러나지 않는다 |
 *
 * ⚠ **주소의 모양을 먼저 본다.** `pg` 는 `postgres://` 로 시작하지 않는 글을 `postgres://base` 에 붙인 상대 주소로 읽어 `getaddrinfo ENOTFOUND base`
 *    로 터진다(따옴표 · 앞뒤 공백 · `DATABASE_URL=` 까지 붙여 넣은 값, 2026-11-06 고용한 에이전트에서 봤다). 무엇이 틀렸는지만 적고 주소는 찍지 않는다(비밀번호가 들어 있다).
 * ⚠ **Vercel 에서는 파일 DB 를 켜지 않는다.** 함수의 디스크는 읽기 전용이라 `.sessions/ledger` 를 만들지 못해 `ENOENT mkdir` 로 터지고,
 *    만든다 해도 요청 사이에 남지 않는다. 빌드 중(`NEXT_PHASE=phase-production-build`)에는 물러난다.
 */
export type LedgerChoice =
    | { readonly ok: true; readonly store: Store & UpkeepStore }
    | { readonly ok: false; readonly reason: string };

const PLACEHOLDER = /\[[A-Z-]+\]/;

/** `DATABASE_URL` 의 모양이 틀렸으면 그 이유, 맞으면 `undefined` */
export const databaseUrlProblem = (url: string): string | undefined =>
{
    if (/[\u200b-\u200d\u2060\ufeff\u00a0]/.test(url))
    {
        return "DATABASE_URL 에 보이지 않는 문자(제로폭 공백 · nbsp)가 섞여 있어요. 값을 삭제하고 다시 쳐 넣어 주세요.";
    }

    if (/^["']/.test(url))
    {
        return "DATABASE_URL 이 따옴표로 감싸여 있어요. 따옴표를 빼고 넣어 주세요.";
    }

    if (!/^postgres(ql)?:\/\//.test(url))
    {
        return "DATABASE_URL 이 postgresql:// 로 시작하지 않아요. 값 칸에 주소만 넣어 주세요.";
    }

    if (PLACEHOLDER.test(url))
    {
        return "DATABASE_URL 에 [YOUR-PASSWORD] 같은 자리 표시가 남아 있어요.";
    }

    try
    {
        return new URL(url).hostname === "" ? "DATABASE_URL 에 호스트가 없어요." : undefined;
    }
    catch
    {
        return "DATABASE_URL 을 주소로 읽지 못했어요. 비밀번호의 @ # / ? : 는 퍼센트 인코딩해 주세요(@ → %40).";
    }
};

export const chooseLedger = (env: NodeJS.ProcessEnv, root: string): LedgerChoice =>
{
    // ⚠ 앞뒤 공백 · 줄바꿈은 깎고 그 값을 `pg` 에 넘긴다
    const url = (env.DATABASE_URL ?? "").trim();

    if (url === "")
    {
        // ⚠ 빌드(`next build`) 중에는 디스크에 쓸 수 있고 요청도 없어서 예전처럼 파일 DB 를 둔다
        return (env.VERCEL ?? "") === "" || env.NEXT_PHASE === "phase-production-build"
            ? { ok: true, store: fileStore(join(root, ".sessions", "ledger")) }
            : { ok: false, reason: "Vercel 에서는 DATABASE_URL 이 있어야 해요. 이 배포의 환경(Production · Preview)에 넣었는지 확인해 주세요." };
    }

    const problem = databaseUrlProblem(url);

    return problem === undefined ? { ok: true, store: postgresStore(url) } : { ok: false, reason: problem };
};
