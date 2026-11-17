import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { gate, kernelEnv } from "@os-playground/kernel";

import { paths } from "@/lib/paths";

/**
 * 셸의 관문. 세션이 없으면 로그인으로, 어느 조직의 구성원도 아니면 온보딩(`/welcome`)으로 보낸다. 들이면 아무것도 그리지 않는다.
 *
 * ⚠ **`<Suspense>` 안쪽에서만 그린다**(`.claude/rules/next-react.md`). 쿠키를 기다리므로 레이아웃 최상단에 두면 정적 껍데기가 막힌다.
 * ⚠ 쿠키가 아예 없는 요청은 프록시(`src/proxy.ts`)가 먼저 로그인으로 보낸다. 이 관문은 서명이 틀렸거나 끝난 쿠키와 소속이 없는 사람을 잡는다.
 *    데이터는 창구마다 같은 관문을 다시 지나므로, 이 관문이 늦게 실행돼도 다른 조직의 행이 보이지 않는다.
 */
export async function Gate(): Promise<null>
{
    const jar = await cookies();
    // ⚠ 쿠키를 기다린 뒤라 요청 시점에 그리는 조각이다. 지금 시각은 세션 쿠키가 끝났는지 확인하는 데만 쓴다
    const admitted = await gate({ get: (name) => jar.get(name)?.value, names: () => jar.getAll().map((cookie) => cookie.name) }, kernelEnv(), new Date());

    if (admitted.kind === "no-session")
    {
        redirect(paths.login());
    }

    if (admitted.kind === "no-access")
    {
        redirect(paths.welcome());
    }

    return null;
}
