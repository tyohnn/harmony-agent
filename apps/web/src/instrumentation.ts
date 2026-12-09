/**
 * 서버가 뜰 때 한 번 커널에 DB 를 넣고, 고용한 에이전트의 일정을 실행하기 시작한다.
 *
 * ⚠ `DATABASE_URL` 이 있으면 Postgres(Supabase) DB 를, 없으면 저장소의 `.sessions/ledger` 에 쓰는 파일 DB 를 쓴다(`@os-playground/store` 의
 *    `chooseLedger`). 주소의 모양이 틀렸거나 Vercel 에서 주소가 없으면 이유를 적은 오류로 멈춘다. 파일 DB 로 물러나지 않는다.
 *    로컬 Postgres 는 `scripts/db-local.sh` 가 띄우고 그 주소를 찍는다.
 * ⚠ 드라이브 파일의 바이트는 바이트 저장소에 둔다. `DRIVE_BYTES` 와 `SUPABASE_URL` · 서버 키로 선택하고(`@os-playground/store` 의
 *    `chooseByteStore`), 개발은 저장소의 `.sessions/bytes`, 프로덕션은 Supabase Storage 다. 선택하지 못하면 닫힌 저장소를 넣고 이유를 찍는다.
 * ⚠ Postgres DB(`DATABASE_URL`)가 있으면 Higgs 를 넣는다(`@os-playground/higgs` 의 `higgsFromEnv` 를 커널의 `installHiggs` 로, 2026-11-26). 그 뒤에 만든 프로젝트의 공간이
 *    같은 DB 의 `higgs` 스키마에 선다(`@os-playground/higgs`). 파일 DB 로 띄우면 넣지 않아 프로젝트 공간은 바이트 저장소(native)에 선다.
 * ⚠ Node 실행 환경에서만 넣는다. 에지에서는 커널이 실행되지 않는다.
 * ⚠ DB 를 넣은 뒤 인증을 준비한다(`prepareAuth`). 어느 어댑터인지는 `AUTH_ADAPTER` 가 정한다(커널의 `auth/gate.ts`).
 * ⚠ 그다음 조직마다 하모니와 사람마다의 기본 프로젝트를 맞춘다(커널의 `ensureHarmonyAndDefaultProjects`, 2026-11-20). 하모니가 없거나 기본 프로젝트가 없는 사람이 있는
 *    옛 조직(마이그레이션이 채우지 못한 조직 · 파일 DB)을 고친다. 이어서 지울 바이트의 대기열을 비운다(커널의 `sweepAllBytes`, 2026-11-23).
 *    둘 다 기동을 막지 않게 기다리지 않는다(2026-11-24).
 * ⚠ 그다음 운영이 올리는 마켓 게시본(예전에 화면에 박혀 있던 템플릿, 2026-11-23)을 열쇠마다 맞춘다(커널의 `ensureOperatorListings`). 설정이 바뀌었으면 새 버전을 더하고
 *    지운 열쇠의 것은 거둔다. 기동을 막지 않게 기다리지 않는다.
 * ⚠ 개발 서버의 로컬 어댑터면 그다음 데모 조직을 한 번 채운다(커널의 `demo/seed.ts`). 세션은 열지 않는다.
 * ⚠ **일정은 이 서버 안에서 30초마다 실행한다(`startScheduler`). 로컬 개발용이다.** 배포한 서버는 요청이 없으면 함수가 잠들어
 *    시계가 서지 않으므로, Vercel Cron 이나 Workflow 가 매분 커널의 `tick` 을 호출하는 창구를 따로 둔다. `KERNEL_SCHEDULER=off` 면
 *    실행하지 않고, `next build` 중에도 실행하지 않는다.
 * ⚠ **`KERNEL_DURABLE=workflow` 이면 실물 턴을 Workflow 의 실행으로 넘긴다**(커널의 `durable.ts`). 커널은 워크플로를 모르므로 `start()` 와 `resumeHook()` 을
 *    포트로 넣는다. 맡겨 둔 질문의 훅이 아직 서지 않았으면 `false` 로 답해 커널이 잠시 뒤 다시 호출한다. 코드로 짠 워크플로의 실행도
 *    같은 때 Workflow 로 넘긴다(`installWorkflowLauncher`). 넣지 않으면 커널이 이 프로세스에서 끝까지 돌린다.
 */
export async function register(): Promise<void>
{
    if (process.env.NEXT_RUNTIME !== "nodejs")
    {
        return;
    }

    const { ensureHarmonyAndDefaultProjects, ensureOperatorListings, installByteStore, installChangeBus, installDurable, installHiggs, installStore, installWorkflowHost, installWorkflowLauncher, installWorkflowResumer, kernelEnv, prepareAuth, seedDemo, soloSeed, startScheduler, sweepAllBytes, workflowHost } = await import("@os-playground/kernel");
    const { broadcastChangeBus, changeKeys, chooseChangeBus } = await import("./lib/changeBus");
    const { chooseByteStore, chooseLedger } = await import("@os-playground/store");
    const { higgsFromEnv } = await import("@os-playground/higgs");
    const ledger = chooseLedger(process.env, kernelEnv().root);
    const bytes = chooseByteStore(process.env, kernelEnv().root);

    if (!ledger.ok)
    {
        throw new Error(`[shell] DB 를 열지 못했어요: ${ledger.reason}`);
    }

    await installStore(ledger.store);
    installByteStore(bytes.bytes);
    installHiggs(higgsFromEnv(process.env));

    // ⚠ 「바뀌었음」 버스(2026-11-11). 서버가 여럿인 운영에서는 Supabase Broadcast 로 인스턴스 사이에 퍼뜨리고, 그 밖에는 메모리 버스다(`lib/changeBus.ts`)
    const changes = chooseChangeBus(process.env);

    if (changes.kind === "supabase")
    {
        const { supabaseBroadcastChannel } = await import("./lib/changeBusSupabase");

        const keys = changeKeys(changes.key);

        installChangeBus(broadcastChangeBus(supabaseBroadcastChannel(changes.url, changes.key, keys.topic), keys.secret, { onError: (error) => console.error("[shell] 「바뀌었음」을 Broadcast 로 보내지 못했어요", error) }));
    }

    if (!bytes.ok)
    {
        console.error(`[shell] 바이트 저장소를 닫았어요: ${bytes.reason}`);
    }
    // ⚠ 로컬 어댑터면 시드의 조직 둘 · 계정 셋을 세운다(`LOCAL_SEED=solo` 면 Playground 와 김지수 하나)(`npm run dev` 와 e2e 가 그 계정으로 들어간다). Supabase 어댑터면 아무것도 세우지 않는다
    // ⚠ 맞추기 재료의 포트는 조직을 가리지 않는 읽기라 커널의 설정에 싣지 않고 DB 를 고른 답(`ledger.store`)을 여기서만 넘긴다(2026-11-24)
    const auth = await prepareAuth(kernelEnv(), ledger.store);

    // ⚠ 조직마다 하모니와 사람마다의 기본 프로젝트를 맞추고(2026-11-10 · 2026-11-20), 이어서 DB 의 줄을 지운 쪽(팀을 지운 마이그레이션, 2026-11-23)이 남긴 바이트를
    //    바이트 저장소에서 지운다. 실패는 로그만 남긴다
    //    기다리지 않는다(2026-11-24). 늦은 DB(1.2초 지연)에서 첫 요청이 3분 넘게 밀렸다(`docs/findings.md`). 맞추기 전에 온 요청이 하모니를 필요로 하는 길은
    //    스스로 맞춘다: 프로젝트 열기 · 조직 만들기 · 초대 받기가 `ensureHarmony` 를 부르고, 「홈」은 기본 프로젝트가 없으면 프로젝트 목록으로 간다(`homeLanding`)
    void ensureHarmonyAndDefaultProjects(kernelEnv(), ledger.store, new Date())
        .catch((error: unknown) => console.error("[shell] 하모니와 기본 프로젝트를 맞추지 못했어요", error))
        .then(() => sweepAllBytes(kernelEnv()))
        .catch((error: unknown) => console.error("[shell] 지울 바이트를 지우지 못했어요", error));

    // ⚠ 운영이 올리는 마켓 게시본(예전의 템플릿)을 맞춘다(2026-11-23). 전역 줄이라 조직마다가 아니라 한 번이고 멱등이다. 실패는 로그만 남긴다
    //    기다리지 않는다. 늦은 DB(1.2초 지연)에서 첫 요청이 40초 넘게 밀렸다. 맞추기 전에 온 요청은 지난번에 맞춘 줄(처음이면 빈 마켓)을 본다
    void ensureOperatorListings(kernelEnv().store, new Date()).catch((error: unknown) => console.error("[shell] 운영의 마켓 게시본을 맞추지 못했어요", error));

    // ⚠ 개발 서버의 로컬 어댑터면 데모 조직(캠프라인)을 처음 한 번 채운다. e2e(`next start`) · 배포한 서버 · Supabase 어댑터에서는 채우지 않고, `DEMO_SEED=off` 면 끈다
    //    혼자 쓰는 시드(`LOCAL_SEED=solo`, 2026-12-09)도 채우지 않는다. 데모는 사람 다섯이 있는 조직이라 「한 사람만 쓴다」는 시험과 맞지 않는다
    if (auth === "local" && process.env.NODE_ENV === "development" && process.env.DEMO_SEED !== "off" && !soloSeed())
    {
        const demo = await seedDemo(kernelEnv());

        if (demo.kind === "failed")
        {
            console.error(`[shell] 데모 데이터를 채우다 멈췄어요: ${demo.step}`);
        }
    }

    if (process.env.KERNEL_DURABLE === "workflow")
    {
        const { resumeHook, start } = await import("workflow/api");
        // ⚠ 훅이 아직 서지 않은 것을 가려내는 오류는 패키지의 내보내기 표에서 이 자리에만 있다. 버전을 업로드하면 다시 확인한다
        const { HookNotFoundError } = await import("workflow/internal/errors");
        const { sessionTurn } = await import("./workflows/session-turn");
        const { workflowRun } = await import("./workflows/workflow-run");

        // 코드로 짠 워크플로의 실행도 Workflow 로 넘긴다. 단계 안의 노드는 실행 주체의 연결로 커널이 한다
        installWorkflowLauncher(async (run) =>
        {
            await start(workflowRun, [run]);
        });
        installWorkflowHost(async (run) => workflowHost(run));

        /** 훅에 답을 넘긴다. 훅이 아직 서지 않았으면 `false` 이고 부른 쪽이 다시 해 본다 */
        const resumed = async (token: string, payload: Parameters<typeof resumeHook>[1]): Promise<boolean> =>
        {
            try
            {
                await resumeHook(token, payload);

                return true;
            }
            catch (error)
            {
                if (HookNotFoundError.is(error))
                {
                    return false;
                }

                throw error;
            }
        };

        // 승인의 답과 신호도 그 실행의 훅으로 넘긴다
        installWorkflowResumer(resumed);

        installDurable({
            start: async (turn) =>
            {
                await start(sessionTurn, [turn]);
            },
            resume: resumed,
        });
    }

    if (process.env.KERNEL_SCHEDULER !== "off" && process.env.NEXT_PHASE !== "phase-production-build")
    {
        startScheduler();
    }
}
