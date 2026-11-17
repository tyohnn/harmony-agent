import { describe, expect, it } from "vitest";

import { columnIndex, columnName, isDateFormat, numberText, serialDate } from "./xlsx";

describe("XLSX 미리 보기의 셀 읽기", () =>
{
    it("셀 주소의 칸 글자를 0 부터 세는 번호로 옮기고 다시 헤더 글자로 적는다", () =>
    {
        expect(["A1", "Z9", "AA10", "b3"].map(columnIndex)).toEqual([0, 25, 26, 1]);
        expect(columnIndex("12")).toBeUndefined();
        expect([0, 25, 26, 701, 702].map(columnName)).toEqual(["A", "Z", "AA", "ZZ", "AAA"]);
    });

    it("내장 날짜 서식과 y · m · d 가 든 사용자 서식만 날짜로 보고, 따옴표 안의 글자는 보지 않는다", () =>
    {
        expect(isDateFormat(14, undefined)).toBe(true);
        expect(isDateFormat(164, "yyyy\"년\" m\"월\" d\"일\"")).toBe(true);
        expect(isDateFormat(165, "#,##0\"days\"")).toBe(false);
        expect(isDateFormat(0, "General")).toBe(false);
        expect(isDateFormat(166, "[Red]0.00")).toBe(false);
    });

    it("날짜의 일련번호를 날짜로, 시각이 있으면 시각까지 적는다", () =>
    {
        expect(serialDate(46331)).toBe("2026-11-05");
        expect(serialDate(46331.5)).toBe("2026-11-05 12:00");
    });

    it("수는 부동소수의 꼬리를 자르고 그대로 적는다", () =>
    {
        expect(numberText("0.30000000000000004")).toBe("0.3");
        expect(numberText("1200")).toBe("1200");
    });
});
