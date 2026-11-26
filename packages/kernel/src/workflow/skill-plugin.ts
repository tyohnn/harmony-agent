import { createHash } from "node:crypto";
import { join } from "node:path";

import type { SkillPlugin } from "../app-bundles";
import { ensurePlugin } from "../plugin-folder";

import { WORKFLOW_SKILL_FILES, WORKFLOW_SKILL_NAME } from "./skill";

/**
 * 하모니가 기본으로 싣는 스킬의 플러그인(2026-11-26). 플러그인 이름이 `harmony` 라서 SDK 는 `harmony:workflow` 로 부른다.
 *
 * ⚠ 글은 커널에 든 것(`skill.ts`) 그대로다. 폴더는 글의 해시마다 하나이고, 싣기 전마다 디스크와 견줘 바뀌었으면 다시 짓는다(`ensurePlugin`).
 *   글을 고친 배포의 옛 폴더는 지우지 않는다. 폴더 하나가 수십 KB 이고, 앱 스킬의 폴더(`app-bundles.ts` 의 `writePlugin`)와 같은 자리 규칙이다.
 * ⚠ 앱 · 조직의 스킬과 달리 켜고 끄는 자리가 없다. 에이전트 정의가 스킬을 골라 적었어도 이 스킬은 함께 싣는다(`withBuiltinSkills`).
 */
export const HARMONY_PLUGIN = "harmony";

export const BUILTIN_SKILLS: ReadonlyArray<string> = [`${HARMONY_PLUGIN}:${WORKFLOW_SKILL_NAME}`];

const encoder = new TextEncoder();

const pluginFiles = (): ReadonlyArray<{ readonly path: string; readonly bytes: Uint8Array }> => [
    ...Object.entries(WORKFLOW_SKILL_FILES).map(([path, body]) => ({ path: `skills/${WORKFLOW_SKILL_NAME}/${path}`, bytes: encoder.encode(body) })),
    { path: ".claude-plugin/plugin.json", bytes: encoder.encode(`${JSON.stringify({ name: HARMONY_PLUGIN, version: "1.0.0", description: "하모니가 기본으로 싣는 스킬" }, null, 2)}\n`) },
];

/** 기본 스킬의 플러그인 폴더를 `<root>/.sessions/plugins/_harmony/<해시>` 에 두고 SDK 에 넘길 모양으로 돌려준다. 폴더를 짓지 못하면 `undefined` 다 */
export const builtinSkillPlugin = (root: string): SkillPlugin | undefined =>
{
    const files = pluginFiles();
    const hash = createHash("sha256");
    for (const file of files)
    {
        hash.update(file.path).update("\0").update(file.bytes).update("\0");
    }

    const dir = join(root, ".sessions", "plugins", "_harmony", hash.digest("hex").slice(0, 16));

    return ensurePlugin(dir, files) ? { type: "local", path: dir, skipMcpDiscovery: true } : undefined;
};

/** 에이전트 정의가 스킬을 골라 적었으면(SDK 의 `skills` 필터) 기본 스킬을 그 목록에 더한다. 고르지 않았으면 그대로 둔다 */
export const withBuiltinSkills = <T extends { readonly skills?: ReadonlyArray<string> }>(definition: T): T =>
    definition.skills === undefined ? definition : { ...definition, skills: [...definition.skills, ...BUILTIN_SKILLS.filter((name) => !definition.skills?.includes(name))] };
