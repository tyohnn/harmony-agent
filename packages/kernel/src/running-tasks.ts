import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";

/**
 * 실행되는 턴에서 SDK 가 알려 준 작업(셸 명령 · 하위 에이전트 · 모니터)을 기억한다. 사이드 패널의 멈춤 버튼이 줄의 번호로 작업을 찾는다.
 *
 * ⚠ **줄의 번호는 작업 번호이거나 도구 호출의 번호다.** 백그라운드 작업의 줄은 SDK 의 작업 번호를, 앞에서 호출한 하위 에이전트와
 *    셸 명령의 줄은 그 도구 호출의 번호를 쓴다(`@os-playground/session` 의 `backgroundRows`). 둘을 잇는 것은 `task_started` 다.
 * ⚠ 작업 목록(`background_tasks_changed`)에서 빠졌다고 삭제하지 않는다. 그 목록에는 앞에서 실행되는 작업이 없어서, 빠진 것이 끝난
 *    것인지 앞에서 실행되는 것인지 알 수 없다. 끝은 `task_notification` 과 끝난 상태의 `task_updated` 로만 안다.
 */
export interface RunningTasks
{
    readonly observe: (message: SDKMessage) => void;
    /** 작업 번호나 그 작업을 실행한 도구 호출의 번호로 실행되는 작업의 번호를 찾는다. 모르거나 끝난 작업이면 `undefined` */
    readonly resolve: (id: string) => string | undefined;
}

const ENDED: ReadonlySet<string> = new Set(["completed", "failed", "killed"]);

export const runningTasks = (): RunningTasks =>
{
    const running = new Set<string>();
    const byToolUse = new Map<string, string>();

    const end = (taskId: string): void =>
    {
        running.delete(taskId);

        for (const [toolUseId, owner] of byToolUse)
        {
            if (owner === taskId)
            {
                byToolUse.delete(toolUseId);
            }
        }
    };

    return {
        observe: (message) =>
        {
            if (message.type !== "system")
            {
                return;
            }

            switch (message.subtype)
            {
                case "task_started":
                    running.add(message.task_id);

                    if (message.tool_use_id !== undefined)
                    {
                        byToolUse.set(message.tool_use_id, message.task_id);
                    }

                    break;
                case "background_tasks_changed":
                    message.tasks.forEach((task) => running.add(task.task_id));
                    break;
                case "task_notification":
                    end(message.task_id);
                    break;
                case "task_updated":
                    if (message.patch.status !== undefined && ENDED.has(message.patch.status))
                    {
                        end(message.task_id);
                    }

                    break;
                default:
                    break;
            }
        },
        resolve: (id) =>
        {
            const taskId = running.has(id) ? id : byToolUse.get(id);

            return taskId !== undefined && running.has(taskId) ? taskId : undefined;
        },
    };
};
