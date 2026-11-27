/**
 * 하모니가 기본으로 싣는 스킬 `harmony:workflow`(2026-11-26). 에이전트가 워크플로 코드를 쓰고 올리고 고치는 법이다.
 *
 * ux-writing-file: 모델이 읽는 스킬 글(에이전트용). 예시 코드가 만드는 메일 · 알림만 사람이 읽는다
 *
 * ⚠ **글은 이 파일 하나가 정본이다.** 턴은 이 글을 플러그인 폴더로 옮겨 싣는다(`skill-plugin.ts`). 사람이나 조직이 고치지 않는다.
 * ⚠ 노드 · 금지된 이름 · 예시는 시험(`skill.test.ts`)이 도메인과 해석기에 견준다. 노드를 더하거나 검사가 바뀌면 이 글도 함께 고친다.
 */
export const WORKFLOW_SKILL_NAME = "workflow";

export const WORKFLOW_SKILL_MD = `---
name: workflow
description: 하모니의 워크플로를 코드로 짜고 올리고 고친다. 정한 시각에 되풀이하는 일, 웹훅이나 앱 이벤트에 답하는 일, 사람의 승인이나 며칠의 기다림이 끼는 일을 맡길 때 쓴다. "매주 월요일마다", "메일이 오면", "승인받고 보내", "워크플로 만들어 줘" 가 이 스킬의 대상이다.
---

# 워크플로

워크플로는 에이전트의 턴과 따로, 하모니가 대신 돌리는 코드입니다. \`@harmony/workflow\` 의 \`defineWorkflow\` 로 이름 · 트리거 · \`run(ctx)\` 를 적고,
바깥과 닿는 일은 모두 \`ctx\` 의 노드로 합니다. 흐름(\`if\` · \`for\` · \`try\`)은 평범한 JavaScript 로 씁니다.

## 언제 워크플로로 만드나

- **만든다**: 되풀이(매일 · 매주 · 매달), 바깥 사건에 답하기(웹훅 · 앱 이벤트), 사람의 승인을 기다리기, 몇 시간에서 며칠을 기다리기.
- **만들지 않는다**: 지금 한 번 하면 끝나는 일. 그 일은 이 턴에서 바로 합니다.
- 워크플로는 올리면 **바로 켜지고**, 기본으로 **사람의 승인 없이** 돕니다. 사람이 확인해야 할 자리에는 \`ctx.approve()\` 를 직접 넣습니다.
- 조직이 끈 도구는 워크플로에서도 막힙니다. 세션에서 「늘 묻기」인 도구는 워크플로에서는 묻지 않고 실행됩니다. 되돌리기 어려운 일(보내기 · 지우기 · 결제) 앞에는 승인을 넣으세요.

## 일하는 순서

1. 사람이 원하는 일을 트리거 · 단계 · 승인 자리로 나눠 한두 문장으로 확인합니다.
2. 코드를 씁니다. 모양은 아래 「뼈대」, 노드는 \`reference/nodes.md\`, 예시는 \`examples/\` 에 있습니다.
3. \`workflow.check\` 로 검사합니다. 오류마다 줄 번호와 고칠 길이 나옵니다. 고치는 법은 \`reference/rules.md\` 에 모아 두었습니다.
4. 검사를 지나면 이 프로젝트에 올립니다(\`workflow.deploy\`). 같은 이름으로 다시 올리면 다음 버전이 됩니다. 올린 워크플로는 프로젝트를 만든 사람의 연결로 앱의 도구를 부릅니다. 그 사람이 추가하지 않은 앱을 쓰면 올리지 못합니다.
5. 한 번 실행해 보고(\`workflow.run\`) 실행 기록(\`workflow.runs\`)에서 단계마다의 결과를 읽어 고칩니다.
6. \`webhook()\` 을 뒀거나 밖의 프로그램이 신호를 넣어야 하면 \`workflow.webhook\` 으로 주소(\`url\` · \`signalUrl\`)를 받아 사람에게 알립니다. \`signalUrl\` 의 \`{runId}\` 는 실행 번호, \`{name}\` 은 \`ctx.waitFor\` 의 이름으로 채웁니다. 서명 비밀은 대화에 싣지 않습니다. 프로젝트를 만든 사람이 워크플로 화면에서 직접 보거나 바꾼다고 안내합니다.

워크플로는 프로젝트에 둡니다. 올린 것은 \`workflow.list\` · \`workflow.get\` 으로 읽고, \`workflow.pause\` · \`workflow.resume\` 으로 끄고 켭니다. 올리기 · 실행 · 끄고 켜기는 프로젝트를 만든 사람이 시작한 턴에서만 됩니다. 프로젝트 밖의 세션이면 검사를 지난 코드를 사람에게 보여 주고 프로젝트에서 올리자고 알립니다.

## 뼈대

\`\`\`ts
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
\`\`\`

## 꼭 지킬 것

- **코드는 몇 번이고 처음부터 다시 돕니다.** 하모니는 끝난 노드의 결과를 기록해 두고, 다시 돌 때 그 결과를 돌려줍니다. 그래서 같은 입력에는 늘 같은 노드가 같은 차례로 나와야 합니다.
  시각(\`Date\`) · 난수(\`Math.random\` · \`crypto\`) · 타이머는 쓸 수 없습니다. 시각이 필요하면 트리거의 입력(\`ctx.input\`)이나 노드의 결과로 받습니다.
- **import 는 \`"@harmony/workflow"\` 하나뿐입니다.** \`fetch\` 대신 \`ctx.http()\`, 셸과 파일 일은 \`ctx.agent()\` 로 맡깁니다.
- **앱은 \`ctx.tools.<앱>.<도구>(입력)\` 으로 이름을 그대로 적습니다.** 올릴 때 코드에서 쓰는 앱을 읽기 때문에 \`ctx.tools[이름]\` 이나 구조 분해는 막힙니다.
- 노드의 입력과 \`run\` 의 결과는 JSON 이어야 하고 1MB 까지입니다. 큰 값은 드라이브에 두고 경로를 넘깁니다.
- 실패한 노드는 코드에 오류로 던져집니다(\`error.code\` · \`error.message\`). 잡아서 다른 길로 갈 수 있습니다.
`;

export const WORKFLOW_SKILL_NODES = `# ctx 의 노드

노드 하나가 실행 기록의 단계 하나입니다. 실행 하나는 단계를 1,000번까지 하고, 한 번에 시작하는 단계는 100개까지입니다.

| 노드 | 쓰는 법 | 돌려주는 값 |
|---|---|---|
| 앱의 도구 | \`ctx.tools.<앱>.<도구>(입력)\` | 도구의 결과 |
| 에이전트 | \`ctx.agent("이름", 입력)\` | \`{ text, thread }\`. 에이전트가 마지막 답에 적은 글과 그 스레드의 번호입니다. 셸 · 파일 · 판단이 필요한 일을 맡기고, 1시간 안에 끝나지 않으면 timeout 입니다 |
| HTTP | \`ctx.http({ url, method, headers, body })\` | \`{ status, body }\`. https 주소만 받고 method 는 GET · POST · PUT · PATCH · DELETE, 머리말은 50개까지이며 Cookie · Host · Proxy-Authorization 은 실을 수 없습니다 |
| 승인 | \`ctx.approve({ title, detail })\` | \`{ approved: true }\` 또는 \`{ approved: false, reason: "rejected" \\| "timeout" }\`. 7일 안에 답이 없으면 timeout 입니다 |
| 잠들기 | \`ctx.sleep("3d")\` | \`null\`. \`"30s"\` · \`"10m"\` · \`"2h"\` · \`"3d"\` 처럼 정수 하나에 단위 하나, 최대 7일 |
| 정한 시각까지 | \`ctx.sleepUntil("2026-12-01T09:00:00+09:00")\` | \`null\`. 시간대를 적은 ISO 시각만 받습니다 |
| 신호 기다리기 | \`ctx.waitFor("이름", { timeout: "1d", external: true })\` | \`{ received: true, payload }\` 또는 \`{ received: false }\`. timeout 을 비우면 7일. 밖의 프로그램이 \`signalUrl\` 로 넣는 신호는 \`external: true\` 인 자리에만 들어갑니다 |

승인이 열리면 프로젝트를 만든 사람의 받은편지함에 알림이 갑니다. 그 사람이 프로젝트에서 승인하거나 거절한다고 말하면 \`workflow.approve\` 로 답을 넣습니다.
그 사람이 직접 말한 턴에서만 넣을 수 있고, 스스로 판단해 승인하지 않습니다. 신호는 \`workflow.signal\` 로 넣거나, 밖의 프로그램이 서명해 \`signalUrl\` 로 보냅니다. 밖에서 넣는 신호는 실행 번호로 그 실행 하나의 \`external: true\` 자리에만 들어가고, 같은 \`webhook-id\` 는 한 번만 들어갑니다. 기다리는 자리는 \`workflow.runs\` 의 \`waiting\` 에 보입니다.

\`ctx.agent\` 의 이름은 이 프로젝트에 있는 에이전트의 이름 그대로입니다(코디네이터는 맡지 않습니다). 그 에이전트의 이름으로 프로젝트에 스레드가 하나 열리고, 사람이 없는 턴으로 일합니다. 입력은 말이 아니라 \`workflow-input.json\` 파일로 붙습니다. 한 실행에서 동시에 맡겨 둘 수 있는 일은 5개까지라 \`ctx.each\` 로 맡길 때는 \`concurrency\` 를 5 이하로 둡니다. 맡긴 턴 안에서는 워크플로를 올리거나 실행하지 못합니다.
입력은 글이면 그대로, 아니면 JSON 으로 그 에이전트에게 갑니다. 코드가 받을 값이 필요하면 입력에 답의 모양을 적어 두고 \`text\` 를 읽습니다.

## 노드를 묶는 함수

- \`ctx.each(목록, async (항목, 순번) => ..., { concurrency })\`: 목록마다 함수를 돌리고 결과를 같은 차례의 목록으로 돌려줍니다. concurrency 는 기본 1(하나씩 차례로)이고 100까지입니다.
- \`ctx.parallel([() => ..., () => ...])\`: 갈래들을 함께 돌리고 모두 끝나면 결과의 목록을 돌려줍니다. \`Promise.all\` 도 같습니다.

## 트리거

\`triggers\` 에 10개까지 적습니다. 비우면 사람이나 에이전트가 실행할 때만 돕니다.

| 트리거 | 쓰는 법 | \`ctx.input\` |
|---|---|---|
| 일정 | \`schedule("0 9 * * 1", "Asia/Seoul")\` | \`{ trigger: "schedule", scheduledAt }\`. cron 은 다섯 칸(분 시 일 월 요일)이고 시간대는 IANA 이름입니다 |
| 웹훅 | \`webhook()\` | \`{ trigger: "webhook", body }\`. body 는 받은 본문이 JSON 이면 읽은 값, 아니면 글입니다 |
| 앱 이벤트 | \`appEvent("gmail", "message.received")\` | \`{ trigger: "app_event", app, event, data }\`. data 는 앱이 보낸 이벤트의 값입니다 |

- 일정은 켜진 워크플로의 지금 버전에만 걸립니다. 올리거나 다시 켠 뒤의 시각부터 짚고, 지난 시각을 몰아서 실행하지 않습니다.
- 웹훅은 Standard Webhooks 서명(\`webhook-id\` · \`webhook-timestamp\` · \`webhook-signature\`)을 그 워크플로의 비밀로 확인합니다. 같은 \`webhook-id\` 로 다시 오면 새로 실행하지 않습니다.
- 앱 이벤트는 프로젝트를 만든 사람이 추가하고 에이전트 실행 권한(\`agent.wake\`)을 준 앱이어야 합니다. 올리거나 켤 때 앱에 구독을 신청하고, 신청하지 못한 이름은 결과의 \`unsubscribed\` 에 나오고, 그 \`message\` 를 사람에게 그대로 알립니다. 고친 뒤 다시 올리거나 켜면 다시 신청합니다.
- 한 워크플로에서 도는 실행이 10개면 일정 · 웹훅 · 앱 이벤트는 새 실행을 열지 않습니다.
`;

export const WORKFLOW_SKILL_RULES = `# 검사와 실행의 오류

\`workflow.check\` 와 실행 기록은 오류마다 코드와 고칠 길을 적습니다. 자주 만나는 것을 모았습니다.

## 쓸 수 없는 이름

| 이름 | 대신 |
|---|---|
| \`fetch\` · \`XMLHttpRequest\` · \`WebSocket\` | \`ctx.http()\` 나 \`ctx.tools\` |
| \`require\` · \`import()\` · 다른 모듈의 import | \`"@harmony/workflow"\` 만 불러옵니다 |
| \`process\` | 셸이나 파일 일은 \`ctx.agent()\` |
| \`globalThis\` · \`eval\` · \`Function\` | 쓰지 않습니다. 코드는 올릴 때 검사한 그대로만 돕니다 |
| \`Date\` · \`performance\` | 시각은 \`ctx.input\` 이나 노드의 결과로 받고, 기다리려면 \`ctx.sleep()\` · \`ctx.sleepUntil()\` |
| \`Math.random\` · \`crypto\` | 다시 돌 때 값이 달라집니다. 정해진 값을 쓰거나 노드의 결과로 받습니다 |
| \`setTimeout\` · \`setInterval\` | \`ctx.sleep()\`, 되풀이는 \`schedule()\` 트리거 |

## 오류 코드

| 코드 | 뜻 | 고치는 법 |
|---|---|---|
| \`forbidden\` · \`import\` | 위의 이름을 썼어요 | 표의 「대신」을 씁니다 |
| \`dynamic_app\` | 앱 이름을 숨겼어요 | \`ctx.tools.<앱>\` 으로 이름을 그대로 적습니다 |
| \`too_large\` | 코드가 64KB 를 넘었어요 | 워크플로를 나누거나 계산을 에이전트에게 맡깁니다 |
| \`syntax\` · \`load\` | 코드를 읽지 못했어요 | 문구의 줄과 원문을 보고 문법을 고칩니다 |
| \`bad_schedule\` | 일정의 cron 값이 범위를 벗어났거나 시간대를 찾을 수 없어요 | 분 0–59, 시 0–23, 일 1–31, 월 1–12, 요일 0–6 안의 값과 \`"Asia/Seoul"\` 같은 시간대를 씁니다 |
| \`definition\` | \`export default defineWorkflow({ name, triggers, async run(ctx) {} })\` 모양이 아니에요 | 뼈대를 따릅니다 |
| \`bad_call\` · \`bad_duration\` · \`too_long\` | 노드의 입력이 틀렸어요 | \`reference/nodes.md\` 의 쓰는 법을 봅니다 |
| \`diverged\` | 다시 돈 코드가 이전 실행과 다른 단계를 냈어요 | 시각 · 난수 · 바깥 값에 따라 노드가 달라지지 않게 합니다 |
| \`over_limit\` | 단계 1,000번이나 한 번에 100개를 넘었어요 | 일을 나눠 따로 실행하거나 concurrency 를 줄입니다 |
| \`timeout\` · \`memory\` · \`cpu\` | 계산이 너무 길거나 커요 | 끝나지 않는 반복 · 재귀를 찾고, 긴 계산은 \`ctx.agent()\` 에 맡깁니다 |
| \`stuck\` | 아무 단계도 시작하지 않고 멈춰 있어요 | 기다리려면 \`ctx.sleep()\` · \`ctx.waitFor()\` · \`ctx.approve()\` 를 씁니다 |
| \`app_not_declared\` | 올릴 때 읽지 못한 앱을 불렀어요 | 앱 이름을 그대로 적고 다시 올립니다 |
| \`refused\` | 조직에서 막은 도구예요 | 다른 도구를 쓰거나 조직 관리자에게 요청합니다 |
| \`agent_missing\` | \`ctx.agent\` 의 이름이 이 프로젝트의 구성원 에이전트가 아니에요 | 문구에 적힌 맡길 수 있는 에이전트의 이름을 씁니다 |
| \`inactive\` | 그 에이전트가 보관됐거나 지금은 맡을 수 없어요 | 다른 에이전트로 바꾸거나 잠시 뒤 다시 실행합니다 |
| \`busy\` | 한 실행에서 동시에 맡긴 일이 5개를 넘었어요 | \`ctx.each\` 의 \`concurrency\` 를 5 이하로 줄입니다 |
| \`agent_failed\` | 맡긴 턴이 실패하거나 멈췄어요 | 그 스레드를 보고 입력을 고치거나 다시 실행합니다. 1시간을 넘기면 \`timeout\` 이고 일을 작게 나눠 맡깁니다 |
| \`thrown\` | 코드가 오류를 던졌어요 | 문구를 보고 고칩니다 |
`;

/** 예시 워크플로. 시험이 하나하나 검사와 실행을 지나는지 잰다 */
export const WORKFLOW_SKILL_EXAMPLES: Readonly<Record<string, string>> = {
    "examples/month-close.ts": `import { defineWorkflow, schedule } from "@harmony/workflow";

// 매달 1일 9시: 지난달 송장을 읽고, 에이전트가 이상한 것을 고르면 사람이 확인한 뒤 마감한다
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
        return { closed: true, checked: invoices.length };
    },
});
`,
    "examples/webhook-to-slack.ts": `import { defineWorkflow, webhook } from "@harmony/workflow";

// 웹훅으로 들어온 주문을 슬랙에 알리고, 큰 주문은 담당자가 확인할 때까지 기다린다
export default defineWorkflow({
    name: "주문 알림",
    triggers: [webhook()],
    async run(ctx)
    {
        const order = ctx.input.body;
        await ctx.tools.slack.postMessage({ channel: "#orders", text: "새 주문 " + order.id });
        if (order.amount >= 1000000)
        {
            const answer = await ctx.approve({ title: "큰 주문 확인", detail: order });
            await ctx.tools.slack.postMessage({ channel: "#orders", text: order.id + (answer.approved ? " 확인했어요" : " 보류했어요") });
        }
        return { notified: true };
    },
});
`,
    "examples/follow-up.ts": `import { defineWorkflow } from "@harmony/workflow";

// 견적을 보낸 뒤 3일 기다리고, 그동안 답장 신호가 없으면 다시 묻는 메일을 보낸다
export default defineWorkflow({
    name: "견적 후속",
    async run(ctx)
    {
        await ctx.tools.gmail.send({ to: ctx.input.to, subject: "견적서", body: ctx.input.body });
        const reply = await ctx.waitFor("quote-reply", { timeout: "3d" });
        if (reply.received)
        {
            return { replied: true };
        }
        await ctx.tools.gmail.send({ to: ctx.input.to, subject: "견적서를 확인해 주세요", body: "지난번 보낸 견적서를 확인해 주세요." });
        return { replied: false };
    },
});
`,
    "examples/each-customer.ts": `import { defineWorkflow, schedule } from "@harmony/workflow";

// 매주 월요일: 고객마다 요약을 세 개씩 함께 만들고, 실패한 고객은 건너뛰어 모아 둔다
export default defineWorkflow({
    name: "주간 고객 요약",
    triggers: [schedule("0 8 * * 1", "Asia/Seoul")],
    async run(ctx)
    {
        const customers = await ctx.tools.crm.listCustomers({ active: true });
        const results = await ctx.each(customers, async (customer) =>
        {
            try
            {
                return { id: customer.id, summary: (await ctx.agent("고객 요약", { customer })).text };
            }
            catch (error)
            {
                return { id: customer.id, failed: error.code };
            }
        }, { concurrency: 3 });
        await ctx.http({ url: "https://hooks.example.com/weekly", method: "POST", body: { results } });
        return { done: results.length };
    },
});
`,
};

/** 플러그인 폴더에 놓을 파일 모두. 경로는 스킬 폴더 안의 상대 경로다 */
export const WORKFLOW_SKILL_FILES: Readonly<Record<string, string>> = {
    "SKILL.md": WORKFLOW_SKILL_MD,
    "reference/nodes.md": WORKFLOW_SKILL_NODES,
    "reference/rules.md": WORKFLOW_SKILL_RULES,
    ...WORKFLOW_SKILL_EXAMPLES,
};
