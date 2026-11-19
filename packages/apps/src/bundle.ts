import { Option, Schema } from "effect";

import type { BundleLogo } from "./bundle-logo";
import { categoriesOf } from "./category";
import { readReviewPackage, type BundlePublication, type BundleReview, type ReviewPackageIssue } from "./bundle-review";
import { serverUrlAllowed } from "./connector";
import { PERMISSIONS, RESERVED_APP_IDS, validAppId, WEBHOOK_EVENTS, type AppManifest, type AppPermission, type WebhookEvent } from "./manifest";

/**
 * 앱 패키지(7c-2). OpenAI 가 쓰는 Agent Plugins 포터블 형식의 폴더를 ZIP 하나로 받는다: `plugin.json` · `mcp.json` · `skills/<이름>/SKILL.md` ·
 * `assets/`. ChatGPT 용으로 만든 폴더가 고치지 않고 올라와야 해서 그 형식을 그대로 읽고, 우리 칸은 `extensions["os-playground"]` 에 둔다
 * (`docs/decisions/2026-11-05-앱-스토어는-커넥터-등록부와-ZIP-묶음과-개발자-프로필로-선다.md`).
 *
 * ⚠ **ZIP 을 푸는 일은 커널이 한다.** 여기는 풀어 둔 글 파일들(경로 → 글)을 받아 읽고 검사한다. 그림은 이름만 받는다.
 * ⚠ **훅은 받지 않는다.** `hooks/` 가 있거나 `extensions["com.openai"].hooks` 가 있으면 거절한다. 훅은 커널 안에만 둔다(7단계의 결정).
 * ⚠ **MCP 서버는 하나다(ChatGPT 와 같다).** 원격 `streamable-http`(또는 `http`) 주소여야 하고, 커넥터 등록부의 커넥터를 그 주소로 찾는다.
 * ⚠ API 키 인증(`auth.type: "api_key"`)은 개발자의 패키지에서 받지 않는다(ChatGPT 의 제출 포털과 같다). 비밀은 패키지에 두지 않는다.
 * ⚠ 검사는 걸린 것을 모두 돌려준다(`BundleIssue`). 개발자가 한 번에 고치게 한다.
 */
export const OUR_EXTENSION = "os-playground";

export interface BundleSkill
{
    /** 폴더 이름. SKILL.md 의 `name` 과 같아야 한다 */
    readonly name: string;
    readonly description: string;
    /** 묶음 안의 경로(`skills/<이름>/SKILL.md`) */
    readonly path: string;
}

/** 읽어 둔 묶음. 버전의 줄이 이것을 든다 */
export interface BundleRead
{
    readonly appId: string;
    readonly version: string;
    readonly displayName: string;
    readonly description?: string;
    readonly longDescription?: string;
    readonly developerName?: string;
    readonly category?: string;
    /** 표(`STORE_CATEGORIES`) 안의 카테고리, 네 개까지. 이 칸이 생기기 전에 업로드한 버전에는 없고 `readCategories` 가 `category` 글에서 읽는다 */
    readonly categories?: ReadonlyArray<string>;
    readonly websiteUrl?: string;
    readonly privacyPolicyUrl?: string;
    readonly termsUrl?: string;
    readonly supportEmail?: string;
    readonly prompts: ReadonlyArray<string>;
    /** `mcp.json` 의 유일한 서버 */
    readonly server: { readonly name: string; readonly url: string; readonly clientId?: string };
    readonly permissions: ReadonlyArray<AppPermission>;
    readonly webhookEvents: ReadonlyArray<WebhookEvent>;
    readonly skills: ReadonlyArray<BundleSkill>;
    /** 묶음 안의 로고 경로(있으면) */
    readonly logo?: string;
    /** 심사자가 해 볼 케이스(`com.openai.review.test_cases`). 이 칸이 생기기 전에 업로드한 버전에는 없다 */
    readonly review?: BundleReview;
    /** 받을 나라 · 번역 · 릴리스 노트 · 데모 영상(`com.openai.publication` · `review.demo_recording_url`). 이 칸이 생기기 전에 업로드한 버전에는 없다 */
    readonly publication?: BundlePublication;
}

export type BundleIssue =
    | { readonly kind: "missing-file"; readonly path: string }
    | { readonly kind: "invalid-json"; readonly path: string }
    | { readonly kind: "invalid-field"; readonly path: string; readonly field: string; readonly reason: string }
    | { readonly kind: "hooks" }
    | { readonly kind: "server-count"; readonly count: number }
    | { readonly kind: "server-transport"; readonly server: string }
    | { readonly kind: "server-url"; readonly server: string }
    | { readonly kind: "api-key-auth"; readonly server: string }
    | { readonly kind: "skill"; readonly path: string; readonly reason: string }
    | { readonly kind: "too-large"; readonly limit: number };

export type BundleResult = { readonly ok: true; readonly bundle: BundleRead } | { readonly ok: false; readonly issues: ReadonlyArray<BundleIssue> };

/** 글 파일 모두의 크기 한도(바이트). 스킬은 글이라 넉넉하다 */
export const BUNDLE_TEXT_LIMIT = 2 * 1024 * 1024;

/** 스킬 하나의 크기 한도(바이트) */
export const SKILL_LIMIT = 64 * 1024;

const ENCODER = new TextEncoder();

const bytes = (body: string): number => ENCODER.encode(body).length;

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null && !Array.isArray(value);

const text = (value: unknown): string | undefined => (typeof value === "string" && value.trim() !== "" ? value.trim() : undefined);

const parseJson = (body: string): unknown =>
{
    const decoded = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown))(body);

    return Option.isSome(decoded) ? decoded.value : undefined;
};

/**
 * ZIP 이 폴더 하나를 통째로 담았으면(`my-plugin/plugin.json`) 그 폴더를 뿌리로 본다. 맥의 `__MACOSX/` 와 `.DS_Store` 는 버린다.
 */
export const normalizePaths = (files: ReadonlyMap<string, string>): ReadonlyMap<string, string> =>
{
    const kept = [...files].filter(([path]) => !path.startsWith("__MACOSX/") && !path.endsWith(".DS_Store") && !path.endsWith("/"));
    const tops = new Set(kept.map(([path]) => path.split("/")[0] ?? ""));
    const [top] = [...tops];
    const nested = tops.size === 1 && top !== undefined && kept.every(([path]) => path.includes("/")) && !files.has("plugin.json");

    return new Map(kept.map(([path, body]) => [nested ? path.slice(top.length + 1) : path, body]));
};

/** SKILL.md 의 머리(`---` 사이의 `키: 값`)를 읽는다. 따옴표는 벗긴다 */
export const frontmatter = (body: string): Readonly<Record<string, string>> | undefined =>
{
    const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(body);

    if (match === null)
    {
        return undefined;
    }

    const pairs = (match[1] ?? "").split(/\r?\n/).flatMap((line) =>
    {
        const at = line.indexOf(":");

        return at <= 0 ? [] : [[line.slice(0, at).trim(), line.slice(at + 1).trim().replace(/^(["'])(.*)\1$/, "$2")] as const];
    });

    return Object.fromEntries(pairs);
};

const readSkills = (files: ReadonlyMap<string, string>, issues: Array<BundleIssue>): ReadonlyArray<BundleSkill> =>
{
    const skills: Array<BundleSkill> = [];

    for (const [path, body] of files)
    {
        const match = /^skills\/([^/]+)\/SKILL\.md$/.exec(path);

        if (match === null)
        {
            continue;
        }

        const folder = match[1] ?? "";
        const head = frontmatter(body);
        const name = head?.name ?? "";
        const description = head?.description ?? "";

        if (bytes(body) > SKILL_LIMIT)
        {
            issues.push({ kind: "skill", path, reason: "64KB 를 넘어요." });
        }
        else if (head === undefined || name === "" || description === "")
        {
            issues.push({ kind: "skill", path, reason: "머리(---)에 name 과 description 을 적어 주세요." });
        }
        else if (name !== folder || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(name))
        {
            issues.push({ kind: "skill", path, reason: "name 은 폴더 이름과 같고 소문자 · 숫자 · 하이픈만 써요." });
        }
        else
        {
            skills.push({ name, description, path });
        }
    }

    return skills.sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0));
};

const httpsOrUndefined = (value: unknown, path: string, field: string, issues: Array<BundleIssue>): string | undefined =>
{
    const given = text(value);

    if (given !== undefined && !(given.startsWith("https://") && serverUrlAllowed(given)))
    {
        issues.push({ kind: "invalid-field", path, field, reason: "https 주소여야 해요." });

        return undefined;
    }

    return given;
};

const readServer = (mcp: unknown, issues: Array<BundleIssue>): BundleRead["server"] | undefined =>
{
    const servers = isRecord(mcp) && isRecord(mcp.mcpServers) ? Object.entries(mcp.mcpServers) : [];

    if (servers.length !== 1)
    {
        issues.push({ kind: "server-count", count: servers.length });

        return undefined;
    }

    const [name, config] = servers[0] ?? ["", undefined];

    if (!isRecord(config) || (config.type !== "streamable-http" && config.type !== "http"))
    {
        issues.push({ kind: "server-transport", server: name });

        return undefined;
    }

    const url = text(config.url);

    if (url === undefined || !serverUrlAllowed(url) || /\{[^}]+\}/.test(url))
    {
        issues.push({ kind: "server-url", server: name });

        return undefined;
    }

    const openai = isRecord(config.extensions) && isRecord(config.extensions["com.openai"]) ? config.extensions["com.openai"] : {};
    const auth = isRecord(openai.auth) ? openai.auth : {};

    if (auth.type === "api_key")
    {
        issues.push({ kind: "api-key-auth", server: name });

        return undefined;
    }

    const client = isRecord(auth.client) ? auth.client : {};
    const clientId = client.mode === "provided" ? text(client.clientId) : undefined;

    return { name, url, ...(clientId === undefined ? {} : { clientId }) };
};

const PERMISSION_SET: ReadonlySet<string> = new Set(PERMISSIONS);

const EVENT_SET: ReadonlySet<string> = new Set(WEBHOOK_EVENTS);

const listOf = (value: unknown): ReadonlyArray<string> => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);

/**
 * 풀어 둔 묶음을 읽고 검사한다. 걸린 것이 하나라도 있으면 모두 돌려준다.
 *
 * ⚠ 앱 번호는 `plugin.json` 의 `name` 이다. 도구 이름(`mcp__<번호>__<도구>`)에 들어가 앱 번호 규칙을 지나야 한다.
 * ⚠ 이름 · 설명은 우리 칸 → OpenAI 칸(`interface`) → 뿌리 차례로 읽는다. 우리 칸이 없으면 권한은 비어 있다.
 */
export const readBundle = (given: ReadonlyMap<string, string>): BundleResult =>
{
    const files = normalizePaths(given);
    const issues: Array<BundleIssue> = [];
    const size = [...files.values()].reduce((sum, body) => sum + bytes(body), 0);

    if (size > BUNDLE_TEXT_LIMIT)
    {
        return { ok: false, issues: [{ kind: "too-large", limit: BUNDLE_TEXT_LIMIT }] };
    }

    const pluginBody = files.get("plugin.json");
    const mcpPath = files.has("mcp.json") ? "mcp.json" : ".mcp.json";
    const mcpBody = files.get(mcpPath);

    if (pluginBody === undefined)
    {
        issues.push({ kind: "missing-file", path: "plugin.json" });
    }

    if (mcpBody === undefined)
    {
        issues.push({ kind: "missing-file", path: "mcp.json" });
    }

    if ([...files.keys()].some((path) => path.startsWith("hooks/")))
    {
        issues.push({ kind: "hooks" });
    }

    const plugin = pluginBody === undefined ? undefined : parseJson(pluginBody);
    const mcp = mcpBody === undefined ? undefined : parseJson(mcpBody);

    if (pluginBody !== undefined && !isRecord(plugin))
    {
        issues.push({ kind: "invalid-json", path: "plugin.json" });
    }

    if (mcpBody !== undefined && !isRecord(mcp))
    {
        issues.push({ kind: "invalid-json", path: mcpPath });
    }

    const root = isRecord(plugin) ? plugin : {};
    const extensions = isRecord(root.extensions) ? root.extensions : {};
    const openai = isRecord(extensions["com.openai"]) ? extensions["com.openai"] : {};
    const face = isRecord(openai.interface) ? openai.interface : {};
    const ours = isRecord(extensions[OUR_EXTENSION]) ? extensions[OUR_EXTENSION] : {};

    if (openai.hooks !== undefined && !issues.some((issue) => issue.kind === "hooks"))
    {
        issues.push({ kind: "hooks" });
    }

    const appId = text(root.name) ?? "";
    const version = text(root.version) ?? "";

    if (isRecord(plugin) && !validAppId(appId))
    {
        issues.push({ kind: "invalid-field", path: "plugin.json", field: "name", reason: RESERVED_APP_IDS.includes(appId) ? `「${appId}」은 앱 화면의 주소에 쓰는 이름이라 쓸 수 없어요. 다른 이름을 적어 주세요.` : "영문 소문자로 시작하고 소문자 · 숫자 · 하이픈만 써요." });
    }

    if (isRecord(plugin) && !/^\d+\.\d+\.\d+([-+][0-9A-Za-z.-]+)?$/.test(version))
    {
        issues.push({ kind: "invalid-field", path: "plugin.json", field: "version", reason: "1.2.3 모양의 버전을 적어 주세요." });
    }

    const permissions = listOf(ours.permissions);
    const unknown = permissions.filter((permission) => !PERMISSION_SET.has(permission));

    if (unknown.length > 0)
    {
        issues.push({ kind: "invalid-field", path: "plugin.json", field: `extensions.${OUR_EXTENSION}.permissions`, reason: `모르는 권한이에요: ${unknown.join(", ")}` });
    }

    const webhook = isRecord(ours.webhook) ? ours.webhook : {};
    const events = listOf(webhook.events);

    if (events.some((event) => !EVENT_SET.has(event)))
    {
        issues.push({ kind: "invalid-field", path: "plugin.json", field: `extensions.${OUR_EXTENSION}.webhook.events`, reason: "모르는 이벤트가 있어요." });
    }

    const supportEmail = text(ours.supportEmail);

    if (supportEmail !== undefined && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(supportEmail))
    {
        issues.push({ kind: "invalid-field", path: "plugin.json", field: `extensions.${OUR_EXTENSION}.supportEmail`, reason: "메일의 모양을 확인해 주세요." });
    }

    const websiteUrl = httpsOrUndefined(ours.websiteUrl ?? face.websiteURL ?? root.homepage, "plugin.json", "websiteUrl", issues);
    const privacyPolicyUrl = httpsOrUndefined(ours.privacyPolicyUrl ?? face.privacyPolicyURL, "plugin.json", "privacyPolicyUrl", issues);
    const termsUrl = httpsOrUndefined(ours.termsUrl ?? face.termsOfServiceURL, "plugin.json", "termsUrl", issues);
    const server = isRecord(mcp) ? readServer(mcp, issues) : undefined;
    const skills = readSkills(files, issues);
    const displayName = text(ours.displayName) ?? text(face.displayName) ?? appId;
    const packageIssues: Array<ReviewPackageIssue> = [];
    const reviewPackage = readReviewPackage(openai, packageIssues);

    issues.push(...packageIssues.map((issue) => ({ kind: "invalid-field" as const, path: "plugin.json", field: issue.field, reason: issue.reason })));

    if (displayName.length > 30)
    {
        issues.push({ kind: "invalid-field", path: "plugin.json", field: "displayName", reason: "30자를 넘지 않게 적어 주세요." });
    }

    if (issues.length > 0 || server === undefined)
    {
        return { ok: false, issues };
    }

    const description = text(ours.description) ?? text(face.shortDescription) ?? text(root.description);
    const longDescription = text(face.longDescription);
    const developerName = text(face.developerName) ?? (isRecord(root.author) ? text(root.author.name) : undefined);
    const category = text(ours.category) ?? text(face.category);
    const categories = categoriesOf(ours.categories ?? ours.category ?? face.category);
    const logo = text(face.logo)?.replace(/^\.\//, "");

    return {
        ok: true,
        bundle: {
            appId,
            version,
            displayName,
            ...(description === undefined ? {} : { description }),
            ...(longDescription === undefined ? {} : { longDescription }),
            ...(developerName === undefined ? {} : { developerName }),
            ...(category === undefined ? {} : { category }),
            ...(categories.length === 0 ? {} : { categories }),
            ...(websiteUrl === undefined ? {} : { websiteUrl }),
            ...(privacyPolicyUrl === undefined ? {} : { privacyPolicyUrl }),
            ...(termsUrl === undefined ? {} : { termsUrl }),
            ...(supportEmail === undefined ? {} : { supportEmail }),
            prompts: listOf(face.defaultPrompt).slice(0, 3),
            server,
            permissions: permissions.filter((permission): permission is AppPermission => PERMISSION_SET.has(permission)),
            webhookEvents: events.filter((event): event is WebhookEvent => EVENT_SET.has(event)),
            skills,
            ...(logo === undefined ? {} : { logo }),
            review: reviewPackage.review,
            publication: reviewPackage.publication,
        },
    };
};

/**
 * 묶음으로 지은 매니페스트. 웹훅은 이벤트를 선택한 묶음이고 커넥터에 웹훅 주소가 있을 때만 싣는다(웹훅 주소는 서버의 일이다).
 */
export const bundleManifest = (bundle: BundleRead, webhookUrl?: string): AppManifest => ({
    id: bundle.appId,
    name: bundle.displayName,
    ...(bundle.description === undefined ? {} : { description: bundle.description }),
    server: { url: bundle.server.url },
    ...(webhookUrl === undefined || bundle.webhookEvents.length === 0 ? {} : { webhook: { url: webhookUrl, events: bundle.webhookEvents } }),
    permissions: bundle.permissions,
    ...(bundle.server.clientId === undefined ? {} : { oauth: { clientId: bundle.server.clientId } }),
});

/** 검사가 든 것을 사용자 메시지로. 화면 · 창구가 함께 쓴다 */
export const bundleIssueText = (issue: BundleIssue): string =>
{
    switch (issue.kind)
    {
        case "missing-file":
            return `${issue.path} 파일이 없어요.`;
        case "invalid-json":
            return `${issue.path} 를 JSON 으로 읽지 못했어요.`;
        case "invalid-field":
            return `${issue.path} 의 ${issue.field}: ${issue.reason}`;
        case "hooks":
            return "훅은 업로드할 수 없어요. hooks 를 제거해 주세요.";
        case "server-count":
            return `mcp.json 에는 서버가 하나여야 해요(지금 ${issue.count}개).`;
        case "server-transport":
            return `${issue.server} 서버의 type 은 streamable-http 여야 해요.`;
        case "server-url":
            return `${issue.server} 서버의 주소는 https 로 시작하는 원격 주소여야 해요.`;
        case "api-key-auth":
            return `${issue.server} 서버의 API 키 인증은 받지 않아요. OAuth 나 인증 없음으로 바꿔 주세요.`;
        case "skill":
            return `${issue.path}: ${issue.reason}`;
        case "too-large":
            return "패키지의 글 파일이 너무 커요(2MB 까지).";
    }
};

/** 버전 하나. 묶음(ZIP)의 해시가 버전이고 덧붙이기만 한다 */
export interface AppVersion
{
    readonly id: string;
    readonly bundleId: string;
    /** ZIP 바이트의 sha256(16진수). 같은 ZIP 을 다시 업로드하면 같은 버전이다 */
    readonly hash: string;
    readonly read: BundleRead;
    /** 스킬의 본문. 경로 → 글이다 */
    readonly skillFiles: Readonly<Record<string, string>>;
    /** 스토어 상세의 내용 탭에 보이는 패키지의 공개 글 파일(`publicContentFiles`). 이 칸이 생기기 전에 업로드한 버전에는 없고 그때는 `skillFiles` 가 내용이다 */
    readonly contentFiles?: Readonly<Record<string, string>>;
    /** 패키지의 주소로 찾은 커넥터. 없으면 제출할 때 등록을 권한다 */
    readonly connectorId?: string;
    /** 패키지의 로고(`read.logo` 가 가리키는 그림). 없으면 이은 커넥터의 로고나 이름의 첫 글자다 */
    readonly logo?: BundleLogo;
    readonly createdAt: string;
}

export type NewAppVersion = Omit<AppVersion, "createdAt"> & { readonly now: string };

/** 앱 패키지 하나. 앱 번호 하나에 하나이고 프로필의 것이다 */
export interface AppBundle
{
    readonly id: string;
    readonly appId: string;
    readonly publisherId: string;
    readonly createdAt: string;
}

export type NewAppBundle = Omit<AppBundle, "createdAt"> & { readonly now: string };
