import { Schema } from "effect";

import { GET as sharesGet } from "@/app/api/shares/route";
import { paths } from "@/lib/paths";
import type { Sent } from "@/lib/request";
import { SharedRow, type SharedRowView } from "@/lib/shareResult";

import { readRoute } from "../../_lib/route";

/**
 * 「공유한 화면」 목록이 처음 그리는 값. 서버 컴포넌트가 창구를 그대로 호출해 읽고 클라이언트 화면에 값으로 넘긴다(`.claude/rules/data-fetching.md`).
 *
 * ⚠ 실패는 이유의 글째 넘긴다. 줄마다의 판정(볼 수 있는지 · 끝낼 수 있는지)은 창구가 줄에 실어 준다.
 */
const Listed = Schema.Struct({ shares: Schema.Array(SharedRow) });

export const loadShares = async (): Promise<Sent<ReadonlyArray<SharedRowView>>> =>
{
    const sent = await readRoute(Listed, sharesGet, paths.sharesApi(), { params: {} });

    return sent.ok ? { ok: true, value: sent.value.shares } : sent;
};
