사람이 말하지 않아도 에이전트를 실행하는 길은 둘입니다. **프로젝트의 트리거**와 **워크플로**입니다.

## 프로젝트의 트리거

트리거는 프로젝트가 갖습니다(2026-11-18). 에이전트 정의에 적은 트리거는 그 에이전트를 프로젝트에 더할 때 복사됩니다.

| 종류 | 무엇이 깨우나 | 창구 |
|---|---|---|
| 스케줄러 | 시계. cron 식 | `GET /api/cron/tick`(Vercel Cron 이 매분) |
| 웹훅 | 바깥의 POST. Standard Webhooks 서명 | `POST /api/triggers/[id]/hooks` |
| 앱 이벤트 | 설치한 앱이 보내는 MCP Events | `POST /api/triggers/[id]/app-events` |

줄마다 그 에이전트를 그 줄의 말로 실행해 프로젝트의 스레드 세션을 엽니다. 꺼 둔 줄이나 보관한 에이전트면 409 이고, 이미 받은 번호면 200 으로 한 번만 실행합니다.

> [!NOTE]
> 로컬에서는 서버 안의 시계가 30초마다 스케줄러를 깨웁니다. 배포한 서버는 함수가 잠들므로 Vercel Cron 이 `/api/cron/tick` 을 부르고, 둘이 함께 돌아도 DB 가 실행을 먼저 잡아 세션은 하나입니다. Hobby 플랜의 cron 은 하루 한 번이라 매분 일정은 Pro 이상에서 돕니다.

## 워크플로

워크플로는 에이전트의 턴과 따로, 하모니가 대신 돌리는 코드입니다. 에이전트가 `@harmony/workflow` 의 `defineWorkflow` 로 이름 · 트리거 · `run(ctx)` 를 적고, 격리된 해석기가 돌리며 Workflow SDK 가 단계를 잇습니다. 프로젝트에 섭니다(`packages/workflows`, `kernel/src/workflow`).

```ts 월말-결산.ts
import { defineWorkflow, schedule } from "@harmony/workflow";

export default defineWorkflow({
    name: "월말 결산",
    triggers: [schedule("0 9 1 * *", "Asia/Seoul")],
    async run(ctx)
    {
        const invoices = await ctx.tools.erp.listInvoices({ month: "last" });
        const review = await ctx.agent("회계 검토", { invoices, 지시: "이상한 송장만 고르고, 없으면 없음이라고만 답해 주세요" });
        if (review.text.trim() !== "없음")
        {
            const answer = await ctx.approve({ title: "이상 송장 확인", detail: review.text });
            if (!answer.approved)
            {
                return { closed: false, reason: answer.reason };
            }
        }
        await ctx.tools.erp.closeMonth({});
        return { closed: true };
    },
});
```

| 노드 | 쓰는 법 | 돌려주는 값 |
|---|---|---|
| 앱의 도구 | `ctx.tools.<앱>.<도구>(입력)` | 도구의 결과 |
| 에이전트 | `ctx.agent("이름", 입력)` | `{ text, thread }`. 1시간 안에 끝나지 않으면 timeout |
| HTTP | `ctx.http({ url, method, headers, body })` | `{ status, body }`. https 주소만 |
| 승인 | `ctx.approve({ title, detail })` | `{ approved }`. 7일 안에 답이 없으면 timeout |
| 잠들기 | `ctx.sleep("3d")` · `ctx.sleepUntil(ISO 시각)` | `null`. 최대 7일 |
| 신호 기다리기 | `ctx.waitFor("이름", { timeout: "1d" })` | `{ received, payload }` |

트리거는 일정(`schedule()`)과 웹훅(`webhook()`)입니다. 에이전트는 `workflow.check` 로 검사하고 `workflow.deploy` 로 올린 뒤, `workflow.run` 으로 한 번 실행하고 `workflow.runs` 로 단계마다의 결과를 읽습니다. 기본 스킬 `harmony:workflow` 가 이 순서를 알려 줍니다.

> [!WARNING]
> **코드는 몇 번이고 처음부터 다시 돕니다.** 하모니가 끝난 노드의 결과를 기록해 두고 다시 돌 때 돌려주므로, 같은 입력에는 늘 같은 노드가 같은 차례로 나와야 합니다. 그래서 `Date` · `Math.random` · 타이머 · `fetch` 는 쓸 수 없고, import 는 `"@harmony/workflow"` 하나뿐입니다. 앱은 `ctx.tools.<앱>` 으로 이름을 그대로 적어야 올릴 때 쓰는 앱을 읽을 수 있습니다.

> [!IMPORTANT]
> 워크플로는 올리면 바로 켜지고 기본으로 사람의 승인 없이 돕니다. 세션에서 「늘 묻기」인 도구도 워크플로에서는 묻지 않고 실행되므로, 되돌리기 어려운 일(보내기 · 지우기 · 결제) 앞에는 `ctx.approve()` 를 넣습니다. 조직이 끈 도구는 워크플로에서도 막힙니다.
