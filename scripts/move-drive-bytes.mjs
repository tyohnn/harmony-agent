#!/usr/bin/env node
/**
 * 드라이브의 지난 버전(텍스트 칸에 든 내용)을 바이트 저장소로 옮긴다. 마이그레이션 20261105970000 뒤에 한 번 실행한다.
 *
 *   DATABASE_URL=<DB> DRIVE_BYTES=supabase SUPABASE_URL=<주소> SUPABASE_SECRET_KEY=<서버 키> node scripts/move-drive-bytes.mjs
 *
 * ⚠ 원격 DB · Storage(Supabase)에는 사람이 실행한다. 에이전트는 로컬 DB 와 로컬 바이트 저장소에만 실행한다. 버킷(`drive`, 비공개)은 사람이 먼저
 *    만든다(`docs/decisions/2026-11-05-드라이브의-바이트는-바이트-저장소에-두고-DB는-자리만-든다.md`).
 * ⚠ 실행하지 않아도 읽기는 깨지지 않는다. 커널이 버전을 처음 읽을 때 같은 경로로 옮긴다. 이 스크립트는 읽히지 않는 지난 버전까지 한 번에 옮긴다.
 * ⚠ 다시 실행해도 안전하다. 옮긴 버전은 다시 선택하지 않고, 옮기다 끊긴 버전은 같은 키의 객체를 확인한 뒤 DB 만 마저 바꾼다.
 * ⚠ 키 · 내용은 찍지 않는다. 조직마다 옮긴 수와 옮기지 못한 수만 찍는다.
 * ⚠ `DATABASE_URL` 이 없으면 저장소의 `.sessions/ledger`(파일 DB)를 고친다. 파일 DB 는 한 프로세스만 쓰므로 창(`npm run dev`)을 내리고 실행한다.
 * ⚠ 커널과 DB 는 TypeScript 라서 jiti(eslint · vite 가 함께 들여온다)로 읽는다.
 */
import { join } from "node:path";

import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const { eachTenant, kernelEnv, moveDriveBytes } = await jiti.import("@os-playground/kernel");
const { chooseByteStore, fileStore, postgresStore } = await jiti.import("@os-playground/store");

const env = kernelEnv();
const url = process.env.DATABASE_URL ?? "";
const store = url === "" ? fileStore(join(env.root, ".sessions", "ledger")) : postgresStore(url);
const choice = chooseByteStore(process.env, env.root);

if (!choice.ok)
{
    console.error(`바이트 저장소를 선택하지 못했어요: ${choice.reason}`);
    process.exit(1);
}

let failed = 0;

try
{
    console.log(`바이트 저장소: ${choice.bytes.kind}, DB: ${url === "" ? "파일" : "Postgres"}`);

    await eachTenant({ ...env, store, bytes: choice.bytes }, "script", async (config) =>
    {
        let moved = 0;

        // ⚠ 한 번에 500 버전씩 옮기고, 더 옮길 것이 없거나 하나도 옮기지 못하면 멈춘다(실패한 버전을 되풀이해 선택하지 않게)
        for (;;)
        {
            const round = await moveDriveBytes(config, 500);

            moved += round.moved;

            if (round.failed > 0 || round.moved === 0)
            {
                failed += round.failed;
                console.log(`조직 ${config.tenantId}: 옮김 ${moved} · 옮기지 못함 ${round.failed}`);

                return;
            }
        }
    });
}
finally
{
    await store.close?.();
}

process.exit(failed === 0 ? 0 : 2);
