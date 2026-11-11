import { Schema } from "effect";

import { paths } from "./paths";
import { json, send, type Sent } from "./request";

/**
 * 조직 만들기 · 구성원 · 초대(12c). 조직 고르기의 「조직 만들기」, 구성원 화면, 초대 링크의 화면이 부른다.
 *
 * ⚠ 초대 링크는 초대를 만든 답에만 실린다. 다시 받을 길이 없어서 화면은 만든 직후 보여 주고 복사하게 한다.
 */
const Role = Schema.Literals(["owner", "member"]);

export type Role = typeof Role.Type;

const Member = Schema.Struct({ userId: Schema.String, name: Schema.String, role: Role });

const Invitation = Schema.Struct({
    id: Schema.String,
    email: Schema.String,
    role: Role,
    status: Schema.Literals(["pending", "accepted", "revoked", "expired"]),
    createdAt: Schema.String,
    expiresAt: Schema.String,
});

export const MembersPage = Schema.Struct({
    members: Schema.Array(Member),
    invitations: Schema.Array(Invitation),
    canManage: Schema.Boolean,
    me: Schema.String,
});

export type MembersPage = typeof MembersPage.Type;

export type InvitationRow = typeof Invitation.Type;

const Ok = Schema.Struct({ ok: Schema.Boolean });

const Moved = Schema.Struct({ id: Schema.String });

export const createOrg = async (name: string, ownerName?: string): Promise<Sent<{ readonly id: string }>> =>
    send(Moved, paths.orgsApi(), json("POST", ownerName === undefined ? { name } : { name, ownerName }));

const Person = Schema.Struct({ name: Schema.String, email: Schema.NullOr(Schema.String) });

export type Person = typeof Person.Type;

/** 들어온 사람. 온보딩이 이름 칸을 미리 채운다 */
export const fetchPerson = async (): Promise<Sent<Person>> => send(Person, paths.mePersonApi());

const SharePolicy = Schema.Struct({ publicLinks: Schema.Boolean, canChange: Schema.Boolean });

export type SharePolicy = typeof SharePolicy.Type;

/** 조직의 공유 설정(7단계). 구성원 누구나 읽고 소유자만 바꾼다 */
export const fetchSharePolicy = async (): Promise<Sent<SharePolicy>> => send(SharePolicy, paths.orgSharePolicyApi());

export const saveSharePolicy = async (publicLinks: boolean): Promise<Sent<SharePolicy>> => send(SharePolicy, paths.orgSharePolicyApi(), json("PUT", { publicLinks }));

export const fetchMembers = async (): Promise<Sent<MembersPage>> => send(MembersPage, paths.orgMembersApi());

export const setRole = async (userId: string, role: Role): Promise<Sent<{ readonly ok: boolean }>> => send(Ok, paths.orgMemberApi(userId), json("PATCH", { role }));

export const removeMember = async (userId: string): Promise<Sent<{ readonly ok: boolean }>> => send(Ok, paths.orgMemberApi(userId), { method: "DELETE" });

const Invited = Schema.Struct({ invitation: Invitation, link: Schema.String });

export const invite = async (email: string, role: Role): Promise<Sent<typeof Invited.Type>> => send(Invited, paths.orgInvitationsApi(), json("POST", { email, role }));

export const revokeInvite = async (id: string): Promise<Sent<{ readonly ok: boolean }>> => send(Ok, paths.orgInvitationApi(id), { method: "DELETE" });

export const InvitationPreview = Schema.Struct({
    organization: Schema.String,
    email: Schema.String,
    status: Schema.Literals(["pending", "accepted", "revoked", "expired"]),
    signedInAs: Schema.NullOr(Schema.String),
    signedInName: Schema.NullOr(Schema.String),
    canSignUp: Schema.Boolean,
});

export type InvitationPreview = typeof InvitationPreview.Type;

export const previewInvitation = async (token: string): Promise<Sent<InvitationPreview>> => send(InvitationPreview, paths.invitationApi(token));

export const acceptInvite = async (token: string): Promise<Sent<{ readonly id: string }>> => send(Moved, paths.invitationAcceptApi(token), json("POST", {}));

export const signUpAndJoin = async (token: string, name: string, password: string): Promise<Sent<{ readonly id: string }>> =>
    send(Moved, paths.invitationAccountApi(token), json("POST", { name, password }));

/** 역할의 이름 */
export const roleLabel = (role: Role): string => (role === "owner" ? "소유자" : "멤버");
