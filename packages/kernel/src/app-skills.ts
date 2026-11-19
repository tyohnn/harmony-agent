import type { AppInstallation, AppVersion } from "@os-playground/apps";

import type { KernelConfig } from "./config";
import { myInstallations } from "./installations";

/** 앱에 든 스킬 하나의 요약. 앱의 묶음(`skills/<이름>/SKILL.md`)에서 읽은 이름과 설명이다 */
export interface AppSkillSummary
{
    readonly name: string;
    readonly description: string;
}

/**
 * 설치가 가리키는 패키지의 버전. 스토어의 목록으로 설치했거나(`listing`) 써 보는 버전으로 설치한(`version`) 앱만 DB 의 버전이 있다.
 * 세션이 싣는 스킬(`skillPlugins`) · 켜기의 후보 · 화면이 보이는 스킬은 이 판정을 감싼 `installedPackage` 하나를 함께 읽는다.
 */
export const installedVersionId = (source: AppInstallation["source"]): string | undefined =>
    source?.kind === "listing" || source?.kind === "version" ? source.versionId : undefined;

/** 설치가 실은 패키지: 읽은 묶음 · ZIP 의 해시 · 스킬의 글 */
export type InstalledPackage = Pick<AppVersion, "read" | "hash" | "skillFiles">;

/**
 * 설치가 가리키는 패키지. 스토어의 버전 · 써 보는 버전은 DB 의 버전에서, 사람이 올린 플러그인(`upload`, 2026-11-18)은 줄에 함께 둔 것에서 읽는다.
 * 그 밖의 앱(커넥터 · 커스텀 커넥터 · 조직 앱)은 패키지가 없다.
 */
export const installedPackage = async (source: AppInstallation["source"], config: Pick<KernelConfig, "store">): Promise<InstalledPackage | undefined> =>
{
    if (source?.kind === "upload")
    {
        return { read: source.read, hash: source.hash, skillFiles: source.skillFiles };
    }

    const versionId = installedVersionId(source);

    return versionId === undefined ? undefined : config.store.getVersion(versionId);
};

/**
 * 이 조직이 설치한 앱마다 그 앱에 든 스킬. 앱 번호를 키로 하고, 스킬이 없는 앱은 싣지 않는다.
 *
 * ⚠ 앱에 든 스킬은 앱 개발자의 것이라 조직이 고치지 못한다. 화면은 읽기 전용으로 보인다. 조직이 고치는 스킬은 독립 스킬(`org-skills.ts`)이다.
 * ⚠ 스킬은 지금 게시된 버전이 아니라 **설치한 버전**의 묶음에서 읽는다(`installedPackage`).
 */
export const appSkills = async (config: KernelConfig): Promise<Readonly<Record<string, ReadonlyArray<AppSkillSummary>>>> =>
{
    const rows = await myInstallations(config);
    const pairs = await Promise.all(rows.map(async (row): Promise<ReadonlyArray<readonly [string, ReadonlyArray<AppSkillSummary>]>> =>
    {
        const installed = await installedPackage(row.source, config);
        const skills = (installed?.read.skills ?? []).map((skill) => ({ name: skill.name, description: skill.description }));

        return skills.length === 0 ? [] : [[row.manifest.id, skills]];
    }));

    return Object.fromEntries(pairs.flat());
};
