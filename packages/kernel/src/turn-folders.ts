import { type KernelConfig } from "./config";
import { defaultGithubDeps, githubApp, type GithubApp, type GithubDeps } from "./github-app";
import { seedForSession, SeedUnavailable } from "./repository-seed";
import { prepareSeatFrom, seatPlaces, type SeatPlaces } from "./seats";
import { prepareWorkspace, seedFolderFrom, workspacePath, type Seed } from "./workspace";

/**
 * 실물 턴 앞에 작업 폴더를 마련한다(2026-11-08). 배포된 에이전트 없는 세션은 세션의 작업 폴더를, 배포된 에이전트의 세션은 그 자리의 작업 폴더를 처음 설 때 펼친다.
 * 원본은 환경의 저장소이고(`repository-seed.ts`), 없으면 본보기다.
 *
 * ⚠ **저장소를 받지 못하면 턴을 시작하지 않는다**(`unavailable`). 이유는 해요체이고 호출한 쪽이 `session.failed` 로 사람에게 보인다. 폴더는 서지 않아
 *    다음 턴에 다시 받는다. 본보기로 대신 펼치지 않는다. 그러면 에이전트가 엉뚱한 코드에서 일하고, 폴더가 서 버려 저장소가 다시 들어서지 못한다.
 * ⚠ 작업 폴더(머리의 `seat`)와 드라이브의 자리(지금 정한 자리)가 어긋나면 자리의 디스크를 내주지 않는다. 둘이 다른 자리를 가리키면 안 된다.
 * ⚠ 원본(`seed`)은 샌드박스 어댑터에도 넘긴다. 같은 차례에서는 한 번만 받는다.
 */
export interface TurnFolderRequest
{
    readonly id: string;
    readonly instanceId?: string;
    /** 배포된 에이전트의 세션이라 세션의 작업 폴더가 없는지 */
    readonly home: boolean;
    /** 세션의 작업 폴더(머리에 적힌 자리) */
    readonly cwd: string;
    /** 실행기의 자리(`seatKey`) */
    readonly seat: string;
}

export type TurnFolders =
    | { readonly kind: "ready"; readonly seatDisk?: SeatPlaces; readonly seed?: () => Promise<Seed> }
    | { readonly kind: "unavailable"; readonly reason: string };

export const prepareTurnFolders = async (request: TurnFolderRequest, config: KernelConfig, github: GithubApp = githubApp(), deps: GithubDeps = defaultGithubDeps()): Promise<TurnFolders> =>
{
    const seed = await seedForSession({ id: request.id, ...(request.instanceId === undefined ? {} : { instanceId: request.instanceId }) }, config, github, deps);
    const seated = seatPlaces(request.seat);

    try
    {
        if (!request.home)
        {
            await (seed === undefined ? Promise.resolve(prepareWorkspace(config.root, request.id)) : seedFolderFrom(workspacePath(request.id), seed));
        }

        const seatDisk = request.instanceId === undefined || seated === undefined || seated.work !== request.cwd ? undefined : await prepareSeatFrom(config.root, request.seat, seed);

        return { kind: "ready", ...(seatDisk === undefined ? {} : { seatDisk }), ...(seed === undefined ? {} : { seed }) };
    }
    catch (error)
    {
        if (error instanceof SeedUnavailable)
        {
            return { kind: "unavailable", reason: error.reason };
        }

        throw error;
    }
};
