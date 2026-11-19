import { hasPackages, memoryOf, PACKAGE_MANAGERS, repositoryLabel, type AppCredentialAccess, type Hosting, type CloudConfig, type ComputerSpec, type EnvironmentDraft, type EnvironmentIssue, type PackageManager, type Packages, type SpecPart } from "@os-playground/agents";
import { Option, Schema } from "effect";

import { metadataIssueText, metadataOf, type MetadataRow } from "./environmentsMetadata";
import { envRowsOf, networkRowsOf, secretIssueText, secretsOf, type EnvVarRow, type NetworkSecretRow } from "./environmentsSecrets";

/**
 * 환경 화면에 서는 글의 모양과 양식의 값. 고칠 곳의 문구, 네트워크 · 패키지 · 컴퓨터의 한 줄 요약, 양식의 값과 초안을 오가는 함수.
 *
 * ⚠ 고칠 곳(`EnvironmentIssue`)은 도메인이 `kind` 로만 돌려준다. 문구는 이 파일 한 곳에 둔다.
 * ⚠ 양식은 허용 호스트와 패키지를 글로 받는다(한 줄에 하나, 쉼표도 된다). 초안으로 옮길 때 나누고, 빈 목록의 패키지 관리자는 뺀다.
 * ⚠ 세션 사이드 패널의 환경 줄(`sessionEnvironmentOf` · `bootedLabel`)도 여기서 읽는다. 배포된 에이전트의 세션은 연 때 컴퓨터를 띄운 설정의 지문을 든다.
 */

/** 세션 요약의 환경. 배포된 에이전트의 세션이면 연 때 컴퓨터가 실행된 설정의 지문 · 띄운 때와 그 배포된 에이전트의 컴퓨터가 지금도 그 설정인지가 붙는다 */
export const SessionEnvironment = Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    computer: Schema.optionalKey(Schema.Struct({ spec: Schema.String, bootedAt: Schema.String, current: Schema.Boolean })),
});

export type SessionEnvironment = typeof SessionEnvironment.Type;

const decodeSessionEnvironment = Schema.decodeUnknownOption(SessionEnvironment);

/** 세션 요약(`GET /api/sessions/[id]`)의 환경. 없거나 모양이 틀리면 `undefined` 다 */
export const sessionEnvironmentOf = (summary: unknown): SessionEnvironment | undefined =>
{
    const decoded = typeof summary === "object" && summary !== null && "environment" in summary ? decodeSessionEnvironment(summary.environment) : Option.none();

    return Option.isSome(decoded) ? decoded.value : undefined;
};

/** 「11월 5일 오전 9:02에 띄운 설정」. 배포된 에이전트 카드의 컴퓨터 줄과 같은 말이다. 시간대를 주지 않으면 이 창의 시간대다 */
export const bootedLabel = (bootedAt: string, timeZone?: string): string =>
    `${new Intl.DateTimeFormat("ko-KR", { month: "long", day: "numeric", hour: "numeric", minute: "2-digit", ...(timeZone === undefined ? {} : { timeZone }) }).format(new Date(bootedAt))}에 띄운 설정`; // ux-writing: 「띄운」은 컴퓨터를 켠 때를 말한다

const ISSUES: Readonly<Record<EnvironmentIssue["kind"], string>> = {
    empty_name: "이름을 적어 주세요.",
    name_too_long: "이름은 256자까지 적을 수 있어요.",
    description_too_long: "설명은 1024자까지 적을 수 있어요.",
    packages_need_package_managers: "패키지를 설치하려면 네트워크에서 패키지 관리자를 허용해 주세요.",
    empty_package: "빈 패키지 이름을 삭제해 주세요.",
    invalid_host: "api.example.com이나 *.example.com처럼 호스트만 적어 주세요.",
    duplicate_host: "같은 호스트를 두 번 적었어요.",
    invalid_vcpus: "vCPU를 1, 2, 4, 6, 8 가운데서 선택해 주세요.",
    invalid_app_id: "앱을 다시 선택해 주세요.",
    duplicate_app: "같은 앱을 두 번 선택했어요.",
    invalid_repository: "저장소를 다시 선택해 주세요.",
    hosting_locked: "호스팅은 만든 뒤에 바꿀 수 없어요.",
    empty_metadata_key: metadataIssueText("empty_metadata_key"),
    invalid_metadata_key: metadataIssueText("invalid_metadata_key"),
    duplicate_metadata_key: metadataIssueText("duplicate_metadata_key"),
    metadata_value_too_long: metadataIssueText("metadata_value_too_long"),
    too_many_metadata: metadataIssueText("too_many_metadata"),
    invalid_env_name: secretIssueText("invalid_env_name"),
    reserved_env_name: secretIssueText("reserved_env_name"),
    duplicate_env_name: secretIssueText("duplicate_env_name"),
    invalid_secret_host: secretIssueText("invalid_secret_host"),
    duplicate_secret_host: secretIssueText("duplicate_secret_host"),
    invalid_secret_header: secretIssueText("invalid_secret_header"),
    missing_secret_value: secretIssueText("missing_secret_value"),
    secret_value_too_long: secretIssueText("secret_value_too_long"),
    too_many_secrets: secretIssueText("too_many_secrets"),
};

/** 브랜치가 틀렸을 때만 브랜치를 말한다. 저장소 칸(owner · name)은 선택 칸이라 다시 선택하라고 한다 */
const BRANCH_ISSUE = "브랜치 이름을 확인해 주세요. 예: main, release/1.0";

export const issueText = (issue: EnvironmentIssue): string => (issue.kind === "invalid_repository" && issue.at === "computer.repository.branch" ? BRANCH_ISSUE : ISSUES[issue.kind]);

/** 고칠 곳 가운데 이 자리(`config.networking` 처럼 앞부분)의 문구. 겹치는 문구는 한 번만 준다 */
export const issuesAt = (issues: ReadonlyArray<EnvironmentIssue>, prefix: string): ReadonlyArray<string> =>
    [...new Set(issues.filter((issue) => issue.at === prefix || issue.at.startsWith(`${prefix}.`)).map(issueText))];

/**
 * 목록 칸(허용 호스트 · 패키지)에서 항목 하나에 걸린 고칠 곳. `prefix` 는 칸의 자리(`config.networking.allowed_hosts`)이고 `items` 는 적은 차례의
 * 항목이다. 문구 앞에 걸린 항목을 「」로 붙여 어느 줄인지 보인다.
 */
export const itemIssues = (issues: ReadonlyArray<EnvironmentIssue>, prefix: string, items: ReadonlyArray<string>): ReadonlyArray<string> =>
    issues.flatMap((issue) =>
    {
        const index = issue.at.startsWith(`${prefix}.`) ? Number(issue.at.slice(prefix.length + 1)) : Number.NaN;
        const item = Number.isInteger(index) ? items[index] : undefined;

        return item === undefined ? [] : [`「${item}」 ${issueText(issue)}`];
    });

/** 줄바꿈이나 쉼표로 나눠 적은 목록. 빈 줄은 뺀다 */
export const parseList = (text: string): ReadonlyArray<string> => text.split(/[\n,]/).map((item) => item.trim()).filter((item) => item !== "");

/** 「제한 · 호스트 2개」 · 「제한 · 허용한 곳 없음」 · 「제한 없음」 */
export const networkLabel = (config: CloudConfig): string =>
{
    if (config.networking.type === "unrestricted")
    {
        return "제한 없음";
    }

    const hosts = config.networking.allowed_hosts?.length ?? 0;
    const extras = [
        ...(hosts === 0 ? [] : [`호스트 ${hosts}개`]),
        ...(config.networking.allow_package_managers === true ? ["패키지 관리자"] : []),
        ...(config.networking.allow_mcp_servers === true ? ["MCP 서버"] : []), // ux-writing: 에이전트 구성의 「MCP 서버」와 같은 이름이다
    ];

    return extras.length === 0 ? "제한 · 허용한 곳 없음" : `제한 · ${extras.join(" · ")}`;
};

/** 「pip 3 · npm 1」 · 「없음」 */
export const packagesLabel = (packages: Packages | undefined): string =>
    hasPackages(packages)
        ? PACKAGE_MANAGERS.flatMap((manager) => ((packages?.[manager] ?? []).length === 0 ? [] : [`${manager} ${packages?.[manager]?.length ?? 0}`])).join(" · ")
        : "없음";

/** 「모든 앱」 · 「선택한 앱 2개」 · 「쓰지 않음」 */
export const vaultLabel = (access: AppCredentialAccess): string =>
{
    if (access.type === "all")
    {
        return "모든 앱";
    }

    return access.app_ids.length === 0 ? "쓰지 않음" : `선택한 앱 ${access.app_ids.length}개`;
};

/** 「vCPU 2 · 메모리 4GB」 */
export const resourcesLabel = (resources: ComputerSpec["resources"]): string => `vCPU ${resources.vcpus} · 메모리 ${memoryOf(resources) / 1024}GB`;

/** 컴퓨터 칸의 한 줄: 사양 · 앱 자격 증명 */
export const computerLabel = (computer: ComputerSpec): string =>
    [resourcesLabel(computer.resources), `자격 증명 ${vaultLabel(computer.app_credentials)}`, ...(computer.repository === undefined ? [] : [`저장소 ${repositoryLabel(computer.repository)}`])].join(" · ");

const PARTS: Readonly<Record<SpecPart, string>> = { networking: "네트워크", packages: "패키지", resources: "사양", app_credentials: "앱 자격 증명", repository: "저장소" };

/** 「네트워크 · 사양」 */
export const partsLabel = (parts: ReadonlyArray<SpecPart>): string => parts.map((part) => PARTS[part]).join(" · ");

/** 만들기 · 고치기 양식의 값. 목록은 사람이 적은 글 그대로 둔다 */
export interface EnvironmentForm
{
    readonly name: string;
    readonly description: string;
    readonly hosting: Hosting;
    readonly metadata: ReadonlyArray<MetadataRow>;
    readonly mode: "limited" | "unrestricted";
    readonly hosts: string;
    readonly packageManagers: boolean;
    readonly mcpServers: boolean;
    readonly packages: Readonly<Record<PackageManager, string>>;
    readonly vcpus: number;
    readonly vault: AppCredentialAccess["type"];
    readonly apps: ReadonlyArray<string>;
    /** 작업 폴더를 펼칠 깃허브 저장소(`owner/name`). 비우면 없다 */
    readonly repository: string;
    /** 저장소의 브랜치. 비우면 저장소의 기본 브랜치다 */
    readonly branch: string;
    /** 환경 변수와 네트워크 시크릿의 줄. 저장한 줄의 값 칸은 비어 있다(`environmentsSecrets.ts`) */
    readonly envVars: ReadonlyArray<EnvVarRow>;
    readonly networkSecrets: ReadonlyArray<NetworkSecretRow>;
}

/** 양식의 첫 값. 상세는 창구가 돌려준 환경(비밀은 이름 · 호스트 · 헤더만)을, 만들기는 빈 초안을 넘긴다 */
export const formOf = (draft: EnvironmentDraft): EnvironmentForm =>
{
    const networking = draft.config.networking;
    const credentials = draft.computer.app_credentials;

    return {
        name: draft.name,
        description: draft.description ?? "",
        hosting: draft.hosting ?? "cloud",
        metadata: Object.entries(draft.metadata ?? {}).map(([key, value]) => ({ key, value })),
        mode: networking.type,
        hosts: networking.type === "limited" ? (networking.allowed_hosts ?? []).join("\n") : "",
        packageManagers: networking.type === "limited" && networking.allow_package_managers === true,
        mcpServers: networking.type === "limited" && networking.allow_mcp_servers === true,
        packages: Object.fromEntries(PACKAGE_MANAGERS.map((manager) => [manager, (draft.config.packages?.[manager] ?? []).join("\n")])) as Record<PackageManager, string>,
        vcpus: draft.computer.resources.vcpus,
        vault: credentials.type,
        apps: credentials.type === "listed" ? credentials.app_ids : [],
        repository: draft.computer.repository === undefined ? "" : `${draft.computer.repository.owner}/${draft.computer.repository.name}`,
        branch: draft.computer.repository?.branch ?? "",
        envVars: envRowsOf(draft.secrets),
        networkSecrets: networkRowsOf(draft.secrets),
    };
};

/** 양식의 저장소 칸을 환경의 좌표로. 비었으면 칸이 없다. 브랜치를 비우면 기본 브랜치다 */
const repositoryOf = (repository: string, branch: string): Pick<ComputerSpec, "repository"> =>
{
    const [owner, name, ...rest] = repository.trim().split("/");
    const chosen = branch.trim();

    return owner === undefined || owner === "" || name === undefined || rest.length > 0
        ? {}
        : { repository: { type: "github", owner, name, ...(chosen === "" ? {} : { branch: chosen }) } };
};

export const draftOf = (form: EnvironmentForm): EnvironmentDraft =>
{
    const packages = Object.fromEntries(PACKAGE_MANAGERS.flatMap((manager) =>
    {
        const names = parseList(form.packages[manager]);

        return names.length === 0 ? [] : [[manager, names]];
    })) as Packages;
    const description = form.description.trim();

    // ⚠ 직접 호스팅은 네트워크와 패키지를 쓰지 않는다(Console 은 두 단락을 숨긴다). 적어 둔 것이 있어도 비운다
    const onCloud = form.hosting === "cloud";

    return {
        name: form.name,
        ...(description === "" ? {} : { description }),
        hosting: form.hosting,
        ...(form.metadata.length === 0 ? {} : { metadata: metadataOf(form.metadata) }),
        config: {
            type: "cloud",
            ...(onCloud && hasPackages(packages) ? { packages } : {}),
            networking: !onCloud || form.mode === "unrestricted"
                ? { type: "unrestricted" }
                : { type: "limited", allowed_hosts: [...parseList(form.hosts)], allow_package_managers: form.packageManagers, allow_mcp_servers: form.mcpServers },
        },
        computer: {
            resources: { vcpus: form.vcpus },
            app_credentials: form.vault === "all" ? { type: "all" } : { type: "listed", app_ids: [...form.apps] },
            ...repositoryOf(form.repository, form.branch),
        },
        secrets: secretsOf(form.envVars, form.networkSecrets),
    };
};
