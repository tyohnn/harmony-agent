import { statusRoute } from "../statusRoute";

/** 일시 중지한 배포된 에이전트를 다시 시작한다. 일정은 그다음 예약 시각부터 실행되고, 지난 시각은 몰아서 실행하지 않는다 */
export const POST = statusRoute("unpause");
