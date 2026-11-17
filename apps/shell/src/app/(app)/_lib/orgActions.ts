"use server";

import { refresh } from "next/cache";

import { DELETE as invitationDelete } from "@/app/api/org/invitations/[id]/route";
import { POST as invitationsPost } from "@/app/api/org/invitations/route";
import { DELETE as memberDelete, PATCH as memberPatch } from "@/app/api/org/members/[userId]/route";
import { PUT as sharePolicyPut } from "@/app/api/org/share-policy/route";
import { Invited, Ok, SharePolicy, type Role } from "@/lib/orgApi";
import { paths } from "@/lib/paths";
import type { Sent } from "@/lib/request";

import { readRoute } from "./route";

/**
 * 조직 구성원 화면의 바꾸기(Server Action, 2026-11-12). 초대 · 역할 · 제거와 나가기 · 초대 취소 · 공유 정책이 `useTransition` 안에서 호출한다
 * (`.claude/rules/data-fetching.md`).
 *
 * ⚠ **액션도 공개된 진입점이다.** 커널을 바로 호출하지 않고 창구의 처리기를 그대로 호출한다(`readRoute`). 소유자만 하는 일의 판정과 마지막 소유자를 막는 문구는 창구의 것이다.
 * ⚠ 초대 링크는 초대를 만든 답에만 담긴다. 이 액션의 답으로 화면이 받아 상태에만 두고, 서버가 다시 그려도 사라지지 않는다. 링크를 기록하지 않는다.
 * ⚠ 실패해도 `refresh()` 한다. 그사이 구성원이 바뀌었을 수 있어 서버가 다시 그려야 맞다.
 */
export async function inviteAction(email: string, role: Role): Promise<Sent<typeof Invited.Type>>
{
    const sent = await readRoute(Invited, invitationsPost, paths.orgInvitationsApi(), { method: "POST", params: {}, body: { email, role } });

    refresh();

    return sent;
}

export async function setRoleAction(userId: string, role: Role): Promise<Sent<typeof Ok.Type>>
{
    const sent = await readRoute(Ok, memberPatch, paths.orgMemberApi(userId), { method: "PATCH", params: { userId }, body: { role } });

    refresh();

    return sent;
}

/**
 * 구성원을 빼거나(`leaving` 이 거짓) 내가 나간다(참).
 *
 * ⚠ 나가기가 되면 이 조직에 더 들 수 없어, 서버가 이 조직의 화면을 다시 그리지 않는다. 화면이 처음 화면으로 문서를 다시 읽는다.
 */
export async function removeMemberAction(userId: string, leaving: boolean): Promise<Sent<typeof Ok.Type>>
{
    const sent = await readRoute(Ok, memberDelete, paths.orgMemberApi(userId), { method: "DELETE", params: { userId } });

    if (!(sent.ok && leaving))
    {
        refresh();
    }

    return sent;
}

export async function revokeInviteAction(id: string): Promise<Sent<typeof Ok.Type>>
{
    const sent = await readRoute(Ok, invitationDelete, paths.orgInvitationApi(id), { method: "DELETE", params: { id } });

    refresh();

    return sent;
}

export async function saveSharePolicyAction(publicLinks: boolean): Promise<Sent<typeof SharePolicy.Type>>
{
    const sent = await readRoute(SharePolicy, sharePolicyPut, paths.orgSharePolicyApi(), { method: "PUT", params: {}, body: { publicLinks } });

    refresh();

    return sent;
}
