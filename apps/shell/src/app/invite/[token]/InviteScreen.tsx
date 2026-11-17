"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";

import { AuthScreen } from "@os-playground/blocks/auth-screen";
import { personName } from "@os-playground/session";
import { Button } from "@os-playground/ui/components/button";
import { Input } from "@os-playground/ui/components/input";

import { withRo } from "@/lib/format";
import { logout } from "@/lib/meApi";
import { acceptInvite, previewInvitation, signUpAndJoin, type InvitationPreview } from "@/lib/orgApi";
import { paths } from "@/lib/paths";
import type { Sent } from "@/lib/request";

/**
 * 초대 링크를 연 화면(12c). 셸 밖이고 로그인하지 않아도 열린다.
 *
 * | 처지 | 서는 것 |
 * |---|---|
 * | 초대받은 이메일로 들어와 있다 | 「참여하기」 |
 * | 다른 이메일로 들어와 있다 | 그 사람(「{이름} 님(이메일)으로」)과 「로그아웃」 |
 * | 들어와 있지 않고 그 이메일의 계정이 없다(로컬 어댑터) | 이름 · 비밀번호와 「계정 만들고 참여하기」, 「로그인」 링크 |
 * | 들어와 있지 않고 계정이 있다 | 「로그인하고 참여하기」(로그인 뒤 이 화면으로 돌아온다) |
 *
 * ⚠ 참여하면 창구가 담은 조직 쿠키로 그 조직에 들어가 처음 화면으로 문서를 다시 읽는다.
 */
const BRAND = { strong: "harmonybot", rest: "" };

const ENDED: Readonly<Record<Exclude<InvitationPreview["status"], "pending">, string>> = {
    accepted: "이미 쓴 초대예요",
    revoked: "취소된 초대예요",
    expired: "기한이 지난 초대예요",
};

/**
 * 지금 들어와 있는 사람을 호출하는 말과 조사. 사람은 「{이름} 님」으로 호출하고, 견줄 수 있게 이메일을 괄호에 붙인다(「김지수 님(me@playground.local)으로」).
 * 조사는 괄호 앞의 「님」을 따른다
 */
const signedInLabel = ({ signedInAs, signedInName }: InvitationPreview): string =>
{
    const email = signedInAs ?? "";
    const name = (signedInName ?? "").trim();

    if (name === "")
    {
        return withRo(email === "" ? "다른 계정" : email);
    }

    const person = personName(name);
    const particle = withRo(person).slice(person.length);

    return email === "" ? `${person}${particle}` : `${person}(${email})${particle}`;
};

const field = (form: FormData, name: string): string =>
{
    const value = form.get(name);

    return typeof value === "string" ? value : "";
};

function Pending({ token, preview }: { readonly token: string; readonly preview: InvitationPreview })
{
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);

    const join = (action: Promise<Sent<{ readonly id: string }>>): void =>
    {
        setBusy(true);
        setError(null);
        void action.then((sent) =>
        {
            if (sent.ok)
            {
                window.location.assign(paths.home());

                return;
            }

            setBusy(false);
            setError(sent.error);
        });
    };

    const back = paths.login(paths.invite(token));
    const alert = error === null ? null : <p role="alert" className="mt-4 text-sm text-destructive">{error}</p>;

    if (preview.signedInAs === preview.email)
    {
        return (
            <>
                {alert}
                <Button type="button" className="mt-6 w-fit" disabled={busy} onClick={() => join(acceptInvite(token))}>참여하기</Button>
            </>
        );
    }

    if (preview.signedInAs !== null)
    {
        return (
            <>
                <p className="mt-4 text-sm">지금 {signedInLabel(preview)} 들어와 있어요. 초대받은 이메일로 다시 로그인해 주세요.</p>
                <Button type="button" variant="outline" className="mt-6 w-fit" onClick={() => void logout().then(() => window.location.assign(back))}>로그아웃</Button>
            </>
        );
    }

    if (!preview.canSignUp)
    {
        return <Button className="mt-6 w-fit" nativeButton={false} render={<Link href={back} />}>로그인하고 참여하기</Button>;
    }

    return (
        <>
            {alert}
            <form
                className="mt-6 flex flex-col gap-3"
                onSubmit={(event) =>
                {
                    event.preventDefault();

                    const form = new FormData(event.currentTarget);

                    join(signUpAndJoin(token, field(form, "name"), field(form, "password")));
                }}
            >
                <Input name="name" aria-label="이름" placeholder="이름" autoComplete="name" required maxLength={40} />
                <Input name="password" type="password" aria-label="비밀번호" placeholder="비밀번호(8자 이상)" autoComplete="new-password" required minLength={8} />
                <Button type="submit" disabled={busy}>계정 만들고 참여하기</Button>
            </form>
            <p className="mt-4 text-sm text-muted-foreground">계정이 있으면 <Link href={back} className="underline underline-offset-4">로그인</Link>해 주세요.</p>
        </>
    );
}

export function InviteScreen()
{
    const params = useParams<{ token: string }>();
    const token = params.token;
    const [answer, setAnswer] = useState<Sent<InvitationPreview> | undefined>(undefined);

    useEffect(() =>
    {
        void previewInvitation(token).then(setAnswer);
    }, [token]);

    if (answer === undefined)
    {
        return <AuthScreen brand={BRAND}>{null}</AuthScreen>;
    }

    if (!answer.ok)
    {
        return (
            <AuthScreen brand={BRAND}>
                <h2 className="mt-10 text-lg font-semibold">초대를 찾지 못했어요</h2>
                <p className="mt-2 text-sm text-muted-foreground">링크를 다시 확인해 주세요.</p>
            </AuthScreen>
        );
    }

    const preview = answer.value;

    return (
        <AuthScreen brand={BRAND}>
            {preview.status === "pending"
                ? (
                    <>
                        <h2 className="mt-10 text-lg font-semibold">{preview.organization}에 참여하기</h2>
                        <p className="mt-2 text-sm text-muted-foreground">{preview.email}</p>
                        <Pending token={token} preview={preview} />
                    </>
                )
                : (
                    <>
                        <h2 className="mt-10 text-lg font-semibold">{ENDED[preview.status]}</h2>
                        <p className="mt-2 text-sm text-muted-foreground">초대한 사람에게 새 링크를 부탁해 주세요.</p>
                    </>
                )}
        </AuthScreen>
    );
}
