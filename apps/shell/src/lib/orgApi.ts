import { Schema } from "effect";

import { paths } from "./paths";
import { json, send, type Sent } from "./request";

/**
 * 조직 만들기 · 구성원 · 초대(12c). 조직 선택의 「조직 만들기」, 구성원 화면, 초대 링크의 화면이 호출한다.
 *
 * ⚠ 초대 링크는 초대를 만든 답에만 담긴다. 다시 받을 방법이 없어서 화면은 만든 직후 보여 주고 복사하게 한다.
 * ⚠ 구성원 화면의 읽기와 바꾸기(초대 · 역할 · 제거 · 초대 취소 · 공유 정책 바꾸기)는 서버가 한다(`members/_lib/loadMembers.ts` · `(app)/_lib/orgActions.ts`).
 *    여기에는 그 답을 읽는 스키마만 남는다. 공유 정책 읽기(`fetchSharePolicy`)는 공유 대화 상자가 열 때 호출한다.
 */
const Role = Schema.Literals(["owner", "member"]);

export type Role = typeof Role.Type;

const Member = Schema.Struct({ userId: Schema.String, name: Schema.String, role: Role });

export const Invitation = Schema.Struct({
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

export const Ok = Schema.Struct({ ok: Schema.Boolean });

const Moved = Schema.Struct({ id: Schema.String });

export const createOrg = async (name: string, ownerName?: string): Promise<Sent<{ readonly id: string }>> =>
    send(Moved, paths.orgsApi(), json("POST", ownerName === undefined ? { name } : { name, ownerName }));

const Person = Schema.Struct({ name: Schema.String, email: Schema.NullOr(Schema.String) });

export type Person = typeof Person.Type;

/** 들어온 사람. 온보딩이 이름 칸을 미리 채운다 */
export const fetchPerson = async (): Promise<Sent<Person>> => send(Person, paths.mePersonApi());

export const SharePolicy = Schema.Struct({ publicLinks: Schema.Boolean, canChange: Schema.Boolean });

export type SharePolicy = typeof SharePolicy.Type;

/** 조직의 공유 설정(7단계). 구성원 누구나 읽고 소유자만 바꾼다 */
export const fetchSharePolicy = async (): Promise<Sent<SharePolicy>> => send(SharePolicy, paths.orgSharePolicyApi());

export const Invited = Schema.Struct({ invitation: Invitation, link: Schema.String });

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
