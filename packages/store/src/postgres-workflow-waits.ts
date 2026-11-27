import type { WorkflowWait, WorkflowWaitKind, WorkflowWaitStore } from "@os-playground/agents";

import { iso, type Database } from "./postgres-db";

type Json = NonNullable<WorkflowWait["answer"]>;

/**
 * Postgres DB 의 워크플로 기다림(`os.workflow_wait`, `20261126002000`).
 *
 * ⚠ 모든 질의가 tenant_id 로 좁힌다. 외래 키가 (run_id, tenant_id) 쌍을 가리켜 다른 조직의 실행을 가리키지 못한다.
 * ⚠ 여는 insert 와 닫는 update 는 같은 문장에서 실행이 도는지 본다. 끝난 실행에는 열지도 닫지도 않는다.
 * ⚠ 자세한 글과 답이 JSON 의 null 일 수 있어, 칸이 SQL 의 null 인지(없는 값)를 따로 읽는다(`has_detail` · `answered`).
 */
interface WaitRow
{
    run_id: string;
    tenant_id: string;
    idx: number;
    kind: WorkflowWaitKind;
    name: string;
    detail: Json;
    has_detail: boolean;
    opened_at: Date;
    deadline: Date;
    closed_at: Date | null;
    answered_by: string | null;
    answer: Json;
    answered: boolean;
}

/** 읽는 칸. `w` 는 기다림 표의 별칭이다(실행 표와 함께 읽는 질의가 쓴다) */
const WAIT_COLUMNS = "w.run_id, w.tenant_id, w.idx, w.kind, w.name, w.detail, w.detail is not null as has_detail, w.opened_at, w.deadline, w.closed_at, w.answered_by, w.answer, w.answer is not null as answered";

const toWait = (row: WaitRow): WorkflowWait => ({
    runId: row.run_id,
    tenantId: row.tenant_id,
    index: row.idx,
    kind: row.kind,
    name: row.name,
    ...(row.has_detail ? { detail: row.detail } : {}),
    openedAt: iso(row.opened_at),
    deadline: iso(row.deadline),
    ...(row.closed_at === null ? {} : { closedAt: iso(row.closed_at) }),
    ...(row.answered_by === null ? {} : { answeredBy: row.answered_by }),
    ...(row.answered ? { answer: row.answer } : {}),
});

/** 같은 배달 번호로 다른 자리를 닫으려다 유일 색인 `workflow_wait_delivery` 에 걸렸다 */
const deliveredTwice = (error: unknown): boolean =>
    typeof error === "object" && error !== null && "code" in error && error.code === "23505" && "constraint" in error && error.constraint === "workflow_wait_delivery";

export const postgresWorkflowWaits = ({ rows }: Database): WorkflowWaitStore => ({
    openWorkflowWait: async (tenantId, runId, next) =>
    {
        const [created] = await rows<WaitRow>(
            `insert into os.workflow_wait as w (run_id, tenant_id, idx, kind, name, detail, opened_at, deadline)
             select r.id, r.tenant_id, $3, $4, $5, $6::jsonb, $7, $8 from os.workflow_run r where r.tenant_id = $1 and r.id = $2 and r.status = 'running'
             on conflict do nothing
             returning ${WAIT_COLUMNS}`,
            [tenantId, runId, next.index, next.kind, next.name, next.detail === undefined ? null : JSON.stringify(next.detail), next.now, next.deadline],
        );

        if (created !== undefined)
        {
            return { wait: toWait(created), created: true };
        }

        // ⚠ 같은 자리가 이미 있으면 있던 줄을 돌려준다. 실행이 끝났으면 열지 않는다
        const [existing] = await rows<WaitRow>(
            `select ${WAIT_COLUMNS}
             from os.workflow_wait w join os.workflow_run r on r.id = w.run_id and r.tenant_id = w.tenant_id
             where w.tenant_id = $1 and w.run_id = $2 and w.idx = $3 and r.status = 'running'`,
            [tenantId, runId, next.index],
        );

        return existing === undefined ? undefined : { wait: toWait(existing), created: false };
    },
    listWorkflowWaits: async (tenantId, runId) =>
        (await rows<WaitRow>(`select ${WAIT_COLUMNS} from os.workflow_wait w where w.tenant_id = $1 and w.run_id = $2 order by w.idx`, [tenantId, runId])).map(toWait),
    closeWorkflowWait: async (tenantId, runId, index, close) =>
    {
        const [row] = await rows<WaitRow>(
            `update os.workflow_wait w set closed_at = $4, answer = $5::jsonb, answered_by = $6
             from os.workflow_run r
             where w.tenant_id = $1 and w.run_id = $2 and w.idx = $3 and w.closed_at is null
               and r.id = w.run_id and r.tenant_id = w.tenant_id and r.status = 'running'
             returning ${WAIT_COLUMNS}`,
            [tenantId, runId, index, close.now, close.answer === undefined ? null : JSON.stringify(close.answer), close.answeredBy ?? null],
        ).catch((error: unknown) =>
        {
            if (deliveredTwice(error))
            {
                return [];
            }

            throw error;
        });

        return row === undefined ? undefined : toWait(row);
    },
});
