import http from "k6/http";
import { check, sleep } from "k6";
// NEVER run against production without owner approval. Default: local.
const BASE = __ENV.BASE_URL || "http://localhost:3000";
export const options = {
  stages: [
    { duration: "30s", target: 5 },
    { duration: "1m", target: 10 },
    { duration: "30s", target: 0 },
  ],
  thresholds: { http_req_duration: ["p(95)<800"], http_req_failed: ["rate<0.01"] },
};
export default function () {
  const res = http.get(`${BASE}/health`);
  check(res, { "health 200": (r) => r.status === 200 });
  sleep(1);
}
