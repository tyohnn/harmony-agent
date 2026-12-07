"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";

import { AuthScreen, PasswordSignIn } from "@os-playground/blocks/auth-screen";
import { personName } from "@os-playground/session";
import { Alert, AlertTitle } from "@os-playground/ui/components/alert";
import { Button } from "@os-playground/ui/components/button";

import { withRo } from "@/lib/format";
import { fetchAuthInfo, login, type AuthInfo } from "@/lib/meApi";
import { safeNext } from "@/lib/paths";

/**
 * 로그인. 블록의 프레임(`AuthScreen`)과 이메일 · 비밀번호 칸(`PasswordSignIn`)을 쓰고, 보내기는 창구(`/api/auth/login`)가 받는다.
 *
 * ⚠ 들어가면 문서를 통째로 다시 읽어 돌아갈 곳(`next`)으로 간다. 앞 사람의 화면 상태가 남지 않게 한다.
 * ⚠ 로컬 어댑터일 때만 시드 계정마다 「{이름} 님으로 들어가기」 단추가 선다(사람은 「{이름} 님」으로 호출한다). 로컬 어댑터는 배포한 창에서 켜지지 않는다.
 */
const BRAND = { strong: "harmonybot", rest: "" };

const field = (form: FormData, name: string): string =>
{
    const value = form.get(name);

    return typeof value === "string" ? value : "";
};

export function LoginScreen()
{
    const next = safeNext(useSearchParams().get("next"));
    const [error, setError] = useState<string | null>(null);
    const [info, setInfo] = useState<AuthInfo | undefined>(undefined);

    useEffect(() =>
    {
        void fetchAuthInfo().then(setInfo);
    }, []);

    const enter = async (email: string, password: string): Promise<void> =>
    {
        const sent = await login(email, password);

        if (sent.ok)
        {
            window.location.assign(next);

            return;
        }

        setError(sent.error);
    };

    return (
        <AuthScreen brand={BRAND}>
            <h2 className="mt-10 text-lg font-semibold">로그인</h2>
            {error === null ? null : <Alert variant="destructive" className="mt-4"><AlertTitle>{error}</AlertTitle></Alert>}
            <PasswordSignIn redirectTo={next} action={async (form) => enter(field(form, "email"), field(form, "password"))} />
            {info?.adapter === "local" && info.seeds.length > 0
                ? (
                    <div role="group" aria-label="바로 들어가기" className="mt-6 flex flex-col gap-2">
                        {info.seeds.map((seed) => (
                            <Button key={seed.email} type="button" variant="outline" onClick={() => void enter(seed.email, info.seedPassword ?? "")}>
                                {withRo(personName(seed.name))} 들어가기
                            </Button>
                        ))}
                    </div>
                )
                : null}
        </AuthScreen>
    );
}
