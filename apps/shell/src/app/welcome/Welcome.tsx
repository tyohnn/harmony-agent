"use client";

import { useEffect, useState } from "react";

import { AuthScreen } from "@os-playground/blocks/auth-screen";
import { Stepper } from "@os-playground/blocks/stepper";
import { Alert, AlertTitle } from "@os-playground/ui/components/alert";
import { Button } from "@os-playground/ui/components/button";
import { Input } from "@os-playground/ui/components/input";

import { logout } from "@/lib/meApi";
import { createOrg, fetchPerson } from "@/lib/orgApi";
import { paths } from "@/lib/paths";

/**
 * 온보딩. 들어왔지만 어느 조직의 구성원도 아닌 사람이 이름 → 첫 조직의 두 걸음으로 시작한다. 셸의 관문과 `/api/me` 의 403 이 여기로 보낸다.
 *
 * | 걸음 | 받는 것 | 다음 |
 * |---|---|---|
 * | 이름 | 조직에서 불릴 이름. 세션의 이름(Supabase 면 이메일의 앞부분)을 미리 채운다 | 「다음」 |
 * | 조직 | 첫 조직의 이름 | 「시작하기」가 조직을 세우고 그 조직의 처음 화면으로 간다 |
 *
 * ⚠ 이름은 조직을 만들 때 함께 보내 그 조직의 구성원 줄에 남는다(`POST /api/orgs` 의 `ownerName`). 따로 저장하는 창구는 없다.
 * ⚠ 조직에서 빠진 사람도 여기로 온다. 초대를 다시 받았다면 받은 링크로 들어온다. 그래서 「초대 링크」 안내와 「로그아웃」을 늘 둔다.
 */
const BRAND = { strong: "OS", rest: "Playground" };

const NAME_LIMIT = 40;

const STEPS = [{ id: "name", label: "이름" }, { id: "org", label: "조직" }] as const;

export function Welcome()
{
    const [step, setStep] = useState(0);
    const [name, setName] = useState("");
    const [org, setOrg] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    useEffect(() =>
    {
        void fetchPerson().then((sent) =>
        {
            if (sent.ok)
            {
                setName((typed) => (typed === "" ? sent.value.name : typed));

                return;
            }

            if (sent.status === 401)
            {
                window.location.assign(paths.login(paths.welcome()));
            }
        });
    }, []);

    const start = (): void =>
    {
        setSaving(true);
        setError(null);
        void createOrg(org, name.trim()).then((sent) =>
        {
            if (sent.ok)
            {
                window.location.assign(paths.home());

                return;
            }

            setSaving(false);
            setError(sent.error);
        });
    };

    return (
        <AuthScreen brand={BRAND}>
            <Stepper className="mt-10" steps={STEPS} current={step} onStepPress={(_, index) => setStep(index)} />
            {step === 0
                ? (
                    <form className="mt-6 flex flex-col gap-4" onSubmit={(event) =>
                    {
                        event.preventDefault();
                        setStep(1);
                    }}
                    >
                        <h2 className="text-lg font-semibold">반가워요</h2>
                        <Input aria-label="이름" placeholder="이름" autoComplete="name" value={name} maxLength={NAME_LIMIT} autoFocus onChange={(event) => setName(event.target.value)} />
                        <Button type="submit" disabled={name.trim() === ""}>다음</Button>
                    </form>
                )
                : (
                    <form className="mt-6 flex flex-col gap-4" onSubmit={(event) =>
                    {
                        event.preventDefault();
                        start();
                    }}
                    >
                        <h2 className="text-lg font-semibold">첫 조직을 만들어요</h2>
                        <Input aria-label="조직 이름" placeholder="예: 우리 회사" value={org} maxLength={NAME_LIMIT} autoFocus onChange={(event) => setOrg(event.target.value)} />
                        {error === null ? null : <Alert variant="destructive"><AlertTitle>{error}</AlertTitle></Alert>}
                        <div className="flex gap-2">
                            <Button type="button" variant="ghost" onClick={() => setStep(0)}>이전</Button>
                            <Button type="submit" className="flex-1" disabled={saving || org.trim() === ""}>시작하기</Button>
                        </div>
                    </form>
                )}
            <div className="mt-8 flex items-center justify-between gap-2 text-sm text-muted-foreground">
                <span>초대를 받았다면 받은 링크를 열어 주세요.</span>
                <Button type="button" variant="link" size="sm" onClick={() => void logout().then(() => window.location.assign(paths.login()))}>로그아웃</Button>
            </div>
        </AuthScreen>
    );
}
