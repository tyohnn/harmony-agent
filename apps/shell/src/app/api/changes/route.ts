import { callerFor, changeStream } from "../_lib/changeStream";
import { asPerson } from "../_lib/kernel";
import { shellBodies, shellDigest } from "../_lib/shellSnapshot";

/**
 * 셸 둘레(아이콘 줄의 「내 활동」 배지 · 사이드바 목록 · 받은편지함)가 바뀌었다는 신호(SSE). 화면은 그린 값의 지문(`?since=`)을 담아 열고,
 * 서버가 지금 값의 지문이 그와 다를 때마다 새 지문을 한 줄 보낸다. 신호를 받은 셸은 `router.refresh()` 로 서버가 다시 그리게 한다
 * (`.claude/rules/data-fetching.md`). 채널 · 실행 기록의 신호 창구와 같은 흐름이고, 흐름의 규칙(알림 · 1초 간격 · 60초 보조 비교 · 15초 ping)은 `_lib/changeStream.ts` 다.
 *
 * ⚠ **값을 담지 않고 지문만 보낸다.** 화면이 그릴 값은 항상 서버가 창구를 호출해 읽으므로 그리는 경로가 하나다.
 * ⚠ 지금 값은 들어온 사람의 쿠키를 담아 창구를 그대로 호출해 짓는다(`shellBodies`). 그래서 지문은 들어온 사람의 것이다(남의 DM · 비공개 채널의 세션은 들어 있지 않다).
 */
export const GET = asPerson(async (request, _context: unknown, kernel): Promise<Response> =>
{
    const call = callerFor(request);

    return changeStream(request, kernel.tenantId, "shell", async () => shellDigest(await shellBodies(call)));
});
