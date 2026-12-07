import { GET as membersGet } from "@/app/api/org/members/route";
import { GET as sharePolicyGet } from "@/app/api/org/share-policy/route";
import { MembersPage, SharePolicy } from "@/lib/orgApi";
import { paths } from "@/lib/paths";
import type { Sent } from "@/lib/request";

import { readRoute } from "../../_lib/route";

/**
 * 구성원 화면이 처음 그리는 값. 서버 컴포넌트가 창구를 그대로 호출해 읽고 클라이언트 화면에 값으로 넘긴다(`.claude/rules/data-fetching.md`).
 *
 * ⚠ 구성원 목록을 읽지 못하면 그 이유를 화면이 한 줄로 그린다(`members` 가 실패). 공유 정책은 읽지 못해도 조용히 둔다(소유자에게만 서는 칸이라 없으면 그리지 않는다).
 * ⚠ 둘은 서로를 기다리지 않게 함께 읽는다.
 */
export interface MembersView
{
    readonly members: Sent<MembersPage>;
    readonly policy: SharePolicy | undefined;
}

export const loadMembers = async (): Promise<MembersView> =>
{
    const [members, policy] = await Promise.all([
        readRoute(MembersPage, membersGet, paths.orgMembersApi(), { params: {} }),
        readRoute(SharePolicy, sharePolicyGet, paths.orgSharePolicyApi(), { params: {} }),
    ]);

    return { members, policy: policy.ok ? policy.value : undefined };
};
