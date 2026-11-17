import { CHECK_NAMES, type AccountView, type BundleReadView, type CheckView, type PublicationView } from "./store";

/**
 * 제출 화면(7c-3)의 순수 규칙. ChatGPT 의 제출처럼 리뷰 정보 시트의 다섯 단계(나라와 번역 · 리뷰 계정 · 성공 케이스 · 실패 케이스 · 보조 자료)가
 * 채워졌는지, 검사와 리뷰 정보에서 「발견한 것」을 짓는 법을 둔다.
 *
 * ⚠ 케이스 · 나라 · 번역은 패키지(ZIP)가 정하고 화면에서 고치지 않는다. 릴리스 노트 · 데모 영상도 ZIP 에 적혀 있으면 그 값이 이기고, 비었을 때만 화면에서 적어
 *    리뷰 초안으로 저장한다. 판정의 기준은 커널의 `reviewInfoOf` 와 같고, 여기서 통과해도 커널이 다시 판정한다.
 * ⚠ 리뷰 계정은 커널이 봉인해 초안에 둔다. 비밀번호는 화면에 다시 오지 않고 저장됐는지(`hasPassword`)만 오며, 비워 저장하면 앞서 봉인한 것을 둔다.
 */
export type ReviewCase = NonNullable<BundleReadView["review"]>["positive"][number];

/** 리뷰 계정의 입력. 비밀번호는 새로 적을 때만 차고, 저장된 것이 있는지는 `hasPassword` 가 말한다 */
export interface AccountForm
{
    readonly method: "password" | "email";
    readonly loginUrl: string;
    readonly tenant: string;
    readonly username: string;
    readonly password: string;
    readonly steps: string;
    readonly invited: boolean;
    readonly hasPassword: boolean;
}

export interface ReviewForm
{
    readonly videoUrl: string;
    readonly releaseNotes: string;
    readonly account: AccountForm;
    /** 저장한 계정의 봉인을 풀지 못했다. 다시 적으면 거둔다 */
    readonly accountUnreadable: boolean;
}

export const blankAccount = (): AccountForm => ({ method: "password", loginUrl: "", tenant: "", username: "", password: "", steps: "", invited: false, hasPassword: false });

/** 저장한 초안의 리뷰 계정을 입력으로 */
export const accountFormOf = (view: AccountView | undefined): AccountForm =>
    view === undefined
        ? blankAccount()
        : { ...blankAccount(), method: view.method, loginUrl: view.loginUrl ?? "", tenant: view.tenant ?? "", username: view.username ?? "", steps: view.steps ?? "", invited: view.invited === true, hasPassword: view.hasPassword };

/** 리뷰 계정에 빠진 칸. 커널의 `accountMissing` 과 같은 기준이다 */
export const accountProblem = (account: AccountForm): string | undefined =>
{
    if (account.method === "email")
    {
        return account.invited ? undefined : "심사용 메일을 데모 워크스페이스에 초대한 뒤 체크해 주세요.";
    }

    if (account.loginUrl.trim() !== "" && !account.loginUrl.trim().startsWith("https://"))
    {
        return "로그인 주소는 https:// 로 시작해 주세요.";
    }

    const missing = [account.loginUrl.trim() === "" ? "로그인 주소" : undefined, account.username.trim() === "" ? "아이디" : undefined, account.password === "" && !account.hasPassword ? "비밀번호" : undefined]
        .filter((name): name is string => name !== undefined);

    return missing.length === 0 ? undefined : `빈 칸이 있어요: ${missing.join(" · ")}`;
};

/** 패키지가 정한 리뷰 · 게시의 칸. 이 칸이 생기기 전에 업로드한 버전이면 비어 있다 */
export interface Packaged
{
    readonly positive: ReadonlyArray<ReviewCase>;
    readonly negative: ReadonlyArray<ReviewCase>;
    readonly publication: PublicationView;
}

export const POSITIVE_CASES = 5;

export const NEGATIVE_CASES = 3;

export const blankForm = (): ReviewForm => ({ videoUrl: "", releaseNotes: "", account: blankAccount(), accountUnreadable: false });

export const packagedOf = (read: Pick<BundleReadView, "review" | "publication">): Packaged => ({
    positive: read.review?.positive ?? [],
    negative: read.review?.negative ?? [],
    publication: read.publication ?? { countries: [], translations: {} },
});

export type StepId = "countries" | "account" | "positive" | "negative" | "supporting";

export const REVIEW_STEPS: ReadonlyArray<{ readonly id: StepId; readonly label: string }> = [
    { id: "countries", label: "나라와 번역" },
    { id: "account", label: "리뷰 계정" },
    { id: "positive", label: "성공 케이스" },
    { id: "negative", label: "실패 케이스" },
    { id: "supporting", label: "보조 자료" },
];

const blank = (value: string | undefined): boolean => value === undefined || value.trim() === "";

/** 케이스 하나에 빠진 칸. 성공은 말 · 호출될 도구 · 기대 결과, 실패는 시나리오 · 말이다 */
export const caseMissing = (entry: ReviewCase, kind: "positive" | "negative"): string | undefined =>
{
    if (kind === "negative")
    {
        return blank(entry.description) ? "시나리오" : blank(entry.prompt) ? "프롬프트" : undefined;
    }

    return blank(entry.prompt) ? "프롬프트" : blank(entry.tool) ? "호출될 도구" : blank(entry.expected) ? "기대 결과" : undefined;
};

/** 낼 릴리스 노트 · 데모 영상. ZIP 에 적혀 있으면 그 값이고 화면에서 고치지 않는다 */
export const supportingOf = (packaged: Packaged, form: ReviewForm) => ({
    releaseNotes: packaged.publication.releaseNotes ?? form.releaseNotes,
    videoUrl: packaged.publication.demoRecordingUrl ?? form.videoUrl,
    releaseNotesFromZip: packaged.publication.releaseNotes !== undefined,
    videoFromZip: packaged.publication.demoRecordingUrl !== undefined,
});

/** 데모 영상의 문제. 없으면 비었거나 https 가 아니다 */
export const videoProblem = (url: string): string | undefined =>
    url.trim() === "" ? "데모 영상 주소를 적어 주세요." : url.trim().startsWith("https://") ? undefined : "영상 주소는 https:// 로 시작해야 해요.";

/** 단계에 빠진 것이 있는가. 나라와 번역은 패키지가 정하고 비어도 된다(나라 제한 없음) */
export const stepMissing = (packaged: Packaged, form: ReviewForm, step: StepId): boolean =>
{
    switch (step)
    {
        case "countries":
            return false;
        case "account":
            return form.accountUnreadable || accountProblem(form.account) !== undefined;
        case "positive":
            return packaged.positive.length !== POSITIVE_CASES || packaged.positive.some((entry) => caseMissing(entry, "positive") !== undefined);
        case "negative":
            return packaged.negative.length !== NEGATIVE_CASES || packaged.negative.some((entry) => caseMissing(entry, "negative") !== undefined);
        case "supporting":
        {
            const supporting = supportingOf(packaged, form);

            return supporting.releaseNotes.trim() === "" || videoProblem(supporting.videoUrl) !== undefined;
        }
    }
};

/** 처음으로 빠진 것이 있는 단계. 다 채웠으면 없다 */
export const firstMissingStep = (packaged: Packaged, form: ReviewForm): StepId | undefined => REVIEW_STEPS.find((step) => stepMissing(packaged, form, step.id))?.id;

/** 리뷰 초안 창구(`PUT …/review-draft`)에 담을 본문. ZIP 이 정한 칸은 담지 않는다 */
export const draftBody = (packaged: Packaged, form: ReviewForm) =>
{
    const supporting = supportingOf(packaged, form);

    const account = form.account;

    return {
        ...(supporting.releaseNotesFromZip ? {} : { releaseNotes: form.releaseNotes.trim() }),
        ...(supporting.videoFromZip ? {} : { videoUrl: form.videoUrl.trim() }),
        account: account.method === "email"
            ? { method: "email", invited: account.invited }
            : { method: "password", loginUrl: account.loginUrl, tenant: account.tenant, username: account.username, steps: account.steps, ...(account.password === "" ? {} : { password: account.password }) },
    };
};


export type FindingGroup = "metadata" | "skills" | "mcp" | "review";

export interface Finding
{
    readonly group: FindingGroup;
    /** 검사나 리뷰 정보의 단계에서 온 것이면 그 이름 */
    readonly check?: string;
    readonly text: string;
    /** 참이면 고치기 전에는 내지 못한다 */
    readonly blocking: boolean;
}

export const FINDING_GROUPS: ReadonlyArray<{ readonly id: FindingGroup; readonly label: string }> = [
    { id: "metadata", label: "메타데이터" },
    { id: "skills", label: "스킬" },
    { id: "mcp", label: "MCP" },
    { id: "review", label: "리뷰 정보" },
];

const MCP_CHECKS: ReadonlyArray<string> = ["connector", "domain", "reachable", "annotations"];

const groupOf = (check: string): FindingGroup => (MCP_CHECKS.includes(check) ? "mcp" : check === "skills" ? "skills" : "metadata");

/** MCP 설정(커넥터 등록 · 도메인 확인 · 주소 · 도구 주석)이 모두 지났는가 */
export const mcpReady = (checks: ReadonlyArray<CheckView>): boolean => checks.filter((entry) => MCP_CHECKS.includes(entry.name)).every((entry) => entry.ok);


const STEP_FINDING: Readonly<Record<StepId, string>> = {
    countries: "나라와 번역을 확인해 주세요.",
    account: "리뷰 계정을 적어 주세요.",
    positive: "패키지 ZIP의 성공 케이스 5개에 프롬프트 · 호출될 도구 · 기대 결과를 모두 적어 새 버전으로 업로드해 주세요.",
    negative: "패키지 ZIP의 실패 케이스 3개에 시나리오와 프롬프트를 적어 새 버전으로 업로드해 주세요.",
    supporting: "릴리스 노트와 데모 영상 주소가 있어야 해요.",
};

/** 발견한 것. 걸린 검사와 빠진 것이 있는 리뷰 정보의 단계는 모두 막는 것이다 */
export const findingsOf = (checks: ReadonlyArray<CheckView>, packaged: Packaged, form: ReviewForm): ReadonlyArray<Finding> =>
{
    const failed: ReadonlyArray<Finding> = checks
        .filter((entry) => !entry.ok)
        .map((entry) =>
        {
            const name = CHECK_NAMES[entry.name] ?? entry.name;

            return { group: groupOf(entry.name), check: entry.name, text: entry.detail === undefined ? `${name} 검사에 걸렸어요.` : `${name}: ${entry.detail}`, blocking: true };
        });
    const review: ReadonlyArray<Finding> = REVIEW_STEPS
        .filter((step) => stepMissing(packaged, form, step.id))
        .map((step) => ({ group: "review", check: step.id, text: STEP_FINDING[step.id], blocking: true }));

    return [...failed, ...review];
};

/** 「발견한 것 복사」의 텍스트. 무리마다 한 줄씩 */
export const findingsText = (findings: ReadonlyArray<Finding>): string =>
    FINDING_GROUPS
        .map((group) => ({ group, rows: findings.filter((entry) => entry.group === group.id) }))
        .filter((entry) => entry.rows.length > 0)
        .map((entry) => [`[${entry.group.label}]`, ...entry.rows.map((row) => `- ${row.blocking ? "(막음) " : ""}${row.text}`)].join("\n"))
        .join("\n\n");

/** 삭제할 수 있는 버전인가: 그 앱의 최신 버전이고 아직 내지 않았다 */
export const deletable = (versionId: string, versions: ReadonlyArray<{ readonly id: string; readonly submission?: unknown }>): boolean =>
    versions[0]?.id === versionId && versions[0].submission === undefined;

/** 스킬 하나의 검사 상태. 스킬 검사가 걸린 파일(`paths`)에 그 스킬의 경로가 있으면 고칠 것이다 */
export const skillStatus = (path: string, checks: ReadonlyArray<CheckView>): { readonly label: string; readonly ok: boolean } =>
{
    const skills = checks.find((entry) => entry.name === "skills");
    const flagged = skills !== undefined && !skills.ok && (skills.paths ?? []).includes(path);

    return flagged ? { label: "고칠 것", ok: false } : { label: "통과", ok: true };
};

/** 한 무리의 발견한 것이 몇 개인가(메타데이터 제목 옆의 배지) */
export const groupCount = (findings: ReadonlyArray<Finding>, group: FindingGroup): number => findings.filter((entry) => entry.group === group).length;
