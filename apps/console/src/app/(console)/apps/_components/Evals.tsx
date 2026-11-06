"use client";

import { use, useCallback, useEffect, useState } from "react";
import { Schema } from "effect";

import { Badge } from "@os-playground/ui/components/badge";
import { Button } from "@os-playground/ui/components/button";
import { Card } from "@os-playground/ui/components/card";
import { NativeSelect, NativeSelectOption } from "@os-playground/ui/components/native-select";

import { changeLabel, EvalSetView, KIND_LABEL, RUNNER_LABEL, SOURCE_LABEL, type EvalCaseView, type EvalRunView } from "@/lib/evals";
import { paths } from "@/lib/paths";
import { json, read, send } from "@/lib/request";

import { EvalCaseForm } from "./EvalCaseForm";

/**
 * 앱 하나의 평가(7d-4). 평가 세트(케이스) → 판을 골라 돌리기 → 가장 최근 실행의 케이스마다의 결과(지난 실행과 견준 바뀜) → 지난 실행들이다.
 *
 * ⚠ 자동 판정은 도구로만 한다. 「보여야 할 것」은 답과 나란히 두고 사람이 읽는다.
 * ⚠ 실행기는 서버가 고른다. 재생 모드에는 실행기가 없어서 돌리기 단추 대신 까닭을 적는다. 시험 실행기면 모델 없이 도구만 부른다고 적는다.
 */
const Imported = Schema.Struct({ added: Schema.Number });

const time = (iso: string): string => new Date(iso).toLocaleString("ko-KR", { dateStyle: "medium", timeStyle: "short" });

function CaseRow({ appId, evalCase, onRemoved }: { readonly appId: string; readonly evalCase: EvalCaseView; readonly onRemoved: () => void })
{
    return (
        <li data-eval-case={evalCase.id} className="flex items-start gap-3 px-4 py-3">
            <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="flex flex-wrap items-center gap-2">
                    <Badge variant={evalCase.kind === "positive" ? "secondary" : "outline"}>{KIND_LABEL[evalCase.kind]}</Badge>
                    <span className="font-medium">{evalCase.prompt}</span>
                </span>
                <span className="text-[length:var(--ui-text-xs)] text-muted-foreground">
                    {SOURCE_LABEL[evalCase.source]}
                    {evalCase.expectTools.length === 0 ? "" : ` · 불러야 할 도구 ${evalCase.expectTools.join(", ")}`}
                    {evalCase.expectation === "" ? "" : ` · 보여야 할 것: ${evalCase.expectation}`}
                </span>
            </span>
            <Button variant="ghost" size="sm" onClick={() => void send(Schema.Unknown, paths.appEvalCaseApi(appId, evalCase.id), { method: "DELETE" }).then(onRemoved)}>빼기</Button>
        </li>
    );
}

function RunResults({ run, cases }: { readonly run: EvalRunView; readonly cases: ReadonlyArray<EvalCaseView> })
{
    return (
        <Card className="gap-3 px-4 py-4" data-slot="eval-run">
            <span className="flex flex-wrap items-center gap-2">
                <h3 className="font-medium">판 {run.versionLabel} · {time(run.startedAt)}</h3>
                <Badge variant="outline">{RUNNER_LABEL[run.runner]}</Badge>
                <span className="ml-auto text-[length:var(--ui-text-sm)]" data-slot="eval-summary">통과 {run.summary.passed} · 떨어짐 {run.summary.failed}</span>
            </span>
            <ul aria-label="케이스마다의 결과" className="flex flex-col divide-y rounded-lg border">
                {run.results.map((result) =>
                {
                    const evalCase = cases.find((row) => row.id === result.caseId);
                    const change = changeLabel(run.changes[result.caseId]);

                    return (
                        <li key={result.caseId} data-eval-result={result.passed ? "pass" : "fail"} className="flex flex-col gap-1 px-4 py-3">
                            <span className="flex flex-wrap items-center gap-2">
                                <Badge variant={result.passed ? "secondary" : "destructive"}>{result.passed ? "통과" : "떨어짐"}</Badge>
                                {change === undefined ? null : <Badge variant="outline">{change}</Badge>}
                                <span className="font-medium">{evalCase?.prompt ?? "지운 케이스"}</span>
                            </span>
                            {result.reasons.length === 0 ? null : <span className="text-[length:var(--ui-text-sm)] text-destructive">{result.reasons.join(" ")}</span>}
                            <span className="text-[length:var(--ui-text-xs)] text-muted-foreground">부른 도구 {result.outcome.toolsCalled.length === 0 ? "없음" : result.outcome.toolsCalled.join(", ")}</span>
                            {evalCase?.expectation === undefined || evalCase.expectation === "" ? null : <span className="text-[length:var(--ui-text-xs)] text-muted-foreground">보여야 할 것: {evalCase.expectation}</span>}
                            {result.outcome.answer === "" ? null : (
                                <details>
                                    <summary className="cursor-pointer text-[length:var(--ui-text-xs)] text-muted-foreground">답 보기</summary>
                                    <p className="whitespace-pre-wrap break-words text-[length:var(--ui-text-sm)]">{result.outcome.answer}</p>
                                </details>
                            )}
                        </li>
                    );
                })}
            </ul>
        </Card>
    );
}

export function Evals({ params }: { readonly params: Promise<{ appId: string }> })
{
    const { appId } = use(params);
    const [data, setData] = useState<EvalSetView | null | undefined>(undefined);
    const [versionId, setVersionId] = useState("");
    const [note, setNote] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);

    const load = useCallback((): void =>
    {
        void read(EvalSetView, paths.appEvalsApi(appId)).then((found) =>
        {
            setData(found ?? null);
            setVersionId((current) => (current !== "" ? current : found?.versions[0]?.id ?? ""));
        });
    }, [appId]);

    useEffect(load, [load]);

    if (data === undefined)
    {
        return null;
    }

    if (data === null)
    {
        return <p role="alert" className="text-destructive">평가를 읽지 못했어요. 새로 고쳐 주세요.</p>;
    }

    const importCases = (): void =>
    {
        setNote(null);
        void send(Imported, paths.appEvalImportApi(appId), { method: "POST" }).then((sent) =>
        {
            setNote(sent.ok ? (sent.value.added === 0 ? "가져올 새 케이스가 없어요." : `제출의 테스트 케이스 ${sent.value.added}개를 담았어요.`) : sent.error);
            load();
        });
    };

    const run = (): void =>
    {
        setBusy(true);
        setNote(null);
        void send(Schema.Unknown, paths.appEvalRunsApi(appId), json("POST", { versionId })).then((sent) =>
        {
            setBusy(false);
            setNote(sent.ok ? null : sent.error);
            load();
        });
    };

    const [latest, ...past] = data.runs;

    return (
        <div className="flex flex-col gap-4" data-slot="evals">
            <section aria-label="평가 세트" className="flex flex-col gap-3">
                <span className="flex items-center gap-2">
                    <h2 className="font-medium">평가 세트 · {data.cases.length}개</h2>
                    <Button className="ml-auto" variant="outline" size="sm" onClick={importCases}>제출의 테스트 케이스 가져오기</Button>
                </span>
                {data.cases.length === 0
                    ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">아직 담은 케이스가 없어요. 제출의 테스트 케이스를 가져오거나, 메시지 탭에서 대화를 담거나, 아래에 적어 주세요.</p>
                    : <ul aria-label="평가 케이스" className="flex flex-col divide-y rounded-lg border">{data.cases.map((evalCase) => <CaseRow key={evalCase.id} appId={appId} evalCase={evalCase} onRemoved={load} />)}</ul>}
                <EvalCaseForm appId={appId} onAdded={load} />
            </section>
            <section aria-label="돌리기" className="flex flex-col gap-3">
                <h2 className="font-medium">판에 돌리기</h2>
                {data.runner === null
                    ? <p className="text-[length:var(--ui-text-sm)] text-muted-foreground">평가는 실물 모드(KERNEL_MODE=real)에서 돌려요. 지금은 녹취를 재생하는 중이에요.</p>
                    : (
                        <div className="flex flex-wrap items-center gap-2">
                            <NativeSelect aria-label="판" value={versionId} onChange={(event) => setVersionId(event.target.value)}>
                                {data.versions.map((version) => <NativeSelectOption key={version.id} value={version.id}>판 {version.version}</NativeSelectOption>)}
                            </NativeSelect>
                            <Button disabled={busy || versionId === "" || data.cases.length === 0} onClick={run}>{busy ? "도는 중…" : "돌리기"}</Button>
                            <span className="text-[length:var(--ui-text-xs)] text-muted-foreground">{data.runner === "scripted" ? "시험 실행기: 모델 없이 불러야 할 도구만 불러요." : "케이스마다 모델을 불러요. 비용이 들어요."}</span>
                        </div>
                    )}
                {note === null ? null : <p role="status" className="text-[length:var(--ui-text-sm)]">{note}</p>}
            </section>
            {latest === undefined ? null : <RunResults run={latest} cases={data.cases} />}
            {past.length === 0
                ? null
                : (
                    <section aria-label="지난 실행" className="flex flex-col gap-2">
                        <h2 className="font-medium">지난 실행</h2>
                        <ul className="flex flex-col divide-y rounded-lg border text-[length:var(--ui-text-sm)]">
                            {past.map((row) => <li key={row.id} className="flex items-center gap-3 px-4 py-2"><span>판 {row.versionLabel}</span><span className="text-muted-foreground">{time(row.startedAt)} · {RUNNER_LABEL[row.runner]}</span><span className="ml-auto">통과 {row.summary.passed} · 떨어짐 {row.summary.failed}</span></li>)}
                        </ul>
                    </section>
                )}
        </div>
    );
}
