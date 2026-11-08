import { Option, Schema } from "effect";

import { CloudConfig, ComputerSpec, HOSTINGS, Metadata, type EnvironmentDraft, type EnvironmentIssue } from "@os-playground/agents";

import { paths } from "./paths";
import { json, read, send, type Sent } from "./request";

/**
 * 환경과 배포의 컴퓨터 창구를 부르는 함수들. 받은 JSON 은 Schema 로 읽는다.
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

const DeploymentLine = Schema.Struct({ id: Schema.String, name: Schema.String, agentId: Schema.String, status: Schema.Literals(["active", "paused", "archived"]) });

/** 상세. `secretsEditable` 은 부른 사람이 비밀을 바꿀 수 있는지(조직 소유자와 만든 사람)다 */
export const EnvironmentDetail = Schema.Struct({ environment: EnvironmentRow, deployments: Schema.Array(DeploymentLine), secretsEditable: Schema.Boolean });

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

/** 만들거나(`id` 없음) 고친다. 검사에 걸리면 고칠 곳을 돌려준다 */
export const saveEnvironment = async (draft: EnvironmentDraft, id?: string): Promise<EnvironmentSave> =>
{
    const init = json(id === undefined ? "POST" : "PATCH", draft);
    const url = id === undefined ? paths.environmentsApi() : paths.environmentApi(id);

    try
    {
        const response = await fetch(url, init);
        const body: unknown = await response.json().catch(() => null);

        if (response.status === 400)
        {
            const decoded = Schema.decodeUnknownOption(Schema.Struct({ issues: Schema.Array(Issue) }))(body);

            if (Option.isSome(decoded))
            {
                return { kind: "invalid", issues: decoded.value.issues };
            }
        }

        const saved = response.ok ? Schema.decodeUnknownOption(EnvironmentRow)(body) : Option.none();

        if (Option.isSome(saved))
        {
            return { kind: "saved", environment: saved.value };
        }

        const reason = Schema.decodeUnknownOption(Schema.Struct({ error: Schema.String }))(body);

        return { kind: "failed", error: Option.isSome(reason) ? reason.value.error : "저장하지 못했어요. 다시 해 주세요." };
    }
    catch
    {
        return { kind: "failed", error: "연결이 끊겼어요. 잠시 뒤 다시 해 주세요." };
    }
};

export const archiveEnvironment = (id: string): Promise<Sent<EnvironmentRow>> => send(EnvironmentRow, paths.environmentArchiveApi(id), { method: "POST" });

export const deleteEnvironment = (id: string): Promise<Sent<{ readonly deleted: true }>> =>
    send(Schema.Struct({ deleted: Schema.Literal(true) }), paths.environmentApi(id), { method: "DELETE" });

const Spec = Schema.Struct({ config: CloudConfig, computer: ComputerSpec });

/** 배포의 컴퓨터: 배포가 지금 가리키는 환경과, 컴퓨터가 뜬 설정과, 둘이 맞는지 */
export const ComputerView = Schema.Struct({
    environment: EnvironmentRow,
    computer: Schema.optionalKey(Schema.Struct({
        environmentId: Schema.String,
        host: Schema.Literal("local"),
        location: Schema.String,
        status: Schema.Literals(["running", "stopped"]),
        spec: Spec,
        bootedAt: Schema.String,
        updatedAt: Schema.String,
    })),
    drift: Schema.Literals(["current", "changed", "moved", "none"]),
    changed: Schema.Array(Schema.Literals(["networking", "packages", "resources", "app_credentials"])),
    /** 컴퓨터가 뜬 환경의 이름. 배포가 다른 환경으로 옮겨 갔을 때 적는다 */
    bootedFrom: Schema.optionalKey(Schema.String),
});

export type ComputerView = typeof ComputerView.Type;

export const computerView = (deploymentId: string): Promise<ComputerView | undefined> => read(ComputerView, paths.deploymentComputerApi(deploymentId));

/** 지금 환경의 설정으로 컴퓨터를 다시 띄운다 */
export const restartComputer = (deploymentId: string): Promise<Sent<ComputerView>> => send(ComputerView, paths.deploymentComputerApi(deploymentId), json("POST", { action: "restart" }));

/** 배포가 가리키는 환경을 바꾼다 */
export const setDeploymentEnvironment = (deploymentId: string, environmentId: string): Promise<Sent<{ readonly id: string }>> =>
    send(Schema.Struct({ id: Schema.String }), paths.deploymentApi(deploymentId), json("PATCH", { environmentId }));
