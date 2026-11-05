import type { SessionEvent, TimedEvent } from "./events";

/**
 * 백그라운드 작업 곁칸의 줄. 실물 앱은 이 곁칸에 셸 명령(앞에서 돈 것도)과 백그라운드 작업 · 하위 에이전트를 모두 걸린 시간과 함께 보인다
 * (2026-11-05 화면 사진: 「완료 43」 아래 「Rerun agents and recorded specs three times · 1분 27초」).
 *
 * ⚠ 시각은 사건의 `at`(세션을 연 때부터 지난 밀리초)이다. 걸린 시간은 그 차이로 잰다.
 */
export interface BackgroundRow
{
    readonly id: string;
    /** 줄의 글. 셸 명령이면 `description`(없으면 명령), 작업이면 SDK 가 준 설명 */
    readonly label: string;
    readonly kind: "command" | "task" | "agent";
    readonly status: "running" | "done" | "failed" | "stopped";
    readonly startedAt: number;
    readonly endedAt?: number;
    /** 셸 명령의 글 그대로. 줄을 펼치면 보인다 */
    readonly command?: string;
    /** 끝난 셸 명령의 출력. 줄을 펼치면 보인다 */
    readonly output?: string;
    readonly subagentType?: string;
    /** 하위 에이전트 줄이면 그 에이전트가 띄운 셸 명령 · 작업. 곁칸에서 그 줄 아래 아코디언으로 접힌다 */
    readonly children?: BackgroundRows;
}

export interface BackgroundRows
{
    readonly running: ReadonlyArray<BackgroundRow>;
    readonly done: ReadonlyArray<BackgroundRow>;
}

/** 줄을 짓는 동안에만 고쳐 쓰는 모양이다. 밖으로는 읽기 전용(`BackgroundRow`)으로 내보낸다 */
type Draft = { -readonly [K in keyof BackgroundRow]: BackgroundRow[K] };

type Called = Extract<SessionEvent, { kind: "tool.called" }>;

type Listed = Extract<SessionEvent, { kind: "tasks.background" }>;

/** 끝난 셸 명령의 출력은 여기까지만 든다. 곁칸에서 펼쳐 보는 글이라 전부 들 까닭이 없고, 사건을 접을 때마다 복사된다 */
const OUTPUT_LIMIT = 4000;

/** 앞에서 부르는 하위 에이전트의 도구다. SDK 의 판에 따라 이름이 `Task` 이거나 `Agent` 다 */
const AGENT_TOOLS: ReadonlySet<string> = new Set(["Task", "Agent"]);

const textOf = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined);

/**
 * 도구 호출 하나로 곁칸의 줄을 만든다. 셸 명령과 앞에서 부른 하위 에이전트만 줄이 된다.
 *
 * ⚠ **백그라운드로 띄운 호출(`run_in_background`)은 여기서 줄을 만들지 않는다.** 도구의 답은 띄우자마자 오므로 그 답으로
 *    끝을 재면 걸린 시간이 0 초가 된다. 그 작업의 줄은 SDK 의 작업 목록(`tasks.background`)이 만든다.
 */
const callRow = (at: number, event: Called): Draft | undefined =>
{
    const { input } = event;

    if (input["run_in_background"] === true)
    {
        return undefined;
    }

    if (event.name === "Bash")
    {
        const command = textOf(input["command"]);

        return command === undefined ? undefined : { id: event.toolUseId, label: textOf(input["description"]) ?? command, kind: "command", status: "running", startedAt: at, command };
    }

    if (AGENT_TOOLS.has(event.name))
    {
        const subagentType = textOf(input["subagent_type"]);

        return {
            id: event.toolUseId,
            label: textOf(input["description"]) ?? event.name,
            kind: "agent",
            status: "running",
            startedAt: at,
            ...(subagentType === undefined ? {} : { subagentType }),
        };
    }

    return undefined;
};

/** 백그라운드로 띄운 셸 명령이다. 작업 목록에 같은 설명의 작업이 처음 보이면 그 줄이 명령을 가져간다 */
interface Launched
{
    readonly label: string;
    readonly command: string;
}

const launchedOf = (event: Called): Launched | undefined =>
{
    const command = textOf(event.input["command"]);

    return event.name === "Bash" && event.input["run_in_background"] === true && command !== undefined
        ? { label: textOf(event.input["description"]) ?? command, command }
        : undefined;
};

const taskRow = (at: number, task: Listed["tasks"][number], command: string | undefined): Draft => ({
    id: task.id,
    label: task.description,
    kind: task.type === "local_agent" ? "agent" : "task",
    status: "running",
    startedAt: at,
    ...(command === undefined ? {} : { command }),
    ...(task.subagentType === undefined ? {} : { subagentType: task.subagentType }),
});

/** 끝난 줄의 차례를 정한다. 늦게 끝난 것이 위이고, 같은 때 끝났으면 늦게 시작한 것이 위다(멈출 때는 도는 줄이 한꺼번에 끝난다) */
const byLatestEnd = (a: BackgroundRow, b: BackgroundRow): number => (b.endedAt ?? 0) - (a.endedAt ?? 0) || b.startedAt - a.startedAt;

/**
 * 사건에서 곁칸의 줄을 짓는다. 도는 것과 끝난 것을 나누고, 끝난 것은 늦게 끝난 것이 위다.
 *
 * ⚠ **작업 목록(`tasks.background`)은 받을 때마다 통째로 바꾼다.** 처음 보인 때가 그 작업의 시작이고, 다음 목록에서 빠진 때가
 *    끝이다. SDK 는 작업이 어떻게 끝났는지를 이 목록에 싣지 않으므로 빠진 작업은 모두 「끝남」이다.
 * ⚠ **답이 끝나도(`session.finished`) 줄을 끝내지 않는다.** SDK 는 백그라운드 작업이 끝날 때까지 흐름을 열어 두고, 작업이 끝나면
 *    두 번째 결과를 낸다(2026-11-05 녹취 `20261105-002634.jsonl`). 차례를 멈추거나(`turn.interrupted`) 세션이 실패하면
 *    (`session.failed`) 도는 줄을 모두 그때 「멈춤」으로 끝낸다. 그 뒤에 늦게 온 답은 줄을 바꾸지 않는다.
 * ⚠ 도구 호출로 만든 줄의 번호는 그 호출의 번호(`toolUseId`)이고 작업 목록으로 만든 줄의 번호는 SDK 의 작업 번호다. 둘을 다른 표에 둔다.
 */
export const backgroundRows = (events: ReadonlyArray<TimedEvent>): BackgroundRows =>
{
    const calls = new Map<string, Draft>();
    const tasks = new Map<string, Draft>();
    const launched: Array<Launched> = [];

    const stopAll = (at: number): void =>
    {
        for (const row of [...calls.values(), ...tasks.values()])
        {
            if (row.status === "running")
            {
                row.status = "stopped";
                row.endedAt = at;
            }
        }
    };

    const claim = (label: string): string | undefined =>
    {
        const index = launched.findIndex((entry) => entry.label === label);

        return index === -1 ? undefined : launched.splice(index, 1)[0]?.command;
    };

    for (const { at, event } of events)
    {
        switch (event.kind)
        {
            case "tool.called":
            {
                const row = callRow(at, event);
                const background = launchedOf(event);

                if (row !== undefined)
                {
                    calls.set(row.id, row);
                }

                if (background !== undefined)
                {
                    launched.push(background);
                }

                break;
            }
            case "tool.returned":
            {
                const row = calls.get(event.toolUseId);

                if (row !== undefined && row.status === "running")
                {
                    row.status = event.isError ? "failed" : "done";
                    row.endedAt = at;

                    if (row.kind === "command")
                    {
                        row.output = event.output.slice(0, OUTPUT_LIMIT);
                    }
                }

                break;
            }
            case "tasks.background":
            {
                const live = new Set(event.tasks.map((task) => task.id));

                for (const row of tasks.values())
                {
                    if (row.status === "running" && !live.has(row.id))
                    {
                        row.status = "done";
                        row.endedAt = at;
                    }
                }

                for (const task of event.tasks)
                {
                    if (!tasks.has(task.id))
                    {
                        tasks.set(task.id, taskRow(at, task, claim(task.description)));
                    }
                }

                break;
            }
            case "turn.interrupted":
            case "session.failed":
                stopAll(at);
                break;
            default:
                break;
        }
    }

    const rows: ReadonlyArray<BackgroundRow> = [...calls.values(), ...tasks.values()];

    return {
        running: rows.filter((row) => row.status === "running").sort((a, b) => a.startedAt - b.startedAt),
        done: rows.filter((row) => row.status !== "running").sort(byLatestEnd),
    };
};
