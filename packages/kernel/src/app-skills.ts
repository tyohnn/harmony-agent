import type { AppInstallation } from "@os-playground/apps";

import type { KernelConfig } from "./config";
import { myInstallations } from "./installations";

/** 앱에 든 스킬 하나의 요약. 앱의 묶음(`skills/<이름>/SKILL.md`)에서 읽은 이름과 설명이다 */
export interface AppSkillSummary
{
    readonly name: string;
    readonly description: string;
}

/**
 * 설치가 가리키는 패키지의 버전. 스토어의 목록으로 설치했거나(`listing`) 써 보는 버전으로 설치한(`version`) 앱만 묶음이 있다.
 * 매니페스트로 설치한 앱 · 카탈로그 커넥터는 묶음이 없다. 세션이 싣는 스킬(`skillPlugins`)과 화면이 보이는 스킬이 이 하나를 함께 읽는다.
 */
export const installedVersionId = (source: AppInstallation["source"]): string | undefined =>
    source?.kind === "listing" || source?.kind === "version" ? source.versionId : undefined;

/**
 * 이 조직이 설치한 앱마다 그 앱에 든 스킬. 앱 번호를 키로 하고, 스킬이 없는 앱은 싣지 않는다.
 *
 * ⚠ 앱에 든 스킬은 앱 개발자의 것이라 조직이 고치지 못한다. 화면은 읽기 전용으로 보인다. 조직이 고치는 스킬은 독립 스킬(`org-skills.ts`)이다.
 * ⚠ 스킬은 지금 게시된 버전이 아니라 **설치한 버전**의 묶음에서 읽는다(`installedVersionId`).
 */
export const appSkills = async (config: KernelConfig): Promise<Readonly<Record<string, ReadonlyArray<AppSkillSummary>>>> =>
{
    const rows = await myInstallations(config);
    const pairs = await Promise.all(rows.map(async (row): Promise<ReadonlyArray<readonly [string, ReadonlyArray<AppSkillSummary>]>> =>
    {
        const versionId = installedVersionId(row.source);
        const version = versionId === undefined ? undefined : await config.store.getVersion(versionId);
        const skills = (version?.read.skills ?? []).map((skill) => ({ name: skill.name, description: skill.description }));

        return skills.length === 0 ? [] : [[row.manifest.id, skills]];
    }));

    return Object.fromEntries(pairs.flat());
};
