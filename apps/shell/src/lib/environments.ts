import { DRIVE_MOUNTS, hasPackages, memoryOf, PACKAGE_MANAGERS, type AppCredentialAccess, type CloudConfig, type ComputerSpec, type DriveMount, type EnvironmentDraft, type EnvironmentIssue, type PackageManager, type Packages, type SpecPart } from "@os-playground/agents";
import { Option, Schema } from "effect";

/**
 * 환경 화면에 서는 글의 모양과 양식의 값. 고칠 곳의 문구, 네트워크 · 패키지 · 컴퓨터의 한 줄 요약, 양식의 값과 초안을 오가는 함수.
 *
 * ⚠ 고칠 곳(`EnvironmentIssue`)은 도메인이 `kind` 로만 돌려준다. 문구는 이 파일 한 곳에 둔다.
 * ⚠ 양식은 허용 호스트와 패키지를 글로 받는다(한 줄에 하나, 쉼표도 된다). 초안으로 옮길 때 나누고, 빈 목록의 패키지 관리자는 뺀다.
 * ⚠ 세션 곁칸의 환경 줄(`sessionEnvironmentOf` · `bootedLabel`)도 여기서 읽는다. 배포의 세션은 연 때 컴퓨터를 띄운 설정의 지문을 든다.
 */

/** 세션 요약의 환경. 배포의 세션이면 연 때 컴퓨터가 뜬 설정의 지문 · 띄운 때와 그 배포의 컴퓨터가 지금도 그 설정인지가 붙는다 */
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

/** 「11월 5일 오전 9:02에 띄운 설정」. 배포 카드의 컴퓨터 줄과 같은 말이다. 시간대를 주지 않으면 이 창의 시간대다 */
export const bootedLabel = (bootedAt: string, timeZone?: string): string =>
    `${new Intl.DateTimeFormat("ko-KR", { month: "long", day: "numeric", hour: "numeric", minute: "2-digit", ...(timeZone === undefined ? {} : { timeZone }) }).format(new Date(bootedAt))}에 띄운 설정`;

const ISSUES: Readonly<Record<EnvironmentIssue["kind"], string>> = {
    empty_name: "이름을 적어 주세요.",
    name_too_long: "이름은 256자까지 적을 수 있어요.",
    description_too_long: "설명은 1024자까지 적을 수 있어요.",
    packages_need_package_managers: "패키지를 설치하려면 네트워크에서 패키지 관리자를 허용해 주세요.",
    empty_package: "빈 패키지 이름을 지워 주세요.",
    invalid_host: "api.example.com이나 *.example.com처럼 호스트만 적어 주세요.",
    duplicate_host: "같은 호스트를 두 번 적었어요.",
    invalid_vcpus: "vCPU를 1, 2, 4, 6, 8 가운데서 골라 주세요.",
    duplicate_drive: "같은 드라이브를 두 번 붙였어요.",
    invalid_app_id: "앱을 다시 골라 주세요.",
    duplicate_app: "같은 앱을 두 번 골랐어요.",
};

export const issueText = (issue: EnvironmentIssue): string => ISSUES[issue.kind];

/** 고칠 곳 가운데 이 자리(`config.networking` 처럼 앞부분)의 문구. 겹치는 문구는 한 번만 준다 */
export const issuesAt = (issues: ReadonlyArray<EnvironmentIssue>, prefix: string): ReadonlyArray<string> =>
    [...new Set(issues.filter((issue) => issue.at === prefix || issue.at.startsWith(`${prefix}.`)).map(issueText))];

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

const DRIVES: Readonly<Record<DriveMount["type"], string>> = { home: "홈", team_space: "팀 공간", project_space: "프로젝트 공간" };

export const driveLabel = (mount: DriveMount): string => `${DRIVES[mount.type]} · ${mount.access === "read_write" ? "읽기와 쓰기" : "읽기 전용"}`;

/** 「모든 앱」 · 「고른 앱 2개」 · 「쓰지 않음」 */
export const vaultLabel = (access: AppCredentialAccess): string =>
{
    if (access.type === "all")
    {
        return "모든 앱";
    }

    return access.app_ids.length === 0 ? "쓰지 않음" : `고른 앱 ${access.app_ids.length}개`;
};

/** 「vCPU 2 · 메모리 4GB」 */
export const resourcesLabel = (resources: ComputerSpec["resources"]): string => `vCPU ${resources.vcpus} · 메모리 ${memoryOf(resources) / 1024}GB`;

/** 컴퓨터 칸의 한 줄: 사양 · 드라이브 · 앱 자격 증명 */
export const computerLabel = (computer: ComputerSpec): string =>
    [resourcesLabel(computer.resources), computer.drives.length === 0 ? "드라이브 없음" : computer.drives.map((mount) => DRIVES[mount.type]).join(" · "), `자격 증명 ${vaultLabel(computer.app_credentials)}`].join(" · ");

const PARTS: Readonly<Record<SpecPart, string>> = { networking: "네트워크", packages: "패키지", resources: "사양", drives: "드라이브", app_credentials: "앱 자격 증명" };

/** 「네트워크 · 사양」 */
export const partsLabel = (parts: ReadonlyArray<SpecPart>): string => parts.map((part) => PARTS[part]).join(" · ");

/** 만들기 · 고치기 양식의 값. 목록은 사람이 적은 글 그대로 둔다 */
export interface EnvironmentForm
{
    readonly name: string;
    readonly description: string;
    readonly mode: "limited" | "unrestricted";
    readonly hosts: string;
    readonly packageManagers: boolean;
    readonly mcpServers: boolean;
    readonly packages: Readonly<Record<PackageManager, string>>;
    readonly vcpus: number;
    readonly drives: ReadonlyArray<DriveMount["type"]>;
    readonly vault: AppCredentialAccess["type"];
    readonly apps: ReadonlyArray<string>;
}

export const formOf = (draft: EnvironmentDraft): EnvironmentForm =>
{
    const networking = draft.config.networking;
    const credentials = draft.computer.app_credentials;

    return {
        name: draft.name,
        description: draft.description ?? "",
        mode: networking.type,
        hosts: networking.type === "limited" ? (networking.allowed_hosts ?? []).join("\n") : "",
        packageManagers: networking.type === "limited" && networking.allow_package_managers === true,
        mcpServers: networking.type === "limited" && networking.allow_mcp_servers === true,
        packages: Object.fromEntries(PACKAGE_MANAGERS.map((manager) => [manager, (draft.config.packages?.[manager] ?? []).join("\n")])) as Record<PackageManager, string>,
        vcpus: draft.computer.resources.vcpus,
        drives: draft.computer.drives.map((mount) => mount.type),
        vault: credentials.type,
        apps: credentials.type === "listed" ? credentials.app_ids : [],
    };
};

export const draftOf = (form: EnvironmentForm): EnvironmentDraft =>
{
    const packages = Object.fromEntries(PACKAGE_MANAGERS.flatMap((manager) =>
    {
        const names = parseList(form.packages[manager]);

        return names.length === 0 ? [] : [[manager, names]];
    })) as Packages;
    const description = form.description.trim();

    return {
        name: form.name,
        ...(description === "" ? {} : { description }),
        config: {
            type: "cloud",
            ...(hasPackages(packages) ? { packages } : {}),
            networking: form.mode === "unrestricted"
                ? { type: "unrestricted" }
                : { type: "limited", allowed_hosts: [...parseList(form.hosts)], allow_package_managers: form.packageManagers, allow_mcp_servers: form.mcpServers },
        },
        computer: {
            resources: { vcpus: form.vcpus },
            drives: DRIVE_MOUNTS.filter((mount) => form.drives.includes(mount.type)),
            app_credentials: form.vault === "all" ? { type: "all" } : { type: "listed", app_ids: [...form.apps] },
        },
    };
};
