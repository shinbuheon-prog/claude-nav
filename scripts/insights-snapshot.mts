// RV-52: 공식 문서 확인 없이 일별 지표 스냅샷만 저장한다. 실행: npm run insights:snapshot
import { takeDailySnapshot } from "../src/lib/insights/snapshot";
import { prisma } from "../src/lib/db";

const snap = await takeDailySnapshot();
console.log(`일별 스냅샷 저장: ${snap.day} (Gold ${snap.metrics.gold}건, 재확인 대기 ${snap.metrics.reconfirmPending}건)`);
await prisma.$disconnect();
