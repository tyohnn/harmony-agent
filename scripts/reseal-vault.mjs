#!/usr/bin/env node
/**
 * 금고(앱의 자격 증명)의 모든 줄을 지금 열쇠로 다시 봉인한다. 열쇠 돌리기의 마지막 걸음이다.
 *
 *   KERNEL_VAULT_KEY=<새 열쇠> KERNEL_VAULT_KEY_PREVIOUS=<지난 열쇠> DATABASE_URL=<장부> node scripts/reseal-vault.mjs
 *
 * 열쇠를 돌리는 차례:
 *   1. 창의 환경 변수에 새 열쇠를 `KERNEL_VAULT_KEY` 로, 지난 열쇠를 `KERNEL_VAULT_KEY_PREVIOUS` 로 넣고 다시 배포한다. 그때부터 새로 봉인하는
 *      글은 새 열쇠이고, 지난 글도 그대로 풀린다.
 *   2. 같은 두 열쇠로 이 스크립트를 돌린다. 쓰지 않아 지난 열쇠로 남은 줄까지 새 열쇠로 다시 봉인한다.
 *   3. 「풀지 못함」이 0 이면 `KERNEL_VAULT_KEY_PREVIOUS` 를 뺀다.
 *
 * ⚠ 원격 DB(Supabase)에는 사람이 돌린다. 에이전트는 로컬 장부에만 돌린다.
 * ⚠ 열쇠 · 토큰 · 봉인한 글은 찍지 않는다. 줄의 수와 지금 열쇠의 표지(SHA-256 앞 8자리)만 찍는다.
 * ⚠ `DATABASE_URL` 이 없으면 저장소의 `.sessions/ledger`(파일 장부)를 고친다. 파일 장부는 한 프로세스만 쓰므로 창(`npm run dev`)을 내리고 돌린다.
 * ⚠ 지금 열쇠는 `KERNEL_VAULT_KEY` 로만 받는다. 개발용 `.sessions/vault.key` 로 떨어지지 않는다(`packages/kernel/src/vault-rotation.ts`).
 * ⚠ 커널과 장부는 TypeScript 라서 jiti(eslint · vite 가 함께 들여온다)로 읽는다.
 */
import { join } from "node:path";

import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const { kernelEnv, resealVault } = await jiti.import("@os-playground/kernel");
const { fileStore, postgresStore } = await jiti.import("@os-playground/store");

const env = kernelEnv();
const url = process.env.DATABASE_URL ?? "";
const store = url === "" ? fileStore(join(env.root, ".sessions", "ledger")) : postgresStore(url);
const REASONS = {
    missing: "지금 열쇠가 없어요. KERNEL_VAULT_KEY 에 새 열쇠를 넣어 주세요.",
    invalid: "열쇠의 모양이 맞지 않아요. KERNEL_VAULT_KEY · KERNEL_VAULT_KEY_PREVIOUS 에 32바이트 열쇠(base64 · base64url · 16진수)를 넣어 주세요.",
};

try
{
    const result = await resealVault({ ...env, store });

    if (!result.ok)
    {
        console.error(REASONS[result.reason]);
        process.exitCode = 1;
    }
    else
    {
        const { keyId, rows, resealed, current, unreadable } = result.report;

        console.log(`지금 열쇠 ${keyId} · 줄 ${rows} · 다시 봉인 ${resealed} · 이미 지금 열쇠 ${current} · 풀지 못함 ${unreadable}`);

        if (unreadable > 0)
        {
            console.error("풀지 못한 줄이 있어요. 그 줄을 봉인한 열쇠를 KERNEL_VAULT_KEY_PREVIOUS 에 더해 다시 돌리거나, 그 앱을 다시 연결해 주세요.");
            process.exitCode = 2;
        }
    }
}
finally
{
    if (typeof store.close === "function")
    {
        await store.close();
    }
}
