import { createHash, createHmac } from "node:crypto";
import { prisma } from "./prisma.server.js";
import { sendMail } from "./mail.server.js";
import { brandPortalEmail } from "./portal-email-brand.server.js";

const LOGIN_URL = "https://konto.letmebowl-catering.de/login";
const PORTAL_ALERT_URL = "https://www.letmebowl-catering.de/api/cockpit/portal-registrations";
const isEnglish = l => l === "en";
const safe = value => String(value ?? "").replace(/[&<>"']/g, c => ({
  "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
}[c]));
const validAddress = value => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value||""));

export async function queueRegistrationNotices(user, locale="de", tx=prisma) {
  if (!user?.id || !validAddress(user.email)) throw new Error("registration_notice_invalid");
  await tx.portalAccountNotice.createMany({data:[
    {userId:user.id,kind:"registration_receipt",recipient:user.email,locale:isEnglish(locale)?"en":"de"},
    {userId:user.id,kind:"registration_push",recipient:user.email,locale:isEnglish(locale)?"en":"de"},
  ],skipDuplicates:true});
}
export async function queueApprovalNotice(user, locale="de", tx=prisma) {
  if (!user?.id || !validAddress(user.email)) throw new Error("approval_notice_invalid");
  const receipt = await tx.portalAccountNotice.findUnique({
    where: { userId_kind: { userId: user.id, kind: "registration_receipt" } },
    select: { locale: true },
  });
  await tx.portalAccountNotice.createMany({data:[{
    userId:user.id,kind:"approval_email",recipient:user.email,locale:isEnglish(receipt?.locale ?? locale)?"en":"de",
  }],skipDuplicates:true});
}
function makeMail(kind, user, locale) {
  const en=isEnglish(locale), pending=kind==="registration_receipt";
  const greeting=en?"Hello "+safe(user.firstName)+",":"Guten Tag "+safe(user.firstName)+",";
  const subject=pending
    ? en?"Let Me Bowl · Your company registration has been received":"Let Me Bowl · Ihre Firmenregistrierung ist eingegangen"
    : en?"Let Me Bowl · Your company account is active":"Let Me Bowl · Ihr Firmenkonto wurde freigeschaltet";
  const title=pending
    ? en?"We received your registration":"Wir haben Ihre Registrierung erhalten"
    : en?"Your company account is ready":"Ihr Firmenkonto ist freigeschaltet";
  const message=pending
    ? en?"We are reviewing your company account application. We will email you as soon as your access is approved."
      :"Wir prüfen Ihren Antrag auf ein Firmenkonto und informieren Sie per E-Mail, sobald Ihr Zugang freigeschaltet wurde."
    : en?"Your company access has been activated. You can now sign in with your email address and password to manage your orders, addresses and invoices."
      :"Ihr Firmenzugang wurde freigeschaltet. Sie können sich jetzt mit Ihrer E-Mail-Adresse und Ihrem Passwort anmelden und Ihre Bestellungen, Adressen und Rechnungen verwalten.";
  const invoice=user.invoicePurchaseEnabled
    ? en?"Invoice purchases are also approved for your account.":"Auch der Rechnungskauf ist für Ihr Firmenkonto freigegeben."
    : en?"Invoice purchase is approved separately and is not automatically available.":"Rechnungskauf wird separat geprüft und ist nicht automatisch freigegeben.";
  const label=en?"Sign in to your account":"Zum Kundenkonto";
  const html=[
    '<h1 style="font-size:24px;color:#17281d;line-height:1.25;margin:0 0 18px">',title,'</h1>',
    '<p>',greeting,'</p><p>',message,'</p>',
    '<p style="padding:13px 16px;border-radius:12px;background:#eef1e6;color:#234c30;">',invoice,'</p>',
    pending?"":'<p><a href="'+LOGIN_URL+'" style="display:inline-block;background:#234c30;color:#fff;border-radius:9px;padding:12px 18px;text-decoration:none;">'+label+'</a></p>',
    '<p>',en?"Best regards":"Freundliche Grüße",'<br>Let Me Bowl Catering</p>'
  ].join("");
  const text=[title,greeting,message,invoice,...(pending?[]:[LOGIN_URL]),"Let Me Bowl Catering"].join("\n\n");
  return {to:user.email,subject,html:pending ? html : brandPortalEmail(html, subject, { approvalLocale: en ? "en" : "de" }),text};
}
async function sendRegistrationPush(user) {
  const secret=String(process.env.PORTAL_COCKPIT_BRIDGE_SECRET||"");
  if(!/^[a-f0-9]{64,128}$/i.test(secret))throw new Error("portal_push_not_configured");
  const payload=JSON.stringify({type:"registered",userId:user.id,company:String(user.companyName||"").slice(0,120)});
  const timestamp=Date.now().toString();
  const digest=createHash("sha256").update(payload).digest("hex");
  const mac=["v1","POST","/api/cockpit/portal-registrations",timestamp,digest].join("\n");
  const signature=createHmac("sha256",secret).update(mac).digest("hex");
  const result=await fetch(PORTAL_ALERT_URL,{method:"POST",headers:{
    "content-type":"application/json","X-LMB-Portal-Timestamp":timestamp,"X-LMB-Portal-Signature":signature
  },body:payload,redirect:"error",cache:"no-store",signal:AbortSignal.timeout(8500)});
  if(!result.ok)throw new Error("portal_push_http_"+result.status);
}
/** Claim before sending so the worker and the web process cannot send concurrently. */
export async function dispatchPortalAccountNotices({userId=null,limit=12}={}) {
  const criteria={sentAt:null,nextAttemptAt:{lte:new Date()},attempts:{lt:12},...(userId?{userId}:{})};
  const pending=await prisma.portalAccountNotice.findMany({where:criteria,orderBy:{createdAt:"asc"},take:limit});
  const outcome={sent:0,failed:0};
  for(const record of pending){
    const leased=await prisma.portalAccountNotice.updateMany({
      where:{id:record.id,sentAt:null,nextAttemptAt:{lte:new Date()},attempts:{lt:12}},
      data:{attempts:{increment:1},nextAttemptAt:new Date(Date.now()+120000)},
    });
    if(leased.count!==1)continue;
    try{
      const user=await prisma.portalUser.findUnique({where:{id:record.userId},
        select:{id:true,firstName:true,companyName:true,email:true,isAdmin:true,isActive:true,invoicePurchaseEnabled:true}});
      if(!user||user.isAdmin||!validAddress(user.email))throw new Error("account_unavailable");
      if(record.kind==="approval_email"&&!user.isActive)throw new Error("account_not_activated");
      if(record.kind==="registration_push")await sendRegistrationPush(user);
      else if(["registration_receipt","approval_email"].includes(record.kind))await sendMail(makeMail(record.kind,user,record.locale));
      else throw new Error("unknown_notice_kind");
      await prisma.portalAccountNotice.update({where:{id:record.id},data:{sentAt:new Date(),lastError:null}});
      outcome.sent++;
    }catch(error){
      const code=error instanceof Error?error.message.slice(0,110):"unknown";
      const wait=Math.min(1440,Math.pow(2,Math.min(10,record.attempts+1)));
      await prisma.portalAccountNotice.update({where:{id:record.id},
        data:{lastError:code,nextAttemptAt:new Date(Date.now()+wait*60000)}});
      console.error("Portal notification delivery",record.kind,code.replace(/[^a-z_0-9:-]/gi,"").slice(0,90));
      outcome.failed++;
    }
  }
  return outcome;
}
