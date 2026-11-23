import { Option, Schema } from "effect";

import { CloudConfig, ComputerSpec, HOSTINGS, Metadata, type EnvironmentIssue } from "@os-playground/agents";

import { paths } from "./paths";
import { read } from "./request";

/**
 * 환경과 고용한 에이전트의 컴퓨터 창구를 호출하는 함수들. 받은 JSON 은 Schema 로 읽는다.
 *
 * ⚠ 만들기와 고치기는 검사에 걸리면 400 과 `issues` 를 받는다. 화면은 `issues` 를 칸마다 문구로 옮긴다(`environments.ts`).
 */
export const EnvironmentRow = Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    description: Schema.optionalKey(Schema.String),
    config: CloudConfig,
    computer: ComputerSpec,
    hosting: Schema.Literals(HOSTINGS),
    metadata: Metadata,
    /** 비밀은 이름 · 호스트 · 헤더만 온다. 값은 어느 창구도 돌려주지 않는다 */
    secrets: Schema.Struct({
        env_vars: Schema.Array(Schema.Struct({ name: Schema.String })),
        network: Schema.Array(Schema.Struct({ host: Schema.String, header: Schema.String })),
    }),
    isDefault: Schema.Boolean,
    createdAt: Schema.String,
    updatedAt: Schema.String,
    archivedAt: Schema.optionalKey(Schema.String),
});

export type EnvironmentRow = typeof EnvironmentRow.Type;

const DeploymentLine = Schema.Struct({ id: Schema.String, name: Schema.String, agentId: Schema.optionalKey(Schema.String), status: Schema.Literals(["active", "paused", "archived"]) });

/** 상세. 호출한 사람의 환경만 온다(남의 환경은 404). 볼 수 있으면 곧 내 것이라 모든 칸을 고친다(2026-11-19) */
export const EnvironmentDetail = Schema.Struct({ environment: EnvironmentRow, deployments: Schema.Array(DeploymentLine) });

export type EnvironmentDetail = typeof EnvironmentDetail.Type;

const Issue = Schema.Struct({
    kind: Schema.Literals([
        "empty_name", "name_too_long", "description_too_long", "packages_need_package_managers", "empty_package", "invalid_host", "duplicate_host",
        "invalid_vcpus", "invalid_app_id", "duplicate_app", "hosting_locked", "empty_metadata_key", "invalid_metadata_key", "duplicate_metadata_key",
        "metadata_value_too_long", "too_many_metadata", "invalid_env_name", "reserved_env_name", "duplicate_env_name", "invalid_secret_host",
        "duplicate_secret_host", "invalid_secret_header", "missing_secret_value", "secret_value_too_long", "too_many_secrets",
    ]),
    at: Schema.String,
});

export const listEnvironments = async (): Promise<ReadonlyArray<EnvironmentRow> | undefined> => read(Schema.Array(EnvironmentRow), paths.environmentsApi());

export const environmentDetail = (id: string): Promise<EnvironmentDetail | undefined> => read(EnvironmentDetail, paths.environmentApi(id));

export type EnvironmentSave =
    | { readonly kind: "saved"; readonly environment: EnvironmentRow }
    | { readonly kind: "invalid"; readonly issues: ReadonlyArray<EnvironmentIssue> }
    | { readonly kind: "failed"; readonly error: string };

/**
 * 환경을 만들거나 고친 창구의 답(상태 · 몸)을 화면의 갈래로 읽는다. 400 에 고칠 곳(`issues`)이 실렸으면 `invalid`, 환경이 오면 `saved`,
 * 그 밖에는 창구가 적은 이유(없으면 기본 글)로 `failed` 다. Server Action(`(app)/_lib/environmentActions.ts`)이 쓴다.
 */
export const environmentSaveOf = (status: number, body: unknown): EnvironmentSave =>
{
    if (status === 400)
    {
        const decoded = Schema.decodeUnknownOption(Schema.Struct({ issues: Schema.Array(Issue) }))(body);

        if (Option.isSome(decoded))
        {
            return { kind: "invalid", issues: decoded.value.issues };
        }
    }

    const saved = status >= 200 && status < 300 ? Schema.decodeUnknownOption(EnvironmentRow)(body) : Option.none();

    if (Option.isSome(saved))
    {
        return { kind: "saved", environment: saved.value };
    }

    const reason = Schema.decodeUnknownOption(Schema.Struct({ error: Schema.String }))(body);

    return { kind: "failed", error: Option.isSome(reason) ? reason.value.error : "저장하지 못했어요. 다시 해 주세요." };
};

/* 환경 만들기 · 고치기 · 보관은 Server Action 이다(`(app)/_lib/environmentActions.ts`, 2026-11-12) */

const Spec = Schema.Struct({ config: CloudConfig, computer: ComputerSpec });

const Drift = Schema.Literals(["current", "changed", "moved", "none"]);

/** 고용한 에이전트의 컴퓨터: 고용한 에이전트가 지금 가리키는 환경과, 컴퓨터가 실행된 설정과, 둘이 맞는지. 환경의 주인에게만 온다 */
const FullComputerView = Schema.Struct({
    kind: Schema.Literal("full"),
    environment: EnvironmentRow,
    computer: Schema.optionalKey(Schema.Struct({
        environmentId: Schema.String,
        host: Schema.Literal("local"),
        location: Schema.String,
        status: Schema.Literals(["running", "stopped"]),
        /** 뜬 설정. 그 설정을 띄운 환경이 내 것일 때만 온다(남의 환경으로 뜬 컴퓨터를 내 환경으로 옮긴 뒤에는 없다, 2026-11-19) */
        spec: Schema.optionalKey(Spec),
        bootedAt: Schema.String,
        updatedAt: Schema.String,
    })),
    drift: Drift,
    changed: Schema.Array(Schema.Literals(["networking", "packages", "resources", "app_credentials"])),
    /** 컴퓨터가 뜬 환경의 이름. 고용한 에이전트가 다른 환경으로 옮겨 갔을 때 적는다 */
    bootedFrom: Schema.optionalKey(Schema.String),
});

/** 다른 사람의 환경을 쓰는 고용한 에이전트의 컴퓨터. 환경의 이름과 옛 설정인지만 온다(2026-11-19) */
const OthersComputerView = Schema.Struct({ kind: Schema.Literal("others"), environment: Schema.Struct({ name: Schema.String }), drift: Drift });

export const ComputerView = Schema.Union([FullComputerView, OthersComputerView]);

export type ComputerView = typeof ComputerView.Type;


/* 컴퓨터 재시작 · 고용한 에이전트의 환경 바꾸기는 Server Action 이다(`(app)/_lib/deploymentActions.ts`) */
