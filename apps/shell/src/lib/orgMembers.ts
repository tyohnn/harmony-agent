import type { MembersPage, Role } from "./orgApi";

/**
 * 구성원 화면이 바꾸기를 먼저 그릴 때 쓰는 순수 판정(`useOptimistic` 의 reducer). 서버가 다시 그린 값이 오면 이 값은 버려진다.
 *
 * ⚠ 역할 바꾸기가 거절되면(마지막 소유자 등) 서버의 값으로 돌아온다. 여기서는 막지 않고 창구의 판정을 따른다.
 */
export type MemberChange =
    | { readonly kind: "role"; readonly userId: string; readonly role: Role }
    | { readonly kind: "remove"; readonly userId: string }
    | { readonly kind: "revoke"; readonly invitationId: string };

export const changedMembers = (page: MembersPage, change: MemberChange): MembersPage =>
{
    switch (change.kind)
    {
        case "role":
            return { ...page, members: page.members.map((member) => (member.userId === change.userId ? { ...member, role: change.role } : member)) };
        case "remove":
            return { ...page, members: page.members.filter((member) => member.userId !== change.userId) };
        case "revoke":
            return { ...page, invitations: page.invitations.filter((invitation) => invitation.id !== change.invitationId) };
    }
};
