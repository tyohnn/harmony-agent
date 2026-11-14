import type { KernelConfig } from "../config";
import { platformClientSecret } from "../connector-installs";

/**
 * 미리 받은 번호의 클라이언트(7c-1). 운영 커넥터로 설치한 앱이고 서버에 그 커넥터의 비밀이 있으면 토큰 교환에 싣는다. 그 밖에는 공개 클라이언트다.
 * 연결하기(`connect.ts`)가 등록을 선택할 때 호출한다.
 */
export const preRegisteredClient = async (appId: string, clientId: string, config: KernelConfig): Promise<{ readonly clientId: string; readonly clientSecret?: string; readonly auth: "none" | "client_secret_post" }> =>
{
    const secret = await platformClientSecret(appId, config);

    return secret === undefined ? { clientId, auth: "none" } : { clientId, clientSecret: secret, auth: "client_secret_post" };
};
