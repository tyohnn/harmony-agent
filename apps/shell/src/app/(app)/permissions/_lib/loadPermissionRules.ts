import { GET as rulesGet } from "@/app/api/me/permission-rules/route";
import { paths } from "@/lib/paths";
import { MyRules } from "@/lib/permissionRulesApi";
import type { Sent } from "@/lib/request";

import { readRoute } from "../../_lib/route";

/**
 * 「항상 허용한 것」이 처음 그리는 값. 서버 컴포넌트가 창구를 그대로 호출해 읽고 클라이언트 화면에 값으로 넘긴다(`.claude/rules/data-fetching.md`).
 *
 * ⚠ 읽지 못하면 그 이유가 담긴 `Sent` 그대로 넘긴다. 화면이 한 줄로 그린다.
 */
export const loadPermissionRules = async (): Promise<Sent<MyRules>> => readRoute(MyRules, rulesGet, paths.permissionRulesApi(), { params: {} });
