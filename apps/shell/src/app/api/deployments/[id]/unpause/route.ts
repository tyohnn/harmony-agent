import { statusRoute } from "../statusRoute";

/** 일시 중지한 배포를 다시 시작한다. 일정은 그다음 예약 시각부터 돌고, 지난 시각은 몰아서 돌리지 않는다 */
export const POST = statusRoute("unpause");
