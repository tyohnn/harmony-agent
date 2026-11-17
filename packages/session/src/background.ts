import type { SessionEvent, TimedEvent } from "./events";

/**
 * 백그라운드 작업 사이드 패널의 줄. 실물 앱은 이 사이드 패널에 셸 명령(앞에서 실행된 것도)과 백그라운드 작업 · 하위 에이전트를 모두 걸린 시간과 함께 보인다
 * (2026-11-05 화면 사진: 「완료 43」 아래 「Rerun agents and recorded specs three times · 1분 27초」).
 *
 * ⚠ 시각은 이벤트의 `at`(세션을 연 때부터 지난 밀리초)이다. 걸린 시간은 그 차이로 계산한다.
 */
export interface BackgroundRow
{
    readonly id: string;
    /** 줄의 텍스트. 셸 명령이면 `description`(없으면 명령), 작업이면 SDK 가 준 설명 */
    readonly label: string;
    readonly kind: "command" | "task" | "agent";
    readonly status: "running" | "done" | "failed" | "stopped";
    readonly startedAt: number;
    readonly endedAt?: number;
    /** 셸 명령의 텍스트 그대로. 줄을 펼치면 보인다 */
    readonly command?: string;
    /** 끝난 셸 명령의 출력. 줄을 펼치면 보인다 */
    readonly output?: string;
    readonly subagentType?: string;
    /**
     * 백그라운드로 실행한 하위 에이전트 줄이면 그 에이전트를 호출한 도구 호출의 번호. 그 에이전트의 이벤트가 `parentToolUseId` 로 이 번호를
     * 가리키므로 `subagentEvents` 에 넘긴다. 앞에서 호출한 에이전트 줄은 `id` 가 곧 그 번호라서 적지 않는다. 잇지 못했으면 없다.
     */
    readonly toolUseId?: string;
    /** 하위 에이전트 줄이면 그 에이전트가 실행한 셸 명령 · 작업. 사이드 패널에서 그 줄 아래 아코디언으로 접힌다. 없으면 이 칸도 없다 */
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

/** 끝난 셸 명령의 출력은 여기까지만 든다. 사이드 패널에서 펼쳐 보는 텍스트라 전부 들 이유가 없고, 이벤트를 접을 때마다 복사된다 */
const OUTPUT_LIMIT = 4000;

/** 앞에서 호출하는 하위 에이전트의 도구다. SDK 의 버전에 따라 이름이 `Task` 이거나 `Agent` 다 */
const AGENT_TOOLS: ReadonlySet<string> = new Set(["Task", "Agent"]);

const textOf = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined);

/** 도구 호출이 하위 에이전트 안에서 호출됐으면 그 에이전트를 호출한 도구 호출의 번호다 */
const parentOf = (event: { readonly parentToolUseId?: string }): ReadonlyArray<string> => (event.parentToolUseId === undefined ? [] : [event.parentToolUseId]);

/**
 * 도구 호출 하나로 사이드 패널의 줄을 만든다. 셸 명령과 앞에서 호출한 하위 에이전트만 줄이 된다.
 *
 * ⚠ **백그라운드로 실행한 호출(`run_in_background`)은 여기서 줄을 만들지 않는다.** 도구의 답은 실행하자마자 오므로 그 답으로
 *    끝을 측정하면 걸린 시간이 0 초가 된다. 그 작업의 줄은 SDK 의 작업 목록(`tasks.background`)이 만든다.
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

type Task = Listed["tasks"][number];

/**
 * 백그라운드로 실행한 셸 명령이나 하위 에이전트다. 작업 목록에 그 작업이 처음 보이면 그 줄이 이것을 가져간다. 셸 명령이면 명령의 텍스트를,
 * 하위 에이전트면 호출한 호출의 번호를 가져가고, 하위 에이전트 안에서 띄웠으면 그 에이전트가 줄의 부모가 된다.
 */
interface Launched
{
    readonly toolUseId: string;
    readonly kind: "command" | "agent";
    readonly label: string;
    readonly command?: string;
    readonly parentToolUseId?: string;
}

const launchedOf = (event: Called): Launched | undefined =>
{
    if (event.input["run_in_background"] !== true)
    {
        return undefined;
    }

    const command = textOf(event.input["command"]);
    const base = { toolUseId: event.toolUseId, ...(event.parentToolUseId === undefined ? {} : { parentToolUseId: event.parentToolUseId }) };

    if (event.name === "Bash" && command !== undefined)
    {
        return { ...base, kind: "command", label: textOf(event.input["description"]) ?? command, command };
    }

    return AGENT_TOOLS.has(event.name) ? { ...base, kind: "agent", label: textOf(event.input["description"]) ?? event.name } : undefined;
};

const taskRow = (at: number, task: Task, launched: Launched | undefined): Draft =>
{
    const agent = task.type === "local_agent";
    const toolUseId = agent ? task.toolUseId ?? launched?.toolUseId : undefined;

    return {
        id: task.id,
        label: task.description,
        kind: agent ? "agent" : "task",
        status: "running",
        startedAt: at,
        ...(launched?.command === undefined ? {} : { command: launched.command }),
        ...(task.subagentType === undefined ? {} : { subagentType: task.subagentType }),
        ...(toolUseId === undefined ? {} : { toolUseId }),
    };
};

/** 작업 목록이 알려 준 부모(호출한 호출의 번호 · 작업 번호)가 먼저이고, 실행한 호출이 하위 에이전트 안에서 호출됐으면 그 에이전트가 다음이다 */
const taskParents = (task: Task, launched: Launched | undefined): ReadonlyArray<string> =>
    [task.parentToolUseId, task.parentTaskId, launched?.parentToolUseId].filter((key): key is string => key !== undefined);

/** 끝난 줄의 차례를 정한다. 늦게 끝난 것이 위이고, 같은 때 끝났으면 늦게 시작한 것이 위다(멈출 때는 실행되는 줄이 한꺼번에 끝난다) */
const byLatestEnd = (a: BackgroundRow, b: BackgroundRow): number => (b.endedAt ?? 0) - (a.endedAt ?? 0) || b.startedAt - a.startedAt;

const split = (rows: ReadonlyArray<BackgroundRow>): BackgroundRows => ({
    running: rows.filter((row) => row.status === "running").sort((a, b) => a.startedAt - b.startedAt),
    done: rows.filter((row) => row.status !== "running").sort(byLatestEnd),
});

/**
 * 줄마다 부모 에이전트의 줄을 찾아 나무로 엮는다. 부모를 찾지 못한 줄은 맨 위에 선다.
 *
 * ⚠ 에이전트 줄은 두 번호로 찾는다. 앞에서 호출한 에이전트는 호출의 번호(`id`)로, 백그라운드 에이전트는 작업 번호(`id`)와 호출한 호출의
 *    번호(`toolUseId`)로 찾는다. 하위 에이전트의 이벤트는 호출한 호출의 번호를 들고, SDK 의 작업 목록은 부모의 작업 번호를 든다.
 * ⚠ 부모를 따라 올라가다 자기에게 돌아오면 그 줄은 맨 위에 둔다. 그런 이벤트는 오지 않아야 하지만, 오면 줄이 사라지거나 끝없이 실행된다.
 */
const nest = (drafts: ReadonlyArray<Draft>, parents: ReadonlyMap<Draft, ReadonlyArray<string>>): BackgroundRows =>
{
    const agents = new Map<string, Draft>();

    for (const row of drafts.filter((draft) => draft.kind === "agent"))
    {
        agents.set(row.id, row);

        if (row.toolUseId !== undefined)
        {
            agents.set(row.toolUseId, row);
        }
    }

    const owners = new Map<Draft, Draft>();

    for (const row of drafts)
    {
        const owner = (parents.get(row) ?? []).map((key) => agents.get(key)).find((found) => found !== undefined && found !== row);

        if (owner !== undefined)
        {
            owners.set(row, owner);
        }
    }

    for (const row of drafts)
    {
        let above = owners.get(row);

        for (let step = 0; above !== undefined && step < drafts.length; step += 1)
        {
            if (above === row)
            {
                owners.delete(row);
                break;
            }

            above = owners.get(above);
        }
    }

    const children = new Map<Draft, Array<Draft>>();
    const top: Array<Draft> = [];

    for (const row of drafts)
    {
        const owner = owners.get(row);

        if (owner === undefined)
        {
            top.push(row);
        }
        else
        {
            children.set(owner, [...(children.get(owner) ?? []), row]);
        }
    }

    const finish = (row: Draft): BackgroundRow =>
    {
        const below = children.get(row) ?? [];

        return below.length === 0 ? { ...row } : { ...row, children: split(below.map(finish)) };
    };

    return split(top.map(finish));
};

/**
 * 이벤트에서 사이드 패널의 줄을 짓는다. 실행되는 것과 끝난 것을 나누고, 끝난 것은 늦게 끝난 것이 위다.
 *
 * ⚠ **작업 목록(`tasks.background`)은 받을 때마다 통째로 바꾼다.** 처음 보인 때가 그 작업의 시작이고, 다음 목록에서 빠진 때가
 *    끝이다. SDK 는 작업이 어떻게 끝났는지를 이 목록에 담지 않으므로 빠진 작업은 모두 「끝남」이다.
 * ⚠ **답이 끝나도(`session.finished`) 줄을 끝내지 않는다.** SDK 는 백그라운드 작업이 끝날 때까지 흐름을 열어 두고, 작업이 끝나면
 *    두 번째 결과를 낸다(2026-11-05 녹화 `20261105-002634.jsonl`). 턴을 멈추거나(`turn.interrupted`) 세션이 실패하면
 *    (`session.failed`) 실행되는 줄을 모두 그때 「멈춤」으로 끝낸다. 그 뒤에 늦게 온 답은 줄을 바꾸지 않는다.
 * ⚠ 도구 호출로 만든 줄의 번호는 그 호출의 번호(`toolUseId`)이고 작업 목록으로 만든 줄의 번호는 SDK 의 작업 번호다. 둘을 다른 표에 둔다.
 * ⚠ **하위 에이전트가 실행한 줄은 맨 위에 서지 않는다.** 그 에이전트가 호출한 셸 명령(`parentToolUseId` 가 있는 호출)과 백그라운드
 *    작업은 그 에이전트 줄의 `children` 으로 들어가고, `children` 도 같은 규칙으로 나누고 늘어놓는다(2026-11-05 화면 사진:
 *    에이전트 줄 아래 「작업 24개 1개 실패」).
 */
export const backgroundRows = (events: ReadonlyArray<TimedEvent>): BackgroundRows =>
{
    const calls = new Map<string, Draft>();
    const tasks = new Map<string, Draft>();
    const parents = new Map<Draft, ReadonlyArray<string>>();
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

    /** 작업 목록이 실행한 호출의 번호를 알려 주면 그 번호로, 아니면 같은 종류 · 같은 설명으로 실행한 호출을 가져간다 */
    const claim = (task: Task): Launched | undefined =>
    {
        const kind = task.type === "local_agent" ? "agent" : "command";
        const byId = launched.findIndex((entry) => entry.toolUseId === task.toolUseId);
        const index = byId === -1 ? launched.findIndex((entry) => entry.kind === kind && entry.label === task.description) : byId;

        return index === -1 ? undefined : launched.splice(index, 1)[0];
    };

    /** 나중 목록이 호출한 호출의 번호나 부모를 새로 알려 주면 이미 선 줄에 더한다 */
    const relink = (row: Draft, task: Task): void =>
    {
        if (row.kind === "agent" && row.toolUseId === undefined && task.toolUseId !== undefined)
        {
            row.toolUseId = task.toolUseId;
        }

        parents.set(row, [...new Set([...taskParents(task, undefined), ...(parents.get(row) ?? [])])]);
    };

    for (const { at, event } of events)
    {
        switch (event.kind)
        {
            case "tool.called":
            {
                const drafted = callRow(at, event);
                // ⚠ 작업 목록이 이 호출의 하위 에이전트를 먼저 알렸으면 그 줄이 이 일을 맡는다(같은 일이 두 줄로 서지 않게). 번호가 없으면 같은 설명으로
                //    아직 호출과 잇지 않은 작업 줄을 찾고, 찾으면 그 줄에 이 호출의 번호를 준다
                const taken = drafted?.kind === "agent"
                    ? [...tasks.values()].find((task) => task.kind === "agent" && (task.toolUseId === drafted.id || (task.toolUseId === undefined && task.label === drafted.label)))
                    : undefined;

                if (taken !== undefined && drafted !== undefined)
                {
                    taken.toolUseId = drafted.id;
                }

                const row = taken === undefined ? drafted : undefined;
                const background = launchedOf(event);

                if (row !== undefined)
                {
                    calls.set(row.id, row);
                    parents.set(row, parentOf(event));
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
                    const known = tasks.get(task.id);

                    if (known !== undefined)
                    {
                        relink(known, task);
                        continue;
                    }

                    const claimed = claim(task);
                    const row = taskRow(at, task, claimed);
                    // ⚠ 백그라운드라고 적지 않고 호출한 하위 에이전트도 작업 목록에 그 호출의 번호로 오면 작업 목록의 줄이 그 일을 맡는다.
                    //    지금의 Agent 도구는 적지 않아도 백그라운드로 실행되어, 호출의 줄을 두면 같은 일이 두 줄로 선다(2026-11-09)
                    //    작업 목록은 호출한 호출의 번호를 담지 않기도 해서, 그때는 같은 설명의 에이전트 호출로 잇는다(2026-11-09 의 실물)
                    const called = row.kind !== "agent"
                        ? undefined
                        : row.toolUseId !== undefined
                            ? calls.get(row.toolUseId)
                            : [...calls.values()].find((candidate) => candidate.kind === "agent" && candidate.label === row.label);

                    if (called?.kind === "agent")
                    {
                        calls.delete(called.id);
                        row.startedAt = called.startedAt;
                        row.toolUseId = called.id;
                        parents.set(row, [...new Set([...taskParents(task, claimed), ...(parents.get(called) ?? [])])]);
                        tasks.set(task.id, row);

                        continue;
                    }

                    tasks.set(task.id, row);
                    parents.set(row, taskParents(task, claimed));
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

    return nest([...calls.values(), ...tasks.values()], parents);
};
