import { Schema } from "effect";

import { GET as shareGet } from "@/app/api/shares/[id]/route";
import { paths } from "@/lib/paths";
import type { Sent } from "@/lib/request";
import { sharedOpeningOf, UNREAD, type SharedOpening } from "@/lib/shareResult";

import { readRoute, requestOrigin } from "../../_lib/route";

/**
 * 공유한 화면 하나가 처음 그리는 값(2026-11-12). 서버 컴포넌트가 창구를 그대로 호출해 읽고 클라이언트 화면에 값으로 넘긴다(`.claude/rules/data-fetching.md`).
 *
 * ⚠ 볼 수 없는 공유(다른 조직 · 끝낸 공유 · 만든 사람이 조직에서 빠진 공유)는 창구가 404 로 답하고, 화면은 이유 문구 대신 「이 링크로는 화면을 찾을 수 없어요.」 한 줄을 그린다.
 */
export const loadShared = async (id: string): Promise<Sent<SharedOpening>> =>
{
    // ⚠ 창구가 샌드박스 프록시 주소를 사람이 연 창의 출처로 서명한다. 출처를 알 수 없으면 넣지 않는다
    const opened = await requestOrigin();
    const origin = opened === undefined ? {} : { origin: opened };
    const sent = await readRoute(Schema.Unknown, shareGet, paths.shareApi(id), { params: { id }, ...origin });

    if (!sent.ok)
    {
        return sent;
    }

    const opening = sharedOpeningOf(sent.value);

    return opening === undefined ? { ok: false, status: 502, error: UNREAD.open } : { ok: true, value: opening };
};
