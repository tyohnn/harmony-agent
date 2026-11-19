import { SKILL_CONTENT_LIMIT, SKILL_ENTRY, SKILL_FILE_COUNT_LIMIT } from "@os-playground/agents";
import { Schema } from "effect";

import { addOrgSkillVersion } from "../org-skills";
import { fail, ok } from "./channel";
import { defineTool, type SystemTool } from "./registry";

/**
 * 조직 앱의 스킬(옛 독립 스킬)에 새 버전을 제안하는 시스템 도구(2026-11-06, 사람의 결정, `docs/decisions/2026-11-06-앱과-독립-스킬은-팀-프로젝트-에이전트에-붙인다.md`).
 *
 * ⚠ **제안만 한다.** 에이전트가 올린 버전은 `proposed` 로 서고, 사람(스킬을 만든 사람이나 조직 소유자)이 승인해야 쓰이기 시작한다. 승인 전에는 어느 세션도
 *    싣지 않는다. 승인하거나 거절하는 도구는 두지 않는다.
 * ⚠ **이미 있는 스킬의 새 버전만 낸다.** 스킬을 만드는 일(이름을 정하는 일)은 사람만 한다.
 * ⚠ 호출한 배포된 에이전트의 이름으로 올린다. 모델이 넘긴 값으로 올린 이를 정하지 않는다.
 * ⚠ **버전은 폴더다**(2026-11-07). `files` 로 `SKILL.md` 곁의 글 파일을 함께 낸다. 바이너리는 사람이 화면에서 올린다.
 */
const encoder = new TextEncoder();

export const skillPropose = defineTool({
    name: "skill.propose",
    description: "조직 앱의 스킬에 새 버전을 제안한다. name 은 이미 있는 스킬의 이름(<앱 번호>:<이름> 이나 이름만)이고, content 는 SKILL.md 전체다(맨 앞의 name 은 스킬 이름과 같아야 하고 description 이 있어야 한다). files 는 SKILL.md 곁에 둘 글 파일들이고(경로는 폴더 안의 상대 경로, 예: scripts/run.sh), 주지 않으면 SKILL.md 하나뿐인 폴더다. 제안은 사람이 승인해야 지금 버전이 되고, 그 전에는 어느 세션도 싣지 않는다. 없거나 보관한 스킬이거나 글이 SKILL.md 모양이 아니면 실패한다.",
    input: Schema.Struct({
        name: Schema.String.check(Schema.isMinLength(1)).annotate({ description: "이미 있는 조직 앱 스킬의 이름. <앱 번호>:<이름> 이나 이름만(소문자 · 숫자 · 하이픈)" }),
        content: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(SKILL_CONTENT_LIMIT)).annotate({ description: "SKILL.md 전체. 맨 앞 frontmatter 에 name 과 description 을 적는다" }),
        files: Schema.optionalKey(Schema.Array(Schema.Struct({
            path: Schema.String.check(Schema.isMinLength(1)).annotate({ description: "폴더 안의 상대 경로. / 로 나누고 SKILL.md 는 넣지 않는다" }),
            content: Schema.String.annotate({ description: "파일의 글 전체(UTF-8)" }),
        })).check(Schema.isMaxLength(SKILL_FILE_COUNT_LIMIT - 1))).annotate({ description: "SKILL.md 곁에 둘 글 파일들" }),
    }),
    access: "deployment",
    readOnly: false,
    run: async (input, caller, config) =>
    {
        // ⚠ 세션이 보는 이름은 `<앱 번호>:<이름>` 이다(2026-11-16). 이름만 받아도 찾는다. 스토어 · 커넥터 앱의 스킬은 조직의 스킬이 아니라 찾지 못한다
        const at = input.name.indexOf(":");
        const appId = at > 0 ? input.name.slice(0, at) : undefined;
        const name = at > 0 ? input.name.slice(at + 1) : input.name;
        const skill = (await config.store.listSkills(config.tenantId, { archived: false })).find((each) => each.name === name && (appId === undefined || each.appId === appId));

        if (skill === undefined)
        {
            return fail("그 이름의 스킬을 찾지 못했어요. 스킬은 사람이 먼저 만들어야 해요.");
        }

        if (input.files?.some((file) => file.path === SKILL_ENTRY) === true)
        {
            return fail("SKILL.md 는 content 에 적어 주세요. files 에는 곁에 둘 파일만 넣어요.");
        }

        const upload = input.files === undefined || input.files.length === 0
            ? input.content
            : [{ path: SKILL_ENTRY, bytes: encoder.encode(input.content) }, ...input.files.map((file) => ({ path: file.path, bytes: encoder.encode(file.content) }))];
        const outcome = await addOrgSkillVersion(skill.id, upload, config, { type: "instance", instanceId: caller.instanceId });

        return outcome.ok
            ? ok({ skill: `${skill.appId}:${skill.name}`, version: outcome.value.version, status: outcome.value.status, note: "사람이 승인하면 쓰이기 시작해요. 그 전에는 쓰이지 않아요." })
            : fail(outcome.reason);
    },
});

export const SKILL_TOOLS: ReadonlyArray<SystemTool> = [skillPropose];
