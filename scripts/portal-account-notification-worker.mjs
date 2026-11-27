import { prisma } from "../app/lib/prisma.server.js";
import { dispatchPortalAccountNotices } from "../app/lib/account-notices.server.js";

// Private Railway cron worker: never sends messages without an explicit opt-in.
if(process.env.PORTAL_NOTICES_ENABLED!=="true" || !process.env.DATABASE_URL){
  console.error("Portal notification worker not configured");
  process.exitCode=1;
}else{
  try {
    const result=await dispatchPortalAccountNotices({limit:25});
    console.log("PORTAL_NOTICE_BATCH "+JSON.stringify(result));
  }catch(error){
    console.error("PORTAL_NOTICE_BATCH_ERROR "+(error instanceof Error?error.name:"unknown"));
    process.exitCode=1;
  }
}
await prisma.$disconnect();
