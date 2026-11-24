import { describe, expect, it } from "vitest";

import type { TenantUpkeep } from "./store-upkeep";
import { upkeepDue } from "./upkeep";

const SYSTEM = "지금의 지침";

const settled: TenantUpkeep = { tenantId: "t", harmony: { instanceId: "h", system: SYSTEM }, strayProjects: 0, unsettledMembers: [] };

describe("서버가 뜰 때 맞출 조직", () =>
{
    it("하모니가 있고 지침이 같으며 모든 프로젝트를 하모니가 맡고 구성원마다 기본 프로젝트가 서 있으면 건너뛴다", () =>
    {
        expect(upkeepDue(settled, SYSTEM)).toBe(false);
    });

    it("하모니가 없거나, 지침이 다르거나, 하모니가 맡지 않은 프로젝트가 있거나, 기본 프로젝트가 덜 선 구성원이 있으면 맞춘다", () =>
    {
        expect(upkeepDue({ tenantId: "t", strayProjects: 0, unsettledMembers: [] }, SYSTEM)).toBe(true);
        expect(upkeepDue({ ...settled, harmony: { instanceId: "h", system: "지난 지침" } }, SYSTEM)).toBe(true);
        expect(upkeepDue({ ...settled, strayProjects: 1 }, SYSTEM)).toBe(true);
        expect(upkeepDue({ ...settled, unsettledMembers: ["u"] }, SYSTEM)).toBe(true);
    });
});
