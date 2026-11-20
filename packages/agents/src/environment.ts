import { Option, Schema } from "effect";

import { Hostings, metadataEntryIssues, Metadata, type Hosting, type MetadataIssueKind } from "./environment-metadata";
import { RepositorySource, repositoryIssues, type RepositoryIssueKind } from "./environment-repository";
import { EnvironmentSecretsDraft, type EnvironmentSecretsView, type SecretIssueKind } from "./environment-secrets";

/**
 * 환경. Managed Agents 의 Environment(`POST /v1/environments`)와 같은 객체다. 에이전트가 실행되는 컴퓨터의 규격이고, 고용한 에이전트가 환경을
 * 가리킨다(`docs/decisions/2026-11-05-환경은-Managed-Agents-모양을-따르고-배포가-가리킨다.md`).
 *
 * ⚠ **Managed Agents 의 칸(`config`)은 이름과 모양을 그대로 둔다**(snake_case). `type: "cloud"` · `packages` · `networking` 이 그것이고,
 *    나중에 Managed Agents 로 옮길 때 고치지 않고 넘기려는 것이다(`managedAgentsBody`).
 * ⚠ **우리가 더한 칸은 `computer` 하나에 따로 모은다.** 자원(vCPU, 메모리는 vCPU 하나에 2048MB) · 쓸 수 있는 금고 줄이다.
 *    Managed Agents 에는 없는 칸이라 `config` 안에 섞지 않는다. 그래야 화면과 원본에서 어느 칸이 우리 것인지 보인다.
 * ⚠ **환경에는 버전이 없다**(Managed Agents 와 같다). 그래서 고용한 에이전트의 컴퓨터가 어느 설정으로 떴는지를 따로 남긴다(`computer.ts`).
 * ⚠ 검사는 Managed Agents 가 400 으로 막는 규칙을 그대로 옮겼다. Limited 에서 패키지를 적으면 패키지 관리자를 허용해야 하고, 허용
 *    호스트는 맨 호스트 이름이나 `*.example.com` 이며 스킴 · 포트 · 경로를 받지 않는다.
 */
const Names = Schema.Array(Schema.String);

/** 패키지 관리자. Managed Agents 가 이 턴(알파벳 차례)으로 설치한다 */
export const PACKAGE_MANAGERS = ["apt", "cargo", "gem", "go", "npm", "pip"] as const;

export type PackageManager = (typeof PACKAGE_MANAGERS)[number];

export const Packages = Schema.Struct({
    type: Schema.optionalKey(Schema.Literal("packages")),
    apt: Schema.optionalKey(Names),
    cargo: Schema.optionalKey(Names),
    gem: Schema.optionalKey(Names),
    go: Schema.optionalKey(Names),
    npm: Schema.optionalKey(Names),
    pip: Schema.optionalKey(Names),
});

export type Packages = typeof Packages.Type;

export const LimitedNetworking = Schema.Struct({
    type: Schema.Literal("limited"),
    allowed_hosts: Schema.optionalKey(Names),
    allow_package_managers: Schema.optionalKey(Schema.Boolean),
    allow_mcp_servers: Schema.optionalKey(Schema.Boolean),
});

export const UnrestrictedNetworking = Schema.Struct({ type: Schema.Literal("unrestricted") });

export const Networking = Schema.Union([LimitedNetworking, UnrestrictedNetworking]);

export type Networking = typeof Networking.Type;

/**
 * Managed Agents 의 `config`(`type: "cloud"`). API 는 `networking` 을 빼면 Unrestricted 로 만들지만, 문서가 늘 적으라고 권해서 우리는
 * 받을 때부터 꼭 적게 한다.
 */
export const CloudConfig = Schema.Struct({
    type: Schema.Literal("cloud"),
    packages: Schema.optionalKey(Packages),
    networking: Networking,
});

export type CloudConfig = typeof CloudConfig.Type;

/** 컴퓨터가 쓸 수 있는 금고 줄(7b-2 의 `app_credential`). 모든 앱이거나, 선택한 앱 번호만이다 */
export const AppCredentialAccess = Schema.Union([
    Schema.Struct({ type: Schema.Literal("all") }),
    Schema.Struct({ type: Schema.Literal("listed"), app_ids: Names }),
]);

export type AppCredentialAccess = typeof AppCredentialAccess.Type;

/** 우리가 더한 칸: 컴퓨터의 규격 */
export const ComputerSpec = Schema.Struct({
    resources: Schema.Struct({ vcpus: Schema.Number }),
    app_credentials: AppCredentialAccess,
    /** 작업 폴더를 펼칠 저장소(`environment-repository.ts`). 비우면 지금처럼 선다 */
    repository: Schema.optionalKey(RepositorySource),
});

export type ComputerSpec = typeof ComputerSpec.Type;

/** 만들거나 고칠 때 받는 칸. 이름 · 설명 · Managed Agents 의 `config` · 우리 칸 `computer` */
export const EnvironmentDraft = Schema.Struct({
    name: Schema.String,
    description: Schema.optionalKey(Schema.String),
    config: CloudConfig,
    computer: ComputerSpec,
    /** 어디서 실행되는지. 만든 뒤에는 바꾸지 못한다. 비우면 클라우드다 */
    hosting: Schema.optionalKey(Hostings),
    /** 사람의 기록용 키와 값. 에이전트에게 보이지 않는다. 비우면 없다 */
    metadata: Schema.optionalKey(Metadata),
    /**
     * 환경 변수 · 네트워크 시크릿(`environment-secrets.ts`). 값은 쓰기만 하고 어떤 답에도 돌아오지 않는다. 고칠 때 빼면 지금 비밀을 그대로 둔다.
     */
    secrets: Schema.optionalKey(EnvironmentSecretsDraft),
});

export type EnvironmentDraft = typeof EnvironmentDraft.Type;

const decodeDraft = Schema.decodeUnknownOption(EnvironmentDraft);

export const decodeEnvironmentDraft = (value: unknown): EnvironmentDraft | undefined =>
{
    const decoded = decodeDraft(value);

    return Option.isSome(decoded) ? decoded.value : undefined;
};

export interface Environment extends Omit<EnvironmentDraft, "hosting" | "metadata" | "secrets">
{
    readonly hosting: Hosting;
    readonly metadata: Metadata;
    /** 비밀의 이름 · 호스트 · 헤더만. 값도 봉인한 글도 싣지 않는다 */
    readonly secrets: EnvironmentSecretsView;
    /** 만든 사람이자 주인(2026-11-19, `environment-owner.ts`). 주인만 보고 바꾼다 */
    readonly createdBy: string;
    readonly id: string;
    readonly tenantId: string;
    /** 주인의 기본 환경인지. 그 사람의 고용한 에이전트 없는 세션 · 환경을 고르지 않은 고용한 에이전트가 이 환경을 적는다. (조직, 사람)마다 하나이고 보관하거나 삭제하지 못한다 */
    readonly isDefault: boolean;
    readonly createdAt: string;
    readonly updatedAt: string;
    /** 보관한 때. 보관한 환경은 읽기만 하고 새 고용한 에이전트가 가리키지 못한다. 이미 가리키는 고용한 에이전트와 세션은 그대로 간다 */
    readonly archivedAt?: string;
}

export const NAME_LIMIT = 256;

export const DESCRIPTION_LIMIT = 1024;

/** Vercel Sandbox 가 vCPU 하나에 주는 메모리(MB). 메모리는 따로 선택하지 않고 vCPU 를 따라 정해진다 */
export const MEMORY_PER_VCPU_MB = 2048;

/** vCPU 의 선택할 수 있는 끝. Vercel Sandbox 는 1 이나 짝수를 받는다 */
export const VCPU_LIMIT = 8;

export const memoryOf = (resources: ComputerSpec["resources"]): number => resources.vcpus * MEMORY_PER_VCPU_MB;

const validVcpus = (vcpus: number): boolean => Number.isInteger(vcpus) && vcpus >= 1 && vcpus <= VCPU_LIMIT && (vcpus === 1 || vcpus % 2 === 0);

const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

const validName = (host: string): boolean => host.length <= 253 && host.split(".").every((label) => LABEL.test(label));

/**
 * 허용 호스트 하나가 맞는 모양인지. 맨 호스트 이름(`api.example.com`)이나 `*.` 로 시작하는 와일드카드(`*.example.com`)다.
 * 스킴 · 포트 · 경로는 받지 않고, 와일드카드는 이름이 둘 이상인 도메인에만 건다(`*.com` 은 받지 않는다).
 */
export const validHost = (host: string): boolean =>
{
    const lower = host.toLowerCase();

    if (lower.startsWith("*."))
    {
        const base = lower.slice(2);

        return validName(base) && base.includes(".");
    }

    return validName(lower);
};

/**
 * 호스트가 Limited 의 허용 호스트에 맞는지. 맨 호스트 이름은 그 호스트에만 맞고(`example.com` 은 `www.example.com` 에 맞지 않는다),
 * `*.example.com` 은 모든 하위 도메인에 맞되 `example.com` 자체에는 맞지 않는다(Managed Agents 의 규칙).
 *
 * ⚠ 패키지 관리자 · MCP 서버 허용이 더하는 호스트는 보지 않는다. 그 목록은 실행하는 쪽이 정한다(13단계).
 */
export const hostAllowed = (networking: Networking, host: string): boolean =>
{
    if (networking.type === "unrestricted")
    {
        return true;
    }

    const target = host.toLowerCase();

    return (networking.allowed_hosts ?? []).some((pattern) =>
    {
        const lower = pattern.toLowerCase();

        return lower.startsWith("*.") ? target.endsWith(lower.slice(1)) : target === lower;
    });
};

/**
 * 금고 줄이 앱 하나의 자격 증명을 쓰게 하는지. 모든 앱이면 쓰고, 선택한 앱이면 그 번호만 쓴다.
 *
 * ⚠ 금고 줄을 받지 않은 부름(`undefined`)은 조직의 자격 증명을 모두 쓴다. 세션 · 고용한 에이전트에 묶이지 않은 자리(앱 목록의 연결 상태 · 연결하기)다.
 * ⚠ 쓰지 못하는 앱은 지켜지는 앱을 연결하지 않았을 때와 같이 다룬다(커널의 `bearerFor`).
 */
export const credentialAllowed = (access: AppCredentialAccess | undefined, appId: string): boolean =>
    access === undefined || access.type === "all" || access.app_ids.includes(appId);

export const hasPackages = (packages: Packages | undefined): boolean =>
    PACKAGE_MANAGERS.some((manager) => (packages?.[manager] ?? []).length > 0);

export type EnvironmentIssueKind =
    | "empty_name"
    | "name_too_long"
    | "description_too_long"
    | "packages_need_package_managers"
    | "empty_package"
    | "invalid_host"
    | "duplicate_host"
    | "invalid_vcpus"
    | "invalid_app_id"
    | "duplicate_app"
    | "hosting_locked"
    | RepositoryIssueKind
    | MetadataIssueKind
    | SecretIssueKind;

/** 고칠 곳 하나. `at` 은 그 칸의 자리다(`config.networking.allowed_hosts.1`). 화면은 `kind` 마다 문구 하나를 둔다 */
export interface EnvironmentIssue
{
    readonly kind: EnvironmentIssueKind;
    readonly at: string;
}

/** 앞에서 이미 본 값이면 `true` 다 */
const seenBefore = (): ((value: string) => boolean) =>
{
    const seen = new Set<string>();

    return (value) =>
    {
        const again = seen.has(value);

        seen.add(value);

        return again;
    };
};

const networkIssues = (config: CloudConfig): ReadonlyArray<EnvironmentIssue> =>
{
    if (config.networking.type === "unrestricted")
    {
        return [];
    }

    const repeated = seenBefore();
    const hosts = (config.networking.allowed_hosts ?? []).flatMap((host, index): ReadonlyArray<EnvironmentIssue> =>
    {
        const at = `config.networking.allowed_hosts.${index}`;

        if (!validHost(host))
        {
            return [{ kind: "invalid_host", at }];
        }

        return repeated(host.toLowerCase()) ? [{ kind: "duplicate_host", at }] : [];
    });
    const packages: ReadonlyArray<EnvironmentIssue> = hasPackages(config.packages) && config.networking.allow_package_managers !== true
        ? [{ kind: "packages_need_package_managers", at: "config.networking.allow_package_managers" }]
        : [];

    return [...packages, ...hosts];
};

const packageIssues = (packages: Packages | undefined): ReadonlyArray<EnvironmentIssue> =>
    PACKAGE_MANAGERS.flatMap((manager): ReadonlyArray<EnvironmentIssue> =>
        (packages?.[manager] ?? []).some((name) => name.trim() === "") ? [{ kind: "empty_package", at: `config.packages.${manager}` }] : []);

const computerIssues = (computer: ComputerSpec): ReadonlyArray<EnvironmentIssue> =>
{
    const app = seenBefore();
    const credentials = computer.app_credentials;

    return [
        ...(validVcpus(computer.resources.vcpus) ? [] : [{ kind: "invalid_vcpus", at: "computer.resources.vcpus" } as const]),
        ...(credentials.type === "all"
            ? []
            : credentials.app_ids.flatMap((appId, index): ReadonlyArray<EnvironmentIssue> =>
            {
                const at = `computer.app_credentials.app_ids.${index}`;

                if (appId.trim() === "")
                {
                    return [{ kind: "invalid_app_id", at }];
                }

                return app(appId) ? [{ kind: "duplicate_app", at }] : [];
            })),
    ];
};

const metadataIssues = (metadata: Metadata | undefined): ReadonlyArray<EnvironmentIssue> =>
    metadataEntryIssues(Object.entries(metadata ?? {})).map((issue) => ({ kind: issue.kind, at: issue.index < 0 ? "metadata" : `metadata.${issue.index}` }));

/** 만들거나 고칠 환경의 고칠 곳. 비었으면 받는다 */
export const environmentIssues = (draft: EnvironmentDraft): ReadonlyArray<EnvironmentIssue> =>
{
    const name = draft.name.trim();

    return [
        ...(name === "" ? [{ kind: "empty_name", at: "name" } as const] : name.length > NAME_LIMIT ? [{ kind: "name_too_long", at: "name" } as const] : []),
        ...((draft.description ?? "").length > DESCRIPTION_LIMIT ? [{ kind: "description_too_long", at: "description" } as const] : []),
        ...networkIssues(draft.config),
        ...packageIssues(draft.config.packages),
        ...computerIssues(draft.computer),
        ...repositoryIssues(draft.computer.repository),
        ...metadataIssues(draft.metadata),
    ];
};

export const DEFAULT_ENVIRONMENT_NAME = "기본";

/**
 * 사람의 기본 환경의 설정(`environment-owner.ts` 의 `newDefaultEnvironment`). 고용한 에이전트 없는 세션과 환경을 선택하지 않은 고용한 에이전트가 그 사람의
 * 기본 환경을 적고, 실행 주체가 없는 턴(사람이 시작하지 않았고 환경도 적히지 않은 고용한 에이전트)은 이 설정으로 돈다.
 *
 * ⚠ **네트워크는 Unrestricted 다.** Console 의 만들기 양식은 Limited 에 아무것도 허용하지 않은 채로 시작하지만, 지금 컴퓨터(로컬
 *    어댑터)는 네트워크를 막지 않는다. 에이전트는 npm 을 받고 앱의 MCP 서버를 호출하며 웹을 읽는다. 기본 환경이 Limited 를 적으면 기록이
 *    실제와 어긋나고, 13단계에서 막기 시작하는 날 지금까지 실행되던 고용한 에이전트가 모두 멈춘다. 그래서 기본 환경은 지금 하는 일을 그대로 적고, 좁히는
 *    일은 사람이 환경을 고쳐서 한다. 새로 만드는 환경은 Console 처럼 Limited 로 시작한다(`blankEnvironmentDraft`).
 * ⚠ 같은 이유로 금고 줄은 모든 앱이다. 지금 실물 턴은 연결한 앱의 토큰을 모두 싣는다(`app-turn.ts`).
 */
export const defaultEnvironmentDraft = (): EnvironmentDraft => ({
    name: DEFAULT_ENVIRONMENT_NAME,
    config: { type: "cloud", networking: { type: "unrestricted" } },
    computer: { resources: { vcpus: 2 }, app_credentials: { type: "all" } },
});

/** 새 환경 양식의 첫 값. Console 처럼 Limited 에 아무것도 허용하지 않고, 금고 줄도 선택하지 않은 채로 시작한다 */
export const blankEnvironmentDraft = (): EnvironmentDraft => ({
    name: "",
    config: { type: "cloud", networking: { type: "limited", allowed_hosts: [], allow_package_managers: false, allow_mcp_servers: false } },
    computer: { resources: { vcpus: 2 }, app_credentials: { type: "listed", app_ids: [] } },
});

/** Managed Agents 로 옮길 때 `POST /v1/environments` 에 넘길 본문. 우리 칸(`computer`)과 호스팅은 넣지 않는다 */
export const managedAgentsBody = (draft: EnvironmentDraft): { readonly name: string; readonly description?: string; readonly config: CloudConfig; readonly metadata?: Metadata } => ({
    name: draft.name,
    ...(draft.description === undefined ? {} : { description: draft.description }),
    config: draft.config,
    ...(draft.metadata === undefined || Object.keys(draft.metadata).length === 0 ? {} : { metadata: draft.metadata }),
});
