import { specOf, type AppCredentialAccess, type EnvironmentSpec, type SessionRecord } from "@os-playground/agents";

import { type KernelConfig } from "./config";
import { defaultEnvironmentOf, environmentOfDeployment } from "./environments";

/**
 * 세션이 도는 설정(13단계). 배포의 세션은 그 배포의 컴퓨터가 뜬 설정을, 배포 없는 세션은 그 세션이 적은 환경(없으면 조직의 기본 환경)의
 * 지금 설정을 따른다.
 *
 * ⚠ **환경의 「앱 자격 증명」(`computer.app_credentials`)은 커널이 지킨다.** 세션 · 배포에 묶인 부름은 그 설정의 금고 줄을 설정에 싣고
 *    (`withSessionCredentials` · `withDeploymentCredentials`), 금고의 토큰을 꺼내는 `bearerFor` 가 그 줄에 없는 앱의 토큰을 내주지 않는다. 그 앱은
 *    지켜지는 앱을 연결하지 않았을 때와 같은 길로 간다(모델 길에 넘기지 않고, 화면 길은 연결부터 하라는 답이다).
 * ⚠ 배포의 세션은 배포가 지금 가리키는 환경이 아니라 컴퓨터가 뜬 설정을 따른다. 환경을 고쳐도 다시 띄우기 전까지는 뜬 설정이고, 배포 카드가
 *    옛 설정이라고 알린다. 다른 칸(네트워크 · 패키지 · 자원 · 드라이브)과 같은 규칙이다.
 * ⚠ 세션 · 배포에 묶이지 않은 부름(앱 목록의 연결 상태 · 연결하기 · 세션 없이 부른 화면의 목록)은 금고 줄을 싣지 않아 조직의 자격 증명을 쓴다.
 */
const NO_CREDENTIALS: AppCredentialAccess = { type: "listed", app_ids: [] };

/** 배포의 컴퓨터가 뜬 설정. 컴퓨터가 아직 없으면 배포가 가리키는 환경의 지금 설정이다. 없는 배포면 `undefined` 다 */
const deploymentSpec = async (deploymentId: string, config: KernelConfig): Promise<EnvironmentSpec | undefined> =>
{
    const computer = await config.store.getComputer(config.tenantId, deploymentId);

    if (computer !== undefined)
    {
        return computer.spec;
    }

    const deployment = await config.store.getInstance(config.tenantId, deploymentId);

    return deployment === undefined ? undefined : specOf(await environmentOfDeployment(deployment, config));
};

/** 세션이 지금 도는 설정 */
export const sessionSpec = async (record: Pick<SessionRecord, "instanceId" | "environmentId">, config: KernelConfig): Promise<EnvironmentSpec> =>
{
    const deployed = record.instanceId === undefined ? undefined : await deploymentSpec(record.instanceId, config);

    if (deployed !== undefined)
    {
        return deployed;
    }

    const recorded = record.environmentId === undefined ? undefined : await config.store.getEnvironment(config.tenantId, record.environmentId);

    return specOf(recorded ?? (await defaultEnvironmentOf(config)));
};

/** 세션에 묶인 부름의 설정. 그 세션이 도는 설정의 금고 줄만 쓴다. 없는 세션이면 어느 토큰도 쓰지 않는다 */
export const withSessionCredentials = async (sessionId: string, config: KernelConfig): Promise<KernelConfig> =>
{
    const record = await config.store.getSession(config.tenantId, sessionId);

    return { ...config, appCredentials: record === undefined ? NO_CREDENTIALS : (await sessionSpec(record, config)).computer.app_credentials };
};

/** 배포에 묶인 부름(앱 이벤트 구독)의 설정. 그 배포의 컴퓨터가 뜬 설정의 금고 줄만 쓴다. 없는 배포면 어느 토큰도 쓰지 않는다 */
export const withDeploymentCredentials = async (deploymentId: string, config: KernelConfig): Promise<KernelConfig> =>
    ({ ...config, appCredentials: (await deploymentSpec(deploymentId, config))?.computer.app_credentials ?? NO_CREDENTIALS });
