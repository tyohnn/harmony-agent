import { dirname, join } from "node:path";

import { seatFolder } from "@os-playground/agents";

import { homesDir } from "./instances";
import { plantsOnServer, seedFolder, seedFolderFrom, type Seed } from "./workspace";

/**
 * 고용한 에이전트 × 자리의 디스크(실행 구조 C-3). 자리 하나(프로젝트 채널 · 팀 채널 · DM)마다 작업 폴더와 드라이브를 따로 둔다. 로컬 어댑터는 옛 홈 폴더 옆의
 * 폴더이고(`~/.os-playground/seats/<고용한 에이전트>/<자리>`. `KERNEL_SEATS` 로 바꾸고, 없으면 `KERNEL_HOMES` 의 옆이라 테스트의 임시 폴더를 따라간다), 샌드박스
 * 어댑터(C-6)는 그 자리의 지속 샌드박스 디스크다.
 *
 * | 자리 | 무엇 |
 * |---|---|
 * | `work/` | 작업 폴더. 처음 열 때 본보기 저장소를 펼친 제 git 저장소다. SDK 의 대화 기록이 이 경로마다 쌓인다. 이 폴더의 `CLAUDE.md` · `.claude/` 설정은 읽지 않고, 「항상 허용」의 규칙은 DB 에 둔다(`permission-rules.ts`) |
 * | `drive/` | 그 자리의 공간을 통째로 맞춘 드라이브(`seat-drive.ts`). 작업 폴더 밖이라 git 이 보지 않는다 |
 * | `drive-sync.json` | 어디까지 받았는지(맞춘 목록). 드라이브 밖에 둬 드라이브에 올라가지 않는다 |
 *
 * ⚠ **자리 폴더는 그 자리를 처음 여는 세션이 세운다.** 옛 홈 폴더(`~/.os-playground/homes/<고용한 에이전트>`)는 옮기지도 베끼지도 않는다. 옛 홈은 청중이 다른
 *    자리들이 함께 쓰던 디스크라서, 어느 자리에 베끼든 다른 자리의 파일이 그 자리의 청중에게 보이게 된다. 청중이 다른 자리의 파일을 기계마다 나눠 막으려던
 *    뜻이 사라진다.
 * ⚠ **고용한 에이전트의 세션은 모두 그 자리에서 일한다.** 자리를 나누기 전의 세션 · 배포된 데이터가 없어 옛 홈에서 이어 가는 길은 두지 않았다. 머리에 자리가
 *    없는 세션도 그 세션의 자리를 다시 정해 그 자리에서 일한다(`registry.ts` 의 `placesOf`).
 * ⚠ **로컬 어댑터는 자리 사이를 막지 않는다.** 그래서 여러 사람이 쓰는 고용한 에이전트에서는 드라이브를 맞추지 않는다(`seatDriveMirrors`). 모든 자리가 같은 호스트 사용자의 폴더라 셸로 다른 자리의 `drive/` 를 읽을 수 있다. 파일 DB · 로컬
 *    바이트 저장소도 같은 호스트에 있어 새로 열리는 것은 아니다. 자리 사이를 막는 것은 샌드박스 어댑터(C-6)의 몫이다.
 */
export const seatsDir = (env: NodeJS.ProcessEnv = process.env): string =>
    (env.KERNEL_SEATS ?? "") === "" ? join(dirname(homesDir(env)), "seats") : (env.KERNEL_SEATS ?? "");

/**
 * 자리의 디스크에 드라이브를 맞추는가(Vercel 보안 리뷰 #28, 2026-11-08). 맞추면 그 대화의 청중만 볼 DM · 비공개 공간의 파일이 통째로 호스트의
 * 디스크에 내려온다. 로컬 어댑터(자식 프로세스 · 같은 프로세스)는 자리 사이를 막지 않아, 같은 호스트에서 실행되는 다른 사람의 턴이 셸로 그 파일을 읽는다.
 *
 * | `KERNEL_SEAT_DRIVE` | 맞추는가 |
 * |---|---|
 * | `on` | 맞춘다. 혼자 쓰는 로컬 개발에서 켠다 |
 * | `off` | 맞추지 않는다 |
 * | 없음 | 자리마다 기계를 나누는 어댑터(`isolated`, 샌드박스 C-6)면 맞춘다. 아니면 여러 사람이 쓰는 배포한 서버(Vercel · `NODE_ENV=production`)에서는 맞추지 않고, 그 밖(로컬 개발)이면 맞춘다 |
 *
 * ⚠ 맞추지 않아도 에이전트는 드라이브 도구(`drive.*`)로 서버를 거쳐 읽고 쓴다. 그 길은 청중 판정을 지난다.
 * ⚠ 샌드박스 어댑터에서는 자리의 디스크가 그 자리의 샌드박스에만 있어 다른 자리의 셸이 닿지 못한다(Vercel 보안 리뷰 #28 · #29 를 닫는다).
 */
export const seatDriveMirrors = (env: NodeJS.ProcessEnv = process.env, isolated = false): boolean =>
{
    switch (env.KERNEL_SEAT_DRIVE)
    {
        case "on":
            return true;
        case "off":
            return false;
        default:
            return isolated || (env.VERCEL === undefined && env.NODE_ENV !== "production");
    }
};

export interface SeatPlaces
{
    readonly work: string;
    readonly drive: string;
    readonly manifest: string;
}

/** 자리의 폴더들. 자리의 이름이 밖으로 나가면 `undefined` 다 */
export const seatPlaces = (seat: string): SeatPlaces | undefined =>
{
    const folder = seatFolder(seat);

    if (folder === undefined)
    {
        return undefined;
    }

    const base = join(seatsDir(), ...folder.split("/"));

    return { work: join(base, "work"), drive: join(base, "drive"), manifest: join(base, "drive-sync.json") };
};

/** 자리의 폴더와 서버가 그 작업 폴더를 펼칠지. 자리의 이름이 밖으로 나가거나 샌드박스 실행기면 펼치지 않는다(`plantsOnServer`) */
const plantedSeat = (seat: string): { readonly places: SeatPlaces | undefined; readonly plant: boolean } =>
{
    const places = seatPlaces(seat);

    return { places, plant: places !== undefined && plantsOnServer() };
};

/**
 * 자리의 작업 폴더를 마련한다. 없으면 본보기 저장소를 펼친다. 자리의 이름이 밖으로 나가면 `undefined` 다.
 * 샌드박스 실행기면 서버의 디스크에는 펼치지 않고 자리의 경로만 돌려준다(`plantedSeat`)
 */
export const prepareSeat = (root: string, seat: string): SeatPlaces | undefined =>
{
    const { places, plant } = plantedSeat(seat);

    if (places !== undefined && plant)
    {
        seedFolder(root, places.work);
    }

    return places;
};

/**
 * 자리의 작업 폴더를 원본으로 마련한다(2026-11-08). 원본이 없으면 본보기다. 이미 있으면 원본을 읽지 않고 그대로 쓴다. 원본을 받지 못하면 던지고
 * 폴더는 서지 않는다. 자리의 이름이 밖으로 나가면 `undefined` 다. 샌드박스 실행기면 원본을 읽지 않고 자리의 경로만 돌려준다(원본은 샌드박스가 받는다)
 */
export const prepareSeatFrom = async (root: string, seat: string, seed: (() => Promise<Seed>) | undefined): Promise<SeatPlaces | undefined> =>
{
    const { places, plant } = plantedSeat(seat);

    if (places === undefined || !plant)
    {
        return places;
    }

    if (seed === undefined)
    {
        seedFolder(root, places.work);
    }
    else
    {
        await seedFolderFrom(places.work, seed);
    }

    return places;
};
