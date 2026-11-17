import { Option, Schema } from "effect";

import { GET as meGet } from "@/app/api/me/route";
import { shellSnapshot } from "@/app/api/_lib/shellSnapshot";
import { Me } from "@/lib/meApi";
import { paths } from "@/lib/paths";
import { EMPTY_SHELL, type ShellSnapshot } from "@/lib/shellView";

import { preload } from "./preload";
import { cookieHeader, invokeRoute } from "./route";

/**
 * 셸이 첫 화면에 그리는 값. 조직 선택 · 브랜드 · 계정 영역이 들어온 사람을, 아이콘 줄과 사이드바가 배지의 두 수와 목록 넷을 읽는다.
 *
 * ⚠ 둘을 따로 읽는다. 들어온 사람은 쿠키만 보면 되어 빨리 오고, 목록은 DB 를 여럿 읽는다. 한 약속으로 묶으면 조직 이름이 목록을 기다린다.
 * ⚠ **배지의 수와 목록은 한 번에 읽어 한 값으로 넘긴다.** 「바뀌었다」 신호(`/api/changes`)가 오면 셸이 `router.refresh()` 로 이 읽기를 다시 하게 한다.
 *    값에 담긴 `digest` 는 이 읽기가 본 창구 답들의 지문이고, 신호 창구는 그 지문과 비교한다.
 */
export const loadMe = async (): Promise<Me | undefined> => Option.getOrUndefined(Schema.decodeUnknownOption(Me)(await preload(meGet, paths.meApi())));

export const loadShell = async (): Promise<ShellSnapshot> =>
{
    const cookie = await cookieHeader();

    try
    {
        return await shellSnapshot((handler, path, params) => invokeRoute(cookie, handler, path, { params }));
    }
    catch (error)
    {
        console.error("[shell] 첫 화면의 셸 값을 창구에서 읽다가 멈췄어요", error);

        return EMPTY_SHELL;
    }
};
