"use client";

import { use, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Option, Schema } from "effect";

import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Card } from "@os-playground/ui/components/card";
import { Field, FieldDescription, FieldLabel } from "@os-playground/ui/components/field";
import { Input } from "@os-playground/ui/components/input";
import { Textarea } from "@os-playground/ui/components/textarea";

import { ScreenFrame } from "@/components/screen/ScreenFrame";
import { paths } from "@/lib/paths";
import { json, read } from "@/lib/request";
import { CHECK_NAMES, CheckView, VersionView } from "@/lib/store";

/**
 * 판 하나를 내는 화면(7c-3). 위에는 검사(커넥터 · 도메인 소유 확인 · 서버 · 도구 주석 · 처리방침 · 지원 창구 · 스킬)가 서고, 아래에는 ChatGPT 의 제출과
 * 같은 리뷰 정보(성공 5 · 실패 3 테스트 케이스 · 영상 · 릴리스 노트 · 리뷰 계정)를 적는다.
 *
 * ⚠ 검사에 걸린 것이 있으면 내기 단추가 막힌다. 고친 뒤 「다시 검사」를 누른다.
 * ⚠ 리뷰 계정은 봉인해 두고 심사자에게만 보인다. 이 화면에도 다시 보이지 않는다.
 */
const Checks = Schema.Struct({ version: VersionView, checks: Schema.Array(CheckView) });

const Submitted = Schema.Struct({ id: Schema.String });

const Failure = Schema.Struct({ error: Schema.String, checks: Schema.optionalKey(Schema.Array(CheckView)) });

interface Case
{
    readonly prompt: string;
    readonly tool: string;
    readonly expected: string;
}

const blank = (count: number): ReadonlyArray<Case> => Array.from({ length: count }, () => ({ prompt: "", tool: "", expected: "" }));

function CaseFields({ label, kind, cases, onChange }: { readonly label: string; readonly kind: "positive" | "negative"; readonly cases: ReadonlyArray<Case>; readonly onChange: (cases: ReadonlyArray<Case>) => void })
{
    const set = (index: number, key: keyof Case, value: string): void => onChange(cases.map((entry, at) => (at === index ? { ...entry, [key]: value } : entry)));

    return (
        <fieldset className="flex flex-col gap-3">
            <legend className="font-medium">{label}</legend>
            {cases.map((entry, index) => (
                <div key={index} className="grid gap-2 sm:grid-cols-[2fr_1fr_2fr]">
                    <Input aria-label={`${label} ${index + 1} 사람이 말한 것`} placeholder="사람이 말한 것" value={entry.prompt} onChange={(event) => set(index, "prompt", event.target.value)} data-case={`${kind}-${index}-prompt`} />
                    <Input aria-label={`${label} ${index + 1} 불릴 도구`} placeholder="불릴 도구" value={entry.tool} onChange={(event) => set(index, "tool", event.target.value)} />
                    <Input aria-label={`${label} ${index + 1} 보여야 할 것`} placeholder="보여야 할 것" value={entry.expected} onChange={(event) => set(index, "expected", event.target.value)} data-case={`${kind}-${index}-expected`} />
                </div>
            ))}
        </fieldset>
    );
}

export function SubmitScreen({ params }: { readonly params: Promise<{ id: string }> })
{
    const { id } = use(params);
    const router = useRouter();
    const [state, setState] = useState<typeof Checks.Type | undefined | null>(null);
    const [positive, setPositive] = useState<ReadonlyArray<Case>>(blank(5));
    const [negative, setNegative] = useState<ReadonlyArray<Case>>(blank(3));
    const [videoUrl, setVideoUrl] = useState("");
    const [releaseNotes, setReleaseNotes] = useState("");
    const [account, setAccount] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const check = (): void =>
    {
        setState(null);
        void read(Checks, paths.devVersionChecksApi(id)).then(setState);
    };

    useEffect(check, [id]);

    if (state === null)
    {
        return <ScreenFrame title="앱 내기"><p className="text-muted-foreground">검사하는 중이에요</p></ScreenFrame>;
    }

    if (state === undefined)
    {
        return <ScreenFrame title="앱 내기"><p role="alert" className="text-destructive">버전을 찾지 못했어요.</p></ScreenFrame>;
    }

    const passed = state.checks.every((entry) => entry.ok);
    const trim = (cases: ReadonlyArray<Case>) => cases.map((entry) => ({ prompt: entry.prompt.trim(), expected: entry.expected.trim(), ...(entry.tool.trim() === "" ? {} : { tool: entry.tool.trim() }) }));

    const submit = (): void =>
    {
        setBusy(true);
        setError(null);
        void fetch(paths.devVersionSubmitApi(id), json("POST", { review: { positive: trim(positive), negative: trim(negative), releaseNotes, ...(videoUrl.trim() === "" ? {} : { videoUrl: videoUrl.trim() }) }, ...(account.trim() === "" ? {} : { account }) }))
            .then(async (response) =>
            {
                const body: unknown = await response.json().catch(() => null);

                setBusy(false);

                if (response.ok)
                {
                    const done = Schema.decodeUnknownOption(Submitted)(body);

                    router.push(Option.isSome(done) ? paths.submission(done.value.id) : paths.apps());

                    return;
                }

                const failure = Schema.decodeUnknownOption(Failure)(body);

                setError(Option.isSome(failure) ? failure.value.error : "내지 못했어요. 다시 해 주세요.");

                if (Option.isSome(failure) && failure.value.checks !== undefined)
                {
                    setState({ ...state, checks: failure.value.checks });
                }
            })
            .catch(() =>
            {
                setBusy(false);
                setError("연결이 끊겼어요. 잠시 뒤 다시 해 주세요.");
            });
    };

    return (
        <ScreenFrame title={`${state.version.read.displayName} ${state.version.read.version} 내기`}>
            <Card className="gap-2 px-4 py-4">
                <span className="flex items-center gap-2">
                    <h2 className="font-medium">검사</h2>
                    <Button variant="ghost" size="sm" className="ml-auto" onClick={check}>다시 검사</Button>
                </span>
                <ul aria-label="검사" className="flex flex-col gap-1 text-[length:var(--ui-text-sm)]">
                    {state.checks.map((entry) => (
                        <li key={entry.name} data-check={entry.name} className="flex flex-wrap items-center gap-2">
                            <Badge variant={entry.ok ? "secondary" : "destructive"}>{entry.ok ? "통과" : "고칠 것"}</Badge>
                            <span>{CHECK_NAMES[entry.name] ?? entry.name}</span>
                            {entry.detail === undefined ? null : <span className="text-muted-foreground">{entry.detail}</span>}
                        </li>
                    ))}
                </ul>
            </Card>
            <CaseFields label="성공 케이스" kind="positive" cases={positive} onChange={setPositive} />
            <CaseFields label="실패 케이스" kind="negative" cases={negative} onChange={setNegative} />
            <Field>
                <FieldLabel htmlFor="release-notes">릴리스 노트</FieldLabel>
                <Textarea id="release-notes" rows={3} value={releaseNotes} onChange={(event) => setReleaseNotes(event.target.value)} />
            </Field>
            <Field>
                <FieldLabel htmlFor="video-url">데모 영상 (선택)</FieldLabel>
                <Input id="video-url" value={videoUrl} onChange={(event) => setVideoUrl(event.target.value)} placeholder="https://" />
            </Field>
            <Field>
                <FieldLabel htmlFor="review-account">리뷰 계정 (선택)</FieldLabel>
                <Textarea id="review-account" rows={2} value={account} onChange={(event) => setAccount(event.target.value)} placeholder="아이디 · 비밀번호 · 로그인 순서" />
                <FieldDescription>심사자에게만 보여요. 추가 인증 없이 들어가는 계정이어야 해요.</FieldDescription>
            </Field>
            {error === null ? null : <p role="alert" className="text-[length:var(--ui-text-sm)] text-destructive">{error}</p>}
            <div><Button disabled={busy || !passed} onClick={submit}>제출하기</Button></div>
        </ScreenFrame>
    );
}
