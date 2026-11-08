"use client";

import { use, useCallback, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Option, Schema } from "effect";

import { PendingText } from "@os-playground/blocks/pending";
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@os-playground/ui/components/breadcrumb";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@os-playground/ui/components/tabs";

import { ErrorText } from "@/components/screen/ErrorText";
import { TopBar } from "@/components/screen/ScreenFrame";
import { paths } from "@/lib/paths";
import { json, read } from "@/lib/request";
import { CheckView, DevBundleView, SUBMISSION_STATUS, VersionView } from "@/lib/store";
import { blankForm, draftKey, draftOf, findingsOf, findingsText, firstMissingStep, formFromDraft, mcpChecks, mcpReady, submitBody, type ReviewForm, type StepId } from "@/lib/submit-form";

import { McpPanel, MetadataPanel } from "./submit/DetailPanels";
import { FindingsPanel, type FindingFilter } from "./submit/FindingsPanel";
import { ReviewSheet } from "./submit/ReviewSheet";
import { AppHeading, SubmitToolbar } from "./submit/SubmitHeader";

/**
 * 판 하나를 내는 화면(7c-3). ChatGPT 의 플러그인 제출 화면처럼 머리(앱 · MCP 설정 · 심사 상태 · 게시)와 도구 줄 아래에 왼쪽은
 * 「메타데이터와 스킬」 · 「MCP」 탭, 오른쪽은 「발견한 것」이 서고, 리뷰 정보(성공 5 · 실패 3 · 보조 자료 · 리뷰 계정)는 시트에서 적는다.
 *
 * ⚠ 검사에 걸린 것이 있으면 심사 요청하기가 막힌다. 리뷰 정보가 덜 됐으면 누를 때 빠진 단계로 시트를 연다.
 * ⚠ 적은 리뷰 정보는 이 브라우저에 초안으로 남긴다(리뷰 계정은 빼고). 리뷰 계정은 봉인해 두고 심사자에게만 보인다.
 */
const Checks = Schema.Struct({ version: VersionView, checks: Schema.Array(CheckView) });

const Submitted = Schema.Struct({ id: Schema.String });

const Failure = Schema.Struct({ error: Schema.String, checks: Schema.optionalKey(Schema.Array(CheckView)) });

interface Loaded
{
    readonly version: VersionView;
    readonly checks: ReadonlyArray<CheckView>;
    readonly versions: ReadonlyArray<VersionView>;
    readonly published: boolean;
}

const storage = (): Storage | undefined =>
{
    try
    {
        return window.localStorage;
    }
    catch
    {
        return undefined;
    }
};

function Crumbs({ name }: { readonly name: ReactNode })
{
    return (
        <Breadcrumb>
            <BreadcrumbList>
                <BreadcrumbItem><BreadcrumbLink render={<Link href={paths.apps()} />}>내 앱</BreadcrumbLink></BreadcrumbItem>
                <BreadcrumbSeparator />
                <BreadcrumbItem><BreadcrumbPage>{name}</BreadcrumbPage></BreadcrumbItem>
            </BreadcrumbList>
        </Breadcrumb>
    );
}

/** 값이 오기 전의 얼굴. 머리 줄과 앱의 얼굴 자리만 막대로 선다 */
export function SubmitPending()
{
    return (
        <div className="flex h-full min-h-0 flex-col" aria-busy>
            <TopBar title={<Crumbs name={<PendingText length={6} />} />} />
            <AppHeading name="…" description={undefined} statuses={[]} />
        </div>
    );
}

export function SubmitScreen({ params }: { readonly params: Promise<{ id: string }> })
{
    const { id } = use(params);
    const router = useRouter();
    const [state, setState] = useState<Loaded | undefined | null>(null);
    const [checking, setChecking] = useState(false);
    const [form, setForm] = useState<ReviewForm>(blankForm);
    const [sheet, setSheet] = useState(false);
    const [step, setStep] = useState<StepId>("positive");
    const [saved, setSaved] = useState(false);
    const [filter, setFilter] = useState<FindingFilter>("all");
    const [copied, setCopied] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() =>
    {
        void Promise.all([read(Checks, paths.devVersionChecksApi(id)), read(Schema.Array(DevBundleView), paths.devAppsApi())]).then(([found, bundles]) =>
        {
            if (found === undefined)
            {
                setState(undefined);

                return;
            }

            const row = bundles?.find((entry) => entry.bundle.id === found.version.bundleId);

            setState({ ...found, versions: row?.versions ?? [found.version], published: row?.listing?.versionId === found.version.id });
        });
        setForm(formFromDraft(storage()?.getItem(draftKey(id)) ?? null));
    }, [id]);

    const recheck = useCallback((): void =>
    {
        setChecking(true);
        void read(Checks, paths.devVersionChecksApi(id)).then((found) =>
        {
            setChecking(false);

            if (found !== undefined)
            {
                setState((current) => (current === null || current === undefined ? current : { ...current, checks: found.checks }));
            }
        });
    }, [id]);

    const edit = (next: ReviewForm): void =>
    {
        setForm(next);
        setSaved(false);
    };

    const save = (): void =>
    {
        try
        {
            storage()?.setItem(draftKey(id), draftOf(form));
            setSaved(true);
        }
        catch
        {
            setError("이 브라우저에 저장하지 못했어요. 창을 닫기 전에 심사를 요청해 주세요.");
        }
    };

    const clearDraft = (): void =>
    {
        try
        {
            storage()?.removeItem(draftKey(id));
        }
        catch
        {
            // 지우지 못해도 화면의 양식은 비운다
        }

        setForm(blankForm());
    };

    const openReview = (at?: StepId): void =>
    {
        setStep(at ?? firstMissingStep(form) ?? "positive");
        setSaved(false);
        setSheet(true);
    };

    if (state === null)
    {
        return <SubmitPending />;
    }

    if (state === undefined)
    {
        return (
            <div className="flex h-full min-h-0 flex-col">
                <TopBar title={<Crumbs name="버전" />} />
                <div className="px-6 py-6"><ErrorText>버전을 찾지 못했어요.</ErrorText></div>
            </div>
        );
    }

    const { version, checks } = state;
    const findings = findingsOf(checks, form);
    const missing = firstMissingStep(form);
    const checksPass = checks.every((entry) => entry.ok);

    const submit = (): void =>
    {
        if (missing !== undefined)
        {
            openReview(missing);

            return;
        }

        setBusy(true);
        setError(null);
        void fetch(paths.devVersionSubmitApi(id), json("POST", submitBody(form)))
            .then(async (response) =>
            {
                const body: unknown = await response.json().catch(() => null);

                setBusy(false);

                if (response.ok)
                {
                    const done = Schema.decodeUnknownOption(Submitted)(body);

                    clearDraft();
                    router.push(Option.isSome(done) ? paths.submission(done.value.id) : paths.apps());

                    return;
                }

                const failure = Schema.decodeUnknownOption(Failure)(body);

                setError(Option.isSome(failure) ? failure.value.error : "심사를 요청하지 못했어요. 다시 해 주세요.");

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

    const copy = (): void =>
    {
        void navigator.clipboard?.writeText(findingsText(findings)).then(() => setCopied(true)).catch(() => undefined);
    };

    const ready = mcpReady(checks);
    const statuses = [
        { label: "MCP 설정", value: ready ? "설정 완료" : "설정이 덜 됐어요", tone: ready ? "success" : "warning" },
        { label: "심사 상태", value: version.submission === undefined ? "제출 전" : SUBMISSION_STATUS[version.submission.status].label, tone: version.submission === undefined ? "neutral" : SUBMISSION_STATUS[version.submission.status].tone },
        { label: "게시", value: state.published ? "게시됨" : "게시 전", tone: state.published ? "success" : "neutral" },
    ] as const;

    return (
        <div className="flex h-full min-h-0 flex-col">
            <TopBar title={<Crumbs name={version.read.displayName} />} />
            <div className="min-h-0 flex-1 overflow-y-auto">
                <AppHeading name={version.read.displayName} description={version.read.description} statuses={statuses} />
                <Tabs defaultValue="metadata" className="gap-0">
                    <TabsList variant="line" className="mx-6 mt-4 mb-1 gap-4">
                        <TabsTrigger value="metadata" className="flex-none px-0 text-[length:var(--ui-text-sm)]">메타데이터와 스킬</TabsTrigger>
                        <TabsTrigger value="mcp" className="flex-none px-0 text-[length:var(--ui-text-sm)]">
                            MCP
                            {ready ? null : <span aria-label="고칠 것이 있어요" className="size-1.5 rounded-full bg-warning" />}
                        </TabsTrigger>
                    </TabsList>
                    <SubmitToolbar
                        version={version}
                        versions={state.versions}
                        reviewMissing={missing !== undefined}
                        canSubmit={checksPass}
                        busy={busy}
                        onRecheck={recheck}
                        onClearDraft={clearDraft}
                        onOpenReview={() => openReview()}
                        onSubmit={submit}
                    />
                    {error === null ? null : <div className="px-6 pt-4"><ErrorText size="sm">{error}</ErrorText></div>}
                    <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(20rem,32%)]">
                        <div className="min-w-0">
                            <TabsContent value="metadata"><MetadataPanel read={version.read} /></TabsContent>
                            <TabsContent value="mcp"><McpPanel read={version.read} checks={mcpChecks(checks)} onRecheck={recheck} checking={checking} /></TabsContent>
                        </div>
                        <FindingsPanel findings={findings} checking={checking} filter={filter} onFilter={setFilter} onCopy={copy} copied={copied} onOpenReview={() => openReview()} />
                    </div>
                </Tabs>
            </div>
            <ReviewSheet open={sheet} onOpenChange={setSheet} form={form} onChange={edit} step={step} onStep={setStep} onSave={save} saved={saved} />
        </div>
    );
}
