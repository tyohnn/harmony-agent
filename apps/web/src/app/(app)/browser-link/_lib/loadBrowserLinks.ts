import { GET as linksGet } from "@/app/api/browser-links/route";
import { BrowserLinks } from "@/lib/browserLinksApi";
import { paths } from "@/lib/paths";
import type { Sent } from "@/lib/request";

import { readRoute } from "../../_lib/route";

/**
 * 「브라우저 연결」이 처음 그리는 값. 서버 컴포넌트가 창구를 그대로 호출해 읽고 클라이언트 화면에 값으로 넘긴다(`.claude/rules/data-fetching.md`).
 *
 * ⚠ 이 창구는 사람의 것이라 조직 없이 세션만 본다(`asSignedIn`). 쿠키를 실어 호출하므로 같은 길이다.
 * ⚠ 읽지 못하면 그 이유가 실린 `Sent` 그대로 넘긴다. 화면이 한 줄로 그린다. 키의 원문은 목록에 없다.
 */
export const loadBrowserLinks = async (): Promise<Sent<typeof BrowserLinks.Type>> => readRoute(BrowserLinks, linksGet, paths.browserLinksApi(), { params: {} });
