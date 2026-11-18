import { statusRoute } from "../statusRoute";

/** 일시 중지한 배포된 에이전트를 다시 시작한다 */
export const POST = statusRoute("unpause");
