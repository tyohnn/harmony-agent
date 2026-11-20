import { toast } from "@os-playground/ui/components/toast";

import type { ConfirmCopy } from "@/components/list/ResourceTable";
import { archiveAgentAction } from "@/app/(app)/_lib/agentActions";

/**
 * 에이전트 보관의 확인 글과 실행. 목록의 줄 메뉴 · 일괄 띠와 상세의 `···` 가 함께 쓴다.
 *
 * ⚠ 보관은 끝이라 되돌리는 길이 없다. 보관한 에이전트로는 새 세션을 열 수 없고 고칠 수도 없다. 그 에이전트의 고용한 에이전트는 상태를 그대로 두고,
 *    일정이 실행할 때 세션을 열지 못해 스스로 멈춘다(`packages/kernel/src/instances.ts` 머리).
 */
export const archiveCopy = (names: ReadonlyArray<string>): ConfirmCopy => ({
    title: names.length === 1 ? "에이전트 보관" : `에이전트 ${names.length}개 보관`,
    description: names.length === 1
        ? `「${names[0]}」 에이전트를 보관할까요? 보관하면 새 세션을 열 수 없고 고칠 수도 없어요. 프로젝트의 트리거도 이 에이전트를 실행하지 않아요.`
        : "선택한 에이전트를 보관할까요? 보관하면 새 세션을 열 수 없고 고칠 수도 없어요. 프로젝트의 트리거도 이 에이전트들을 실행하지 않아요.",
    action: "보관",
});

/** 에이전트를 보관하고 결과를 토스트로 알린다. 하나라도 보관했으면 `true` 다. 화면은 액션이 서버를 다시 그리게 한다 */
export const archiveAgents = async (ids: ReadonlyArray<string>): Promise<boolean> =>
{
    const results = await Promise.all(ids.map((id) => archiveAgentAction(id)));
    const done = results.filter((result) => result.ok).length;

    if (done > 0)
    {
        toast.add({ title: done === 1 ? "에이전트를 보관했어요" : `에이전트 ${done}개를 보관했어요`, type: "success" });
    }

    if (done < ids.length)
    {
        toast.add({ title: "보관하지 못한 에이전트가 있어요", description: "잠시 뒤 다시 해 주세요.", type: "error" });
    }

    return done > 0;
};
