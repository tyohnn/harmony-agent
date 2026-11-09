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
import { availabilityOf, type Availability } from "@/lib/mcp-tab";
import { paths } from "@/lib/paths";
import { json, read, send } from "@/lib/request";
import { CheckView, DevBundleView, ReviewDraftView, SUBMISSION_STATUS, VersionView } from "@/lib/store";
import { accountFormOf, blankForm, deletable, draftBody, findingsOf, findingsText, firstMissingStep, groupCount, mcpReady, packagedOf, type ReviewForm, type StepId } from "@/lib/submit-form";

import { MetadataPanel } from "./submit/DetailPanels";
import { FindingsPanel, type FindingFilter } from "./submit/FindingsPanel";
import { McpTab } from "./submit/McpTab";
import { ReviewSheet } from "./submit/ReviewSheet";
import { AppHeading, SubmitToolbar } from "./submit/SubmitHeader";

/**
 * 판 하나를 내는 화면(7c-3). ChatGPT 의 플러그인 제출 화면처럼 머리(앱 · MCP 설정 · 심사 상태 · 게시)와 도구 줄 아래에 왼쪽은
 * 「메타데이터와 스킬」 · 「MCP」 탭, 오른쪽은 「발견한 것」이 서고, 리뷰 정보(나라와 번역 · 성공 5 · 실패 3 · 보조 자료)는 시트에서 본다.
 *
 * ⚠ 검사에 걸린 것이 있으면 심사 요청하기가 막힌다. 리뷰 정보가 덜 됐으면 누를 때 빠진 단계로 시트를 연다.
 * ⚠ 케이스 · 나라 · 번역은 묶음 ZIP 이 정한다. ZIP 이 비운 릴리스 노트 · 데모 영상만 리뷰 초안으로 서버에 저장하고, 낼 때 먼저 저장한다.
 * ⚠ 리뷰 계정은 저장하지 않고 낼 때만 보낸다. 봉인해 두고 심사자에게만 보인다.
 * ⚠ 초안 지우기는 그 앱의 최신 판이고 아직 내지 않았을 때만 선다. 써 보기로 설치한 조직의 설치도 함께 걷힌다.
 */
const Checks = Schema.Struct({ version: VersionView, checks: Schema.Array(CheckView) });

const Submitted = Schema.Struct({ id: Schema.String });

const Failure = Schema.Struct({ error: Schema.String, checks: Schema.optionalKey(Schema.Array(CheckView)) });

interface Loaded
{
    readonly version: VersionView;
    readonly checks: ReadonlyArray<CheckView>;
    readonly versions: ReadonlyArray<VersionView>;
    /** 스토어의 목록이 이 판을 가리키는가와 보일 도구 */
    readonly availability: Availability;
}

const Saved = Schema.Struct({ versionId: Schema.String });

const Deleted = Schema.Struct({ uninstalled: Schema.Number });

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
    const [step, setStep] = useState<StepId>("countries");
    const [saving, setSaving] = useState(false);
    const [note, setNote] = useState<string | null>(null);
    const [reviewEmail, setReviewEmail] = useState<string | undefined>(undefined);
    const [filter, setFilter] = useState<FindingFilter>("all");
    const [tab, setTab] = useState("metadata");

    // MCP 탭의 「연결하기」는 인가 서버를 지나 `?tab=mcp` 로 돌아온다. 돌아오면 MCP 탭을 연다
    useEffect(() =>
    {
        if (new URLSearchParams(window.location.search).get("tab") === "mcp")
        {
            setTab("mcp");
        }
    }, []);
    const [copied, setCopied] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() =>
    {
        void Promise.all([read(Checks, paths.devVersionChecksApi(id)), read(Schema.Array(DevBundleView), paths.devAppsApi()), read(ReviewDraftView, paths.devVersionReviewDraftApi(id))]).then(([found, bundles, drafted]) =>
        {
            setForm({ ...blankForm(), videoUrl: drafted?.draft?.videoUrl ?? "", releaseNotes: drafted?.draft?.releaseNotes ?? "", account: accountFormOf(drafted?.draft?.account), accountUnreadable: drafted?.draft?.accountUnreadable === true });
            setReviewEmail(drafted?.reviewEmail);

            if (found === undefined)
            {
                setState(undefined);

                return;
            }

            const row = bundles?.find((entry) => entry.bundle.id === found.version.bundleId);

            setState({ ...found, versions: row?.versions ?? [found.version], availability: availabilityOf(found.version.id, row?.listing) });
        });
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
        setNote(null);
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
    const packaged = packagedOf(version.read);
    const findings = findingsOf(checks, packaged, form);
    const missing = firstMissingStep(packaged, form);
    const checksPass = checks.every((entry) => entry.ok);

    const openReview = (at?: StepId): void =>
    {
        setStep(at ?? missing ?? "countries");
        setNote(null);
        setSheet(true);
    };

    /** 리뷰 초안을 서버에 저장한다. ZIP 이 정한 칸은 싣지 않는다 */
    const save = async (): Promise<boolean> =>
    {
        setSaving(true);

        const sent = await send(Saved, paths.devVersionReviewDraftApi(id), json("PUT", draftBody(packaged, form)));

        setSaving(false);
        setNote(sent.ok ? "저장했어요" : sent.error);

        return sent.ok;
    };

    const remove = (): void =>
    {
        setBusy(true);
        setError(null);
        void send(Deleted, paths.devVersionApi(id), { method: "DELETE" }).then((sent) =>
        {
            setBusy(false);

            if (!sent.ok)
            {
                setError(sent.error);

                return;
            }

            const previous = state.versions.find((entry) => entry.id !== id);

            router.push(previous === undefined ? paths.apps() : previous.submission === undefined ? paths.submitVersion(previous.id) : paths.submission(previous.submission.id));
        });
    };

    const submit = (): void =>
    {
        if (missing !== undefined)
        {
            openReview(missing);

            return;
        }

        setBusy(true);
        setError(null);
        void save()
            .then(async (stored) =>
            {
                if (!stored)
                {
                    setBusy(false);
                    setError("리뷰 정보를 저장하지 못했어요. 잠시 뒤 다시 저장해 주세요.");

                    return;
                }

                const response = await fetch(paths.devVersionSubmitApi(id), json("POST", {}));
                const body: unknown = await response.json().catch(() => null);

                setBusy(false);

                if (response.ok)
                {
                    const done = Schema.decodeUnknownOption(Submitted)(body);

                    router.push(Option.isSome(done) ? paths.submission(done.value.id) : paths.apps());

                    return;
                }

                const failure = Schema.decodeUnknownOption(Failure)(body);

                setError(Option.isSome(failure) ? failure.value.error : "심사를 요청하지 못했어요. 잠시 뒤 다시 요청해 주세요.");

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
        { label: "게시", value: state.availability.published ? "게시됨" : "게시 전", tone: state.availability.published ? "success" : "neutral" },
    ] as const;

    return (
        <div className="flex h-full min-h-0 flex-col">
            <TopBar title={<Crumbs name={version.read.displayName} />} />
            <div className="min-h-0 flex-1 overflow-y-auto">
                <AppHeading name={version.read.displayName} description={version.read.description} statuses={statuses} />
                <Tabs value={tab} onValueChange={(value) => setTab(String(value))} className="gap-0">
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
                        deletable={deletable(version.id, state.versions)}
                        onDelete={remove}
                        onOpenReview={() => openReview()}
                        onSubmit={submit}
                    />
                    {error === null ? null : <div className="px-6 pt-4"><ErrorText size="sm">{error}</ErrorText></div>}
                    <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(20rem,32%)]">
                        <div className="min-w-0">
                            <TabsContent value="metadata"><MetadataPanel read={version.read} metadataFindings={groupCount(findings, "metadata")} checks={checks} /></TabsContent>
                            <TabsContent value="mcp"><McpTab version={version} availability={state.availability} onChanged={recheck} /></TabsContent>
                        </div>
                        <FindingsPanel findings={findings} checking={checking} filter={filter} onFilter={setFilter} onCopy={copy} copied={copied} onOpenReview={() => openReview()} />
                    </div>
                </Tabs>
            </div>
            <ReviewSheet open={sheet} onOpenChange={setSheet} packaged={packaged} form={form} onChange={edit} step={step} onStep={setStep} onSave={() => void save()} saving={saving} note={note} reviewEmail={reviewEmail} />
        </div>
    );
}
