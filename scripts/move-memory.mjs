#!/usr/bin/env node
/**
 * 옛 기억(os.memory)을 메모리 공간(드라이브 공간의 memory/)으로 옮긴다. 마이그레이션 20261106002000 뒤에 한 번 실행한다.
 *
 *   DATABASE_URL=<DB> DRIVE_BYTES=supabase SUPABASE_URL=<주소> SUPABASE_SECRET_KEY=<서버 키> node scripts/move-memory.mjs
 *
 * ⚠ 원격 DB · Storage(Supabase)에는 사람이 실행한다. 에이전트는 로컬 DB 와 로컬 바이트 저장소에만 실행한다.
 * ⚠ 실행하지 않아도 읽기는 깨지지 않는다. 커널이 고용한 에이전트의 메모리를 처음 읽을 때 같은 길(`moveOldMemory`)로 옮긴다. 이 스크립트는 한 번도 읽히지 않은 고용한 에이전트까지
 *   한 번에 옮긴다(`docs/decisions/2026-11-06-메모리는-공간의-memory-폴더이고-세션은-프로젝트-팀-에이전트의-MEMORY-md-를-받는다.md`).
 * ⚠ 다시 실행해도 안전하다. 옮길 자리에 버전이 하나라도 있으면(삭제한 파일도) 옮기지 않는다. 옛 표는 삭제하지 않는다.
 * ⚠ 내용은 찍지 않는다. 조직마다 옮긴 파일의 수만 찍는다.
 * ⚠ `DATABASE_URL` 이 없으면 저장소의 `.sessions/ledger`(파일 DB)를 고친다. 파일 DB 는 한 프로세스만 쓰므로 창(`npm run dev`)을 내리고 실행한다.
 * ⚠ 커널과 DB 는 TypeScript 라서 jiti(eslint · vite 가 함께 들여온다)로 읽는다.
 */
import { join } from "node:path";

import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const { eachTenant, kernelEnv, moveAllOldMemory } = await jiti.import("@os-playground/kernel");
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

try
{
    console.log(`바이트 저장소: ${choice.bytes.kind}, DB: ${url === "" ? "파일" : "Postgres"}`);

    await eachTenant({ ...env, store, bytes: choice.bytes }, "script", async (config) =>
    {
        console.log(`조직 ${config.tenantId}: 옮김 ${await moveAllOldMemory(config)}`);
    });
}
finally
{
    await store.close?.();
}
