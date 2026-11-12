import { loadMe } from "../../_lib/loadShell";

/**
 * 하모니의 인사가 멘션할 이름. 셸이 읽는 「나」(`loadMe`, `GET /api/me`)에서 이름만 꺼낸다.
 *
 * ⚠ **기다리지 않은 약속 그대로 넘긴다.** 페이지에서 기다리면 라우트가 요청 시점으로 밀리므로, 인사를 그리는 잎이 `<Suspense>` 안에서 `use()` 로 읽는다.
 * ⚠ 읽지 못하면 `undefined` 다. 인사는 이름 없이 선다.
 */
export const loadName = async (): Promise<string | undefined> => (await loadMe())?.user.name;
