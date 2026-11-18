import { statusRoute } from "../statusRoute";

/** 배포된 에이전트를 일시 중지한다. 스케줄러와 웹훅이 더 실행하지 않는다 */
export const POST = statusRoute("pause");
