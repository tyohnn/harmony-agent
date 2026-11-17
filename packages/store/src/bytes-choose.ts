import { join } from "node:path";

import type { ByteStore } from "@os-playground/agents";

import { localBytes } from "./bytes-local";
import { supabaseBytes } from "./bytes-supabase";

/**
 * 바이트 저장소 선택하기. 셸이 서버가 실행될 때 한 번 호출하고(`apps/shell/src/instrumentation.ts`), 옮기는 스크립트도 같은 것을 호출한다.
 *
 * | 변수 | 뜻 |
 * |---|---|
 * | `DRIVE_BYTES` | `local` 이면 파일 시스템(`<저장소>/.sessions/bytes`), `supabase` 면 Supabase Storage. 비우면 아래 차례로 선택한다 |
 * | `SUPABASE_URL` | Supabase 프로젝트 주소 |
 * | `SUPABASE_SECRET_KEY` · `SUPABASE_SERVICE_ROLE_KEY` | 서버 키. 앞의 것(`sb_secret_…`)을 먼저 본다 |
 * | `DRIVE_BUCKET` | 버킷 이름. 비우면 `drive` |
 *
 * 비웠을 때: 주소와 서버 키가 다 있으면 Supabase, 개발이면 로컬, 프로덕션이면 닫는다.
 *
 * ⚠ **로컬 어댑터는 Vercel 에서 켜지지 않고, 프로덕션 빌드는 `DRIVE_BYTES=local` 을 적었을 때만 켠다**(e2e 의 `next start`). 함수의 파일
 *    시스템은 요청 사이에 남지 않아, 켜 두면 올린 파일이 조용히 사라진다. 선택하지 못하면 닫힌 저장소(`closed`)가 되어 쓰기와 읽기가 이유를
 *    적은 오류로 실패한다.
 */
export type ByteChoice =
    | { readonly ok: true; readonly bytes: ByteStore }
    | { readonly ok: false; readonly reason: string; readonly bytes: ByteStore };

/** 선택하지 못했을 때의 저장소. 무엇을 하든 이유를 적은 오류로 실패한다 */
export const closedBytes = (reason: string): ByteStore =>
{
    const fail = (): Promise<never> => Promise.reject(new Error(`바이트 저장소가 닫혀 있어요: ${reason}`));

    return { kind: "closed", put: fail, get: fail, remove: fail, signedUrl: fail };
};

const closed = (reason: string): ByteChoice => ({ ok: false, reason, bytes: closedBytes(reason) });

export const chooseByteStore = (env: NodeJS.ProcessEnv, root: string, fetcher?: typeof fetch): ByteChoice =>
{
    const url = env.SUPABASE_URL ?? "";
    const key = (env.SUPABASE_SECRET_KEY ?? "") === "" ? (env.SUPABASE_SERVICE_ROLE_KEY ?? "") : (env.SUPABASE_SECRET_KEY ?? "");
    const production = env.NODE_ENV === "production";
    const requested = (env.DRIVE_BYTES ?? "") === "" ? (url !== "" && key !== "" ? "supabase" : production ? "none" : "local") : env.DRIVE_BYTES;

    switch (requested)
    {
        case "local":
            if ((env.VERCEL ?? "") !== "")
            {
                return closed("Vercel 에서는 로컬 바이트 저장소를 켜지 않아요. DRIVE_BYTES=supabase 와 SUPABASE_URL · SUPABASE_SECRET_KEY 를 넣어 주세요.");
            }

            return { ok: true, bytes: localBytes(join(root, ".sessions", "bytes")) };
        case "supabase":
            if (url === "" || key === "")
            {
                return closed("Supabase Storage 를 쓰려면 SUPABASE_URL 과 SUPABASE_SECRET_KEY(또는 SUPABASE_SERVICE_ROLE_KEY)가 있어야 해요.");
            }

            return { ok: true, bytes: supabaseBytes({ url, key, bucket: (env.DRIVE_BUCKET ?? "") === "" ? "drive" : (env.DRIVE_BUCKET ?? ""), ...(fetcher === undefined ? {} : { fetch: fetcher }) }) };
        case "none":
            return closed("프로덕션에서는 바이트 저장소를 선택해야 해요. DRIVE_BYTES=supabase 와 SUPABASE_URL · SUPABASE_SECRET_KEY 를 넣어 주세요.");
        default:
            return closed(`모르는 바이트 저장소예요: ${requested ?? ""}`);
    }
};
