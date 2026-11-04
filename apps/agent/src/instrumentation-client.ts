import { registerBrowser } from "@os-playground/monitoring/browser";

// 브라우저가 앱을 읽을 때 오류 보고를 세운다. 토큰이 없으면 아무것도 하지 않는다
registerBrowser("agent");
