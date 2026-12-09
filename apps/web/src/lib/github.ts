import { Schema } from "effect";

/**
 * 조직의 깃허브 앱 설치(2026-11-08)의 창구 답과 화면의 글. 앱 › 깃허브의 「깃허브 앱」과 환경 양식의 「저장소」 칸이 함께 읽는다.
 */
export const GithubStatus = Schema.Struct({
    enabled: Schema.Boolean,
    canManage: Schema.Boolean,
    installation: Schema.optionalKey(Schema.Struct({ account: Schema.String, accountType: Schema.String, installedAt: Schema.String })),
});

export type GithubStatus = typeof GithubStatus.Type;

export const InstalledRepository = Schema.Struct({ owner: Schema.String, name: Schema.String, defaultBranch: Schema.String, private: Schema.Boolean });

export type InstalledRepository = typeof InstalledRepository.Type;

export const RepositoryList = Schema.Union([
    Schema.Struct({ kind: Schema.Literal("listed"), account: Schema.String, repositories: Schema.Array(InstalledRepository) }),
    Schema.Struct({ kind: Schema.Literals(["off", "not_installed", "uninstalled", "failed"]) }),
]);

export type RepositoryList = typeof RepositoryList.Type;

export const DeleteResult = Schema.Struct({ removed: Schema.Boolean });

/** 설치 콜백이 돌려준 결과(`?result=`)마다 화면에 보일 말. 붙였으면 목록이 보여 말하지 않는다 */
const RESULTS: Readonly<Record<string, { readonly tone: "error" | "info"; readonly text: string }>> = {
    off: { tone: "error", text: "지금은 깃허브를 연결할 수 없어요. 운영자에게 알려 주세요." },
    forbidden: { tone: "error", text: "조직 소유자만 깃허브 앱을 설치할 수 있어요." },
    bad_state: { tone: "error", text: "설치 화면을 연 지 오래됐어요. 다시 설치해 주세요." },
    not_yours: { tone: "error", text: "내 깃허브 계정에서 관리할 수 없는 앱이에요. 내가 관리하는 계정에 설치한 뒤 다시 연결해 주세요." },
    taken: { tone: "error", text: "이 깃허브 계정은 이미 다른 조직에 연결돼 있어요. 그 조직에서 연결을 끊은 뒤 다시 설치해 주세요." },
    failed: { tone: "error", text: "깃허브에 연결하지 못했어요. 잠시 뒤 다시 설치해 주세요." },
};

export const resultMessage = (result: string | null): { readonly tone: "error" | "info"; readonly text: string } | undefined =>
    result === null ? undefined : RESULTS[result];

/** 「owner/name」 */
export const repositoryKey = (repository: Pick<InstalledRepository, "owner" | "name">): string => `${repository.owner}/${repository.name}`;
