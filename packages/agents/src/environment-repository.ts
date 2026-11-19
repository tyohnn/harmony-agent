import { Schema } from "effect";

/**
 * 환경의 저장소(2026-11-08). 배포된 에이전트의 작업 폴더를 본보기 대신 이 저장소로 펼친다.
 *
 * ⚠ **환경에는 좌표만 적는다**(owner · name · branch). 연결 · 토큰 · 사람은 적지 않는다. 저장소는 조직이 깃허브 앱을 설치하며 선택한 것이고,
 *    받는 토큰은 그 설치의 것이라 사람에 매이지 않는다. 사람의 깃허브 연결로 선택하면 환경 → 배포된 에이전트 → 프로젝트 → 들어온 사람마다 「봐도 되나」를
 *    따지게 되어 그 길을 막았다(`docs/decisions/2026-11-08-환경의-저장소는-조직이-설치한-깃허브-앱에서-선택하고-좌표만-적는다.md`).
 * ⚠ **Managed Agents 의 `config` 에 섞지 않는다.** 우리 칸 `computer` 안에 둔다.
 * ⚠ 브랜치를 비우면 저장소의 기본 브랜치다. 이름 규칙은 깃허브와 git(`git check-ref-format`)의 것을 좁게 옮겼다.
 */
export const RepositorySource = Schema.Struct({
    type: Schema.Literal("github"),
    owner: Schema.String,
    name: Schema.String,
    branch: Schema.optionalKey(Schema.String),
});

export type RepositorySource = typeof RepositorySource.Type;

/** 깃허브 계정 이름. 영문 · 숫자 · `-` 이고 39자까지이며, `-` 로 시작 · 끝나거나 두 번 잇지 않는다 */
const OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;

/** 깃허브 저장소 이름. 영문 · 숫자 · `. _ -` 이고 100자까지다. `.` 과 `..` 은 받지 않는다 */
const NAME = /^[A-Za-z0-9._-]{1,100}$/;

export const validRepositoryOwner = (owner: string): boolean => OWNER.test(owner);

export const validRepositoryName = (name: string): boolean => NAME.test(name) && name !== "." && name !== "..";

/** git 이 받지 않는 글자: 빈칸 · `~ ^ : ? * [ \` */
const BAD_REF_CHAR = /[\s~^:?*[\\]/;

/** 제어 문자(0x00–0x1f · 0x7f)가 들었는지 */
const hasControl = (text: string): boolean => [...text].some((char) => (char.codePointAt(0) ?? 0) < 0x20 || char === "\u007f");

/** 브랜치 이름. `git check-ref-format --branch` 의 규칙을 좁게 옮겼다 */
export const validBranch = (branch: string): boolean =>
    branch !== ""
    && branch !== "@"
    && !BAD_REF_CHAR.test(branch)
    && !hasControl(branch)
    && !branch.startsWith("-")
    && !branch.startsWith("/")
    && !branch.endsWith("/")
    && !branch.endsWith(".")
    && !branch.endsWith(".lock")
    && !branch.includes("..")
    && !branch.includes("//")
    && !branch.includes("@{")
    && branch.split("/").every((part) => !part.startsWith("."));

export type RepositoryIssueKind = "invalid_repository";

export interface RepositoryIssue
{
    readonly kind: RepositoryIssueKind;
    readonly at: string;
}

/** 저장소 좌표의 고칠 곳. `at` 은 환경 안의 자리다 */
export const repositoryIssues = (repository: RepositorySource | undefined): ReadonlyArray<RepositoryIssue> =>
{
    if (repository === undefined)
    {
        return [];
    }

    const at = (part: string): RepositoryIssue => ({ kind: "invalid_repository", at: `computer.repository.${part}` });

    return [
        ...(validRepositoryOwner(repository.owner) ? [] : [at("owner")]),
        ...(validRepositoryName(repository.name) ? [] : [at("name")]),
        ...(repository.branch === undefined || validBranch(repository.branch) ? [] : [at("branch")]),
    ];
};

/** 화면과 커밋 메시지에 적는 한 줄. `owner/name` 이고 브랜치를 선택했으면 `@branch` 를 붙인다 */
export const repositoryLabel = (repository: RepositorySource): string =>
    `${repository.owner}/${repository.name}${repository.branch === undefined ? "" : `@${repository.branch}`}`;
