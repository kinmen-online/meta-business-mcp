import { beforeEach } from "vitest";
import { resetPageTokenCache } from "../src/graph";

// Page token 快取是 isolate 層級的全域狀態，每個測試都要從空的開始，否則結果會依執行順序而變。
beforeEach(() => resetPageTokenCache());
