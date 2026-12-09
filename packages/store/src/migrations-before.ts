import { readdirSync } from "node:fs";

/**
 * 마이그레이션 하나를 재는 시험(`postgres-drop-*.test.ts` 같은)이 그 앞까지 붓는 파일들. 시험용이고 제품 코드는 부르지 않는다.
 *
 * ⚠ 그 시험은 앞선 스키마 위에서 **지금의** 저장소 코드로 줄을 심는다. 그 뒤에 더한 칸을 저장소가 읽고 쓰면 앞선 스키마에는 그 칸이 없어
 *    심기가 깨진다. 그래서 잴 파일 뒤에 온 것이라도 **칸을 더하기만 하고 잴 파일과 상관없는** 마이그레이션은 함께 붓는다. 그런 파일을 더하면
 *    `ADDITIVE` 에 이름을 적는다.
 */
const ADDITIVE: ReadonlyArray<string> = [
    // 프로젝트의 드라이브 자리 · 공간의 색인 커서 · Higgs 의 몸 칸(2026-11-25). 칸과 검사 제약만 더한다
    "20261125000000_higgs_drive.sql",
    // 세션의 작업 · 끝남 칸(2026-12-09). 칸과 제약만 더한다. 세션을 만드는 저장소 코드가 `task_id` 를 쓴다
    "20261209000000_session_task_closure.sql",
];

/** `name` 앞의 마이그레이션과, 그 뒤라도 칸을 더하기만 하는 마이그레이션을 차례대로. 뒤로 미는 것은 `name` 뒤에 온 것뿐이다(앞의 것은 제 차례에 붓는다) */
export const migrationsBefore = (directory: string, name: string): ReadonlyArray<string> =>
{
    const late = (each: string): number => (each >= name && ADDITIVE.includes(each) ? 1 : 0);

    return readdirSync(directory)
        .filter((each) => each.endsWith(".sql") && (each < name || ADDITIVE.includes(each)))
        .sort((a, b) => late(a) - late(b) || a.localeCompare(b));
};
