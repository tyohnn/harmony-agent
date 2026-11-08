import { query } from "@anthropic-ai/claude-agent-sdk";
import type { Networking, SessionSeat } from "@os-playground/agents";

import { executeTurn, type RunnerTurn } from "./execute";
import type { SdkQuery } from "./sdk";
import { decodeFromRunner, decodeToRunner, encodeLine, type FromRunner, type ToRunner } from "./wire";

/**
 * 「배포 × 자리의 실행기를 띄운다」 포트(실행 구조 C-1). 서버(`real.ts`)는 이 포트로 실행기와 연결 하나를 맺고 차례 하나를 넘긴다.
 *
 * ⚠ **자리(`RunnerSeat`)는 배포 × 자리(프로젝트 채널 | 팀 채널 | DM)다.** 배포 없이 연 세션은 세션 하나가 자리다. 샌드박스 어댑터는
 *    자리마다 지속 샌드박스 하나를 켠다. 로컬 어댑터는 자리를 이름으로만 쓰고 차례마다 자식 프로세스를 띄운다(`local.ts`).
 * ⚠ **환경(`env`)은 어댑터가 실행기 프로세스에 준다.** 명세에는 모델의 열쇠를 싣지 않는다. 서버는 `runnerEnv` 로 고른 이름만 넘긴다.
 *    그 차례의 대리 열쇠(모델의 길 · 앱 서버의 대리)가 여기로 간다. 모델의 진짜 열쇠는 가지 않는다(C-5, `../turn-proxy.ts`). `os` 서버는 열쇠 없이
 *    연결로 잇는다(`link-mcp.ts`). 샌드박스 어댑터도 연결의 말(`mcp` 포함)을 그대로 옮기기만 하면 된다.
 * ⚠ 어댑터는 셋이다. 자식 프로세스(`local.ts`, 기본) · 같은 프로세스(`inlineHost`, Vercel 처럼 자식 프로세스로 TS 를 돌리지 못하는 곳과
 *    테스트) · 샌드박스(`sandbox.ts`, C-6). 샌드박스만 자리마다 기계를 나눈다(`isolatesSeats`).
 */
export interface RunnerSeat
{
    /** 자리의 이름. 배포가 있으면 `<배포>/<자리>`, 없으면 `session/<세션>` 이다(`seatKey`) */
    readonly key: string;
    /** 자리의 컴퓨터 규격. 배포가 가리키는 환경의 vCPU 와 네트워크다. 샌드박스 어댑터만 읽고, 없으면 기본값으로 켠다 */
    readonly computer?: SeatComputer;
    /**
     * 자리의 환경이 든 비밀(푼 값, 2026-11-08). 서버는 자리마다 기계를 나누는 어댑터(`isolatesSeats`, 샌드박스)에만 싣는다. 환경 변수(`env`)는 실행기의
     * 환경에 더해 모델의 셸에 들어가고, 네트워크 시크릿(`headers`)은 바깥 프록시가 그 호스트로 가는 요청에 붙인다(실행기 안에는 가지 않는다).
     * 자식 프로세스 · 같은 프로세스 어댑터는 같은 기계의 다른 차례가 프로세스 환경을 읽을 수 있어 받지 않는다.
     *
     * ⚠ 값이 든 모양이다. 로그 · 오류 · 사건 · 명세에 싣지 않는다. 실행기의 열쇠(`ANTHROPIC_*` · `OS_PLAYGROUND_*`)는 늘 이것보다 먼저다.
     */
    readonly secrets?: SeatSecrets;
}

export interface SeatSecrets
{
    readonly env: Readonly<Record<string, string>>;
    readonly headers: ReadonlyArray<{ readonly host: string; readonly header: string; readonly value: string }>;
}

/** 실행기의 환경에 자리의 환경 변수를 더한다. 받은 환경(실행기의 열쇠 · 고른 이름)이 늘 이긴다. 샌드박스 어댑터가 쓴다 */
export const withSeatEnv = <T extends string | undefined>(seat: RunnerSeat, env: Readonly<Record<string, T>>): Record<string, string | T> => ({ ...(seat.secrets?.env ?? {}), ...env });

export interface SeatComputer
{
    readonly vcpus: number;
    readonly networking: Networking;
}

/**
 * 세션 하나가 도는 실행기의 자리. 배포의 세션이면 배포 × 자리(프로젝트 채널 · 팀 채널 · DM 을 연 사람)이고, 배포 없이 연 세션이면 그 세션이다.
 *
 * ⚠ 코디네이터의 채널 세션과 그 채널 스레드의 세션은 같은 배포면 같은 자리다. 디스크(작업 폴더 · 나중의 `/drive/`)를 함께 쓴다.
 */
export const seatKey = (sessionId: string, instanceId: string | undefined, seat: SessionSeat): string =>
{
    if (instanceId === undefined)
    {
        return `session/${sessionId}`;
    }

    const channel = seat.channel;
    const place = channel === undefined ? `dm:${seat.openedBy ?? "system"}` : channel.kind === "team" ? `team:${channel.teamId}` : `project:${channel.projectId}`;

    return `${instanceId}/${place}`;
};

/**
 * 실행기에 넘기는 서버의 환경 이름. 실행기 안에서는 모델이 셸로 환경을 읽을 수 있으므로, 서버의 비밀(장부 · 서명 · 금고의 열쇠)이 따라가지
 * 않게 고른 이름만 넘긴다. 셸 · 언어 · 임시 폴더 · 프록시 · 인증서와 클로드 코드가 읽는 설정 폴더다.
 *
 * ⚠ **모델의 열쇠(`ANTHROPIC_*`)는 여기에 없다**(C-5). 서버가 짧은 대리 열쇠와 대리 창구의 주소를 따로 싣는다(`../turn-proxy.ts`).
 */
const RUNNER_ENV = /^(PATH|PATHEXT|HOME|USER|USERNAME|LOGNAME|SHELL|COMSPEC|SYSTEMROOT|APPDATA|LOCALAPPDATA|USERPROFILE|LANG|LANGUAGE|LC_[A-Z]+|TZ|TERM|TMPDIR|TEMP|TMP|XDG_[A-Z_]+|NODE_ENV|NODE_EXTRA_CA_CERTS|SSL_CERT_FILE|SSL_CERT_DIR|HTTPS?_PROXY|NO_PROXY|CLAUDE_CONFIG_DIR)$/i;

/** 서버의 환경에서 실행기에 넘길 것만 고른다(`RUNNER_ENV`) */
export const runnerEnv = (env: Readonly<Record<string, string | undefined>>): Record<string, string | undefined> =>
    Object.fromEntries(Object.entries(env).filter(([name]) => RUNNER_ENV.test(name)));

export interface RunnerLink
{
    readonly send: (message: ToRunner) => void;
    /** 실행기가 보낸 말. 실행기가 끝나거나 연결이 닫히면 끝난다 */
    readonly received: AsyncIterable<FromRunner>;
    readonly close: () => void;
}

export interface RunnerHost
{
    /**
     * 자리마다 기계를 나누는지. 나누면 한 자리의 셸이 다른 자리의 디스크를 읽지 못하므로 자리의 디스크에 드라이브를 맞춘다(`seats.ts` 의 `seatDriveMirrors`).
     * 샌드박스 어댑터만 `true` 다
     */
    readonly isolatesSeats?: boolean;
    readonly open: (seat: RunnerSeat, env: Readonly<Record<string, string | undefined>>) => RunnerLink;
}

/** 넣는 대로 꺼내는 비동기 줄. 끝을 알리면 남은 것을 다 꺼낸 뒤 끝난다 */
export const messageQueue = <A>(): { readonly push: (item: A) => void; readonly end: () => void; readonly items: AsyncIterable<A> } =>
{
    const buffered: Array<A> = [];
    let wake: (() => void) | undefined;
    let ended = false;

    const notify = (): void =>
    {
        const waiting = wake;

        wake = undefined;
        waiting?.();
    };

    return {
        push: (item) =>
        {
            if (!ended)
            {
                buffered.push(item);
                notify();
            }
        },
        end: () =>
        {
            ended = true;
            notify();
        },
        items: {
            [Symbol.asyncIterator]: async function* (): AsyncGenerator<A>
            {
                while (true)
                {
                    const next = buffered.shift();

                    if (next !== undefined)
                    {
                        yield next;
                        continue;
                    }

                    if (ended)
                    {
                        return;
                    }

                    await new Promise<void>((resolve) =>
                    {
                        wake = resolve;
                    });
                }
            },
        },
    };
};

/**
 * 같은 프로세스에서 도는 실행기. 말은 줄로 옮겼다가 다시 읽어 넘긴다. 자식 프로세스와 같은 모양만 오가게 해, 명세나 말에 직렬화하지
 * 못하는 것이 섞이면 여기서도 드러난다.
 */
export const inlineHost = (sdk: SdkQuery = query): RunnerHost => ({
    open: (_seat, env) =>
    {
        const queue = messageQueue<FromRunner>();
        let turn: RunnerTurn | undefined;

        const toServer = (message: FromRunner): void =>
        {
            const decoded = decodeFromRunner(encodeLine(message));

            if (decoded !== undefined)
            {
                queue.push(decoded);
            }
        };

        return {
            send: (message) =>
            {
                const decoded = decodeToRunner(encodeLine(message));

                if (decoded?.type === "start" && turn === undefined)
                {
                    turn = executeTurn(decoded.spec, env, toServer, sdk);
                    void turn.done.finally(queue.end);

                    return;
                }

                if (decoded !== undefined)
                {
                    turn?.deliver(decoded);
                }
            },
            received: queue.items,
            close: queue.end,
        };
    },
});
