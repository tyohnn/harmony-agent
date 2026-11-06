import { dirname, join } from "node:path";

import { seatFolder } from "@os-playground/agents";

import { homesDir } from "./instances";
import { seedFolder } from "./workspace";

/**
 * 배포 × 자리의 디스크(실행 구조 C-3). 자리 하나(프로젝트 채널 · 팀 채널 · DM)마다 작업 폴더와 드라이브를 따로 둔다. 로컬 어댑터는 옛 홈 폴더 옆의
 * 폴더이고(`~/.os-playground/seats/<배포>/<자리>`. `KERNEL_SEATS` 로 바꾸고, 없으면 `KERNEL_HOMES` 의 옆이라 테스트의 임시 폴더를 따라간다), 샌드박스
 * 어댑터(C-6)는 그 자리의 지속 샌드박스 디스크다.
 *
 * | 자리 | 무엇 |
 * |---|---|
 * | `work/` | 작업 폴더. 처음 열 때 본보기 저장소를 펼친 제 git 저장소다. SDK 의 대화 기록 · 「항상 허용」 규칙이 이 경로마다 쌓인다 |
 * | `drive/` | 그 자리의 공간을 통째로 맞춘 드라이브(`seat-drive.ts`). 작업 폴더 밖이라 git 이 보지 않는다 |
 * | `drive-sync.json` | 어디까지 받았는지(맞춘 목록). 드라이브 밖에 둬 드라이브에 올라가지 않는다 |
 *
 * ⚠ **자리 폴더는 그 자리를 처음 여는 세션이 세운다.** 옛 홈 폴더(`~/.os-playground/homes/<배포>`)는 옮기지도 베끼지도 않는다. 옛 홈은 청중이 다른
 *    자리들이 함께 쓰던 디스크라서, 어느 자리에 베끼든 다른 자리의 파일이 그 자리의 청중에게 보이게 된다. 청중이 다른 자리의 파일을 기계마다 나눠 막으려던
 *    뜻이 사라진다.
 * ⚠ **자리가 생기기 전에 연 세션은 옛 홈에서 이어 간다**(세션 머리에 `seat` 이 없다, `registry.ts` 의 `placesOf`). SDK 가 대화 기록을 작업 폴더의
 *    경로마다 적어서, 폴더를 바꾸면 `resume` 이 그 대화를 찾지 못하기 때문이다. 그 세션에는 드라이브를 맞추지 않는다. 옛 홈에 섞인 다른 자리의 파일이
 *    이 자리의 공간으로 올라가지 않게 한다.
 * ⚠ **로컬 어댑터는 자리 사이를 막지 않는다.** 모든 자리가 같은 호스트 사용자의 폴더라 셸로 다른 자리의 `drive/` 를 읽을 수 있다. 파일 장부 · 로컬
 *    바이트 저장소도 같은 호스트에 있어 새로 열리는 것은 아니다. 자리 사이를 막는 것은 샌드박스 어댑터(C-6)의 몫이다.
 */
export const seatsDir = (env: NodeJS.ProcessEnv = process.env): string =>
    (env.KERNEL_SEATS ?? "") === "" ? join(dirname(homesDir(env)), "seats") : (env.KERNEL_SEATS ?? "");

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

/** 자리의 작업 폴더를 마련한다. 없으면 본보기 저장소를 펼친다. 자리의 이름이 밖으로 나가면 `undefined` 다 */
export const prepareSeat = (root: string, seat: string): SeatPlaces | undefined =>
{
    const places = seatPlaces(seat);

    if (places !== undefined)
    {
        seedFolder(root, places.work);
    }

    return places;
};
