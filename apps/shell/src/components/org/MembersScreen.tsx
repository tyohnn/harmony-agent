"use client";

import { useOptimistic, useState, useTransition } from "react";

import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@os-playground/ui/components/alert-dialog";
import { PendingText } from "@os-playground/blocks/pending";
import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Card } from "@os-playground/ui/components/card";
import { Input } from "@os-playground/ui/components/input";
import { NativeSelect, NativeSelectOption } from "@os-playground/ui/components/native-select";
import { personName } from "@os-playground/session";

import { inviteAction, removeMemberAction, revokeInviteAction, setRoleAction } from "@/app/(app)/_lib/orgActions";
import type { MembersView } from "@/app/(app)/members/_lib/loadMembers";
import { ErrorText } from "@/components/screen/ErrorText";
import { monthDay } from "@/lib/format";
import { roleLabel, type MembersPage, type Role } from "@/lib/orgApi";
import { changedMembers, type MemberChange } from "@/lib/orgMembers";
import { paths } from "@/lib/paths";
import type { Sent } from "@/lib/request";

import { SharePolicySection } from "./SharePolicy";

/**
 * 조직의 구성원(12c). 소유자는 이메일로 초대 링크를 만들고, 구성원의 역할을 바꾸거나 빼고, 기다리는 초대를 취소한다. 구성원은 목록만 본다.
 *
 * ⚠ 초대 링크는 만든 직후 한 번만 보인다. DB 에는 링크의 해시만 남아 다시 보여 줄 수 없다.
 * ⚠ 마지막 소유자를 빼거나 내리는 것은 창구가 막고 그 이유를 돌려준다. 화면은 그 문구를 그대로 보인다.
 * ⚠ 자기 자신을 빼면 이 조직에 더 들 수 없으므로 처음 화면으로 문서를 다시 읽는다(관문이 다른 조직이나 온보딩(`/welcome`)으로 보낸다).
 * ⚠ **값은 서버가 읽어 넘긴다**(`loadMembers`). 바꾸기는 Server Action 이고 끝나면 서버가 다시 그린다. 역할 · 제거 · 초대 취소는 먼저 그린다(`useOptimistic`).
 *    만든 초대 링크는 액션의 답으로 받아 이 화면의 상태에만 둔다(서버가 다시 그려도 사라지지 않는다). 헤더(`ScreenFrame`)는 페이지가 세운다.
 */
type Member = MembersPage["members"][number];

function InviteForm()
{
    const [email, setEmail] = useState("");
    const [role, setRoleChoice] = useState<Role>("member");
    const [link, setLink] = useState<string | null>(null);
    const [copied, setCopied] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [saving, startTransition] = useTransition();

    return (
        <Card className="flex flex-col gap-3 p-4">
            <form
                className="flex flex-wrap items-center gap-2"
                onSubmit={(event) =>
                {
                    event.preventDefault();
                    setError(null);
                    startTransition(async () =>
                    {
                        const sent = await inviteAction(email, role);

                        if (!sent.ok)
                        {
                            setError(sent.error);

                            return;
                        }

                        setEmail("");
                        setCopied(false);
                        setLink(sent.value.link);
                    });
                }}
            >
                <Input type="email" aria-label="초대할 이메일" placeholder="예: name@company.com" className="min-w-64 flex-1" value={email} onChange={(event) => setEmail(event.target.value)} />
                <NativeSelect aria-label="역할" value={role} onChange={(event) => setRoleChoice(event.target.value === "owner" ? "owner" : "member")}>
                    <NativeSelectOption value="member">멤버</NativeSelectOption>
                    <NativeSelectOption value="owner">소유자</NativeSelectOption>
                </NativeSelect>
                <Button type="submit" disabled={saving || email.trim() === ""}>초대 링크 만들기</Button>
            </form>
            {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
            {link === null
                ? null
                : (
                    <div className="flex flex-col gap-1.5">
                        <div className="flex items-center gap-2">
                            <Input readOnly aria-label="초대 링크" value={link} className="flex-1 font-mono text-[length:var(--ui-text-xs)]" onFocus={(event) => event.target.select()} />
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => void navigator.clipboard?.writeText(link).then(() => setCopied(true)).catch(() => undefined)}
                            >
                                {copied ? "복사했어요" : "링크 복사"}
                            </Button>
                        </div>
                        <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">링크는 지금만 보여요. 초대받은 이메일로 7일 안에 열면 참여할 수 있어요.</p>
                    </div>
                )}
        </Card>
    );
}

function MemberRow({ member, page, onRole, onRemove }: {
    readonly member: Member;
    readonly page: MembersPage;
    readonly onRole: (member: Member, role: Role) => void;
    readonly onRemove: (member: Member, leaving: boolean) => void;
})
{
    const [removing, setRemoving] = useState(false);
    const mine = member.userId === page.me;

    return (
        <li className="flex items-center gap-3 px-4 py-3">
            <span className="min-w-0 flex-1 truncate font-medium">{member.name}{mine ? <span className="ml-1.5 text-muted-foreground">(나)</span> : null}</span>
            {page.canManage
                ? (
                    <>
                        <NativeSelect
                            aria-label={`${personName(member.name)}의 역할`}
                            value={member.role}
                            onChange={(event) => onRole(member, event.target.value === "owner" ? "owner" : "member")}
                        >
                            <NativeSelectOption value="member">멤버</NativeSelectOption>
                            <NativeSelectOption value="owner">소유자</NativeSelectOption>
                        </NativeSelect>
                        <Button type="button" variant="ghost" aria-label={`${member.name} 제거`} onClick={() => setRemoving(true)}>제거</Button>
                        <AlertDialog open={removing} onOpenChange={setRemoving}>
                            <AlertDialogContent>
                                <AlertDialogHeader>
                                    <AlertDialogTitle>{personName(member.name)}을 조직에서 뺄까요?</AlertDialogTitle>
                                    <AlertDialogDescription>다음 화면부터 이 조직에 들어올 수 없고, 팀과 채널에서도 빠져요.</AlertDialogDescription>
                                </AlertDialogHeader>
                                <AlertDialogFooter>
                                    <AlertDialogCancel>닫기</AlertDialogCancel>
                                    <AlertDialogAction
                                        variant="destructive"
                                        onClick={() =>
                                        {
                                            setRemoving(false);
                                            onRemove(member, mine);
                                        }}
                                    >
                                        제거
                                    </AlertDialogAction>
                                </AlertDialogFooter>
                            </AlertDialogContent>
                        </AlertDialog>
                    </>
                )
                : <Badge variant="secondary">{roleLabel(member.role)}</Badge>}
        </li>
    );
}

export function MembersScreen({ view }: { readonly view: MembersView | null })
{
    const [, startTransition] = useTransition();
    const [page, change] = useOptimistic(view?.members.ok === true ? view.members.value : undefined, (current: MembersPage | undefined, next: MemberChange) => (current === undefined ? current : changedMembers(current, next)));
    const [error, setError] = useState<string | null>(null);

    // ⚠ 먼저 그리고, 액션이 끝나면 서버가 다시 그린 값으로 맞춘다(`refresh()`). 실패하면 처음 값으로 돌아오고 이유를 한 줄로 보인다
    const run = (next: MemberChange | undefined, action: () => Promise<Sent<unknown>>): void =>
    {
        setError(null);
        startTransition(async () =>
        {
            if (next !== undefined)
            {
                change(next);
            }

            const sent = await action();

            setError(sent.ok ? null : sent.error);
        });
    };

    const onRole = (member: Member, role: Role): void => run({ kind: "role", userId: member.userId, role }, () => setRoleAction(member.userId, role));

    const onRemove = (member: Member, leaving: boolean): void =>
    {
        setError(null);
        startTransition(async () =>
        {
            if (!leaving)
            {
                change({ kind: "remove", userId: member.userId });
            }

            const sent = await removeMemberAction(member.userId, leaving);

            if (sent.ok && leaving)
            {
                window.location.assign(paths.home());

                return;
            }

            setError(sent.ok ? null : sent.error);
        });
    };

    if (view !== null && !view.members.ok)
    {
        return <ErrorText size="sm">{view.members.error}</ErrorText>;
    }

    return (
        <>
            {page?.canManage === true ? <InviteForm /> : null}
            {error === null ? null : <ErrorText size="sm">{error}</ErrorText>}
            <Card className="p-0">
                <ul aria-label="멤버" aria-busy={page === undefined || undefined} data-reveal={page === undefined ? undefined : ""} className="divide-y">
                    {page === undefined
                        ? [4, 6, 3].map((length) => (
                            <li key={length} aria-hidden className="flex items-center gap-3 px-4 py-3">
                                <span className="min-w-0 flex-1 truncate font-medium"><PendingText length={length} /></span>
                            </li>
                        ))
                        : page.members.map((member) => <MemberRow key={member.userId} member={member} page={page} onRole={onRole} onRemove={onRemove} />)}
                </ul>
            </Card>
            {page === undefined || page.invitations.length === 0
                ? null
                : (
                    <section className="flex flex-col gap-2">
                        <h2 className="font-medium">기다리는 초대</h2>
                        <Card className="p-0">
                            <ul aria-label="기다리는 초대" className="divide-y">
                                {page.invitations.map((invitation) => (
                                    <li key={invitation.id} className="flex items-center gap-3 px-4 py-3">
                                        <span className="min-w-0 flex-1 truncate">{invitation.email}</span>
                                        <Badge variant="secondary">{roleLabel(invitation.role)}</Badge>
                                        <span className="text-[length:var(--ui-text-sm)] text-muted-foreground">{monthDay(invitation.expiresAt)}까지</span>
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            aria-label={`${invitation.email} 초대 취소`}
                                            onClick={() => run({ kind: "revoke", invitationId: invitation.id }, () => revokeInviteAction(invitation.id))}
                                        >
                                            초대 취소
                                        </Button>
                                    </li>
                                ))}
                            </ul>
                        </Card>
                    </section>
                )}
            {view === null ? null : <SharePolicySection policy={view.policy} />}
        </>
    );
}
