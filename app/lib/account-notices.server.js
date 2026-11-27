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
function makeApprovalMail(user, locale) {
  const en = isEnglish(locale);
  const subject = en ? "Let Me Bowl · Your company account is active" : "Let Me Bowl · Ihr Firmenkonto wurde freigeschaltet";
  const title = en ? ["Your company account", "is ready."] : ["Ihr Firmenkonto", "ist freigeschaltet."];
  const name = String(user.firstName || "").trim();
  const greeting = (en ? "Hello" : "Guten Tag") + (name ? " " + name : "") + ",";
  const message = en
    ? "Sign in with your email address and password. Your orders, addresses and invoices are all in your account."
    : "melden Sie sich mit Ihrer E-Mail-Adresse und Ihrem Passwort an. Im Firmenkonto finden Sie Ihre Bestellungen, Adressen und Rechnungen.";
  const approved = Boolean(user.invoicePurchaseEnabled);
  const invoice = approved
    ? (en ? "You can now order on invoice." : "Sie können ab sofort auf Rechnung bestellen.")
    : (en ? "Invoice purchases require separate approval." : "Für den Rechnungskauf ist eine separate Freigabe erforderlich.");
  const action = en ? "Sign in to your account" : "Zum Firmenkonto";
  const signoff = en ? "Your Let Me Bowl team" : "Ihr Team von Let Me Bowl";
  const html = `<table width="100%" cellpadding="0" cellspacing="0" border="0" role="presentation">
<tr><td class="lmb-approval-hero" bgcolor="#f2f3e9" style="padding:24px 28px;background:#f2f3e9;border-top:1px solid #e1e5d7;border-bottom:1px solid #e1e5d7;">
<h1 class="lmb-approval-title" style="margin:0;font-family:Georgia,'Times New Roman',serif;font-size:36px;font-weight:700;line-height:1.12;color:#193624;">${title[0]}<br><em style="color:#49633c;">${title[1]}</em></h1>
</td></tr>
<tr><td class="lmb-approval-body" style="padding:23px 28px;font:16px/1.5 Arial,Helvetica,sans-serif;color:#25382c;">
<p style="margin:0 0 7px;">${safe(greeting)}</p><p style="margin:0 0 17px;">${message}</p>
<p style="margin:0 0 18px;padding:2px 0 2px 12px;border-left:3px solid ${approved ? "#86a467" : "#cbd3c2"};font-size:15px;color:#36543d;">${invoice}</p>
<table class="lmb-approval-cta" role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" bgcolor="#234c30" style="background:#234c30;border-radius:8px;mso-padding-alt:12px 21px;">
<a href="${LOGIN_URL}" style="display:block;padding:12px 21px;color:#ffffff;font:700 15px/22px Arial,Helvetica,sans-serif;text-decoration:none;">${action}</a>
</td></tr></table>
<p style="margin:17px 0 0;color:#526357;font-size:14px;">${signoff}</p>
</td></tr></table>`;
  const text = [title.join(" "), greeting, message, invoice, action + "\n" + LOGIN_URL, signoff].join("\n\n");
  return { to: user.email, subject, html: brandPortalEmail(html, subject, { approvalLocale: en ? "en" : "de" }), text };
}

function makeMail(kind, user, locale) {
  if (kind === "approval_email") return makeApprovalMail(user, locale);
  const en = isEnglish(locale);
  const greeting=en?"Hello "+safe(user.firstName)+",":"Guten Tag "+safe(user.firstName)+",";
  const subject=en?"Let Me Bowl · Your company registration has been received":"Let Me Bowl · Ihre Firmenregistrierung ist eingegangen";
  const title=en?"We received your registration":"Wir haben Ihre Registrierung erhalten";
  const message=en?"We are reviewing your company account application. We will email you as soon as your access is approved."
    :"Wir prüfen Ihren Antrag auf ein Firmenkonto und informieren Sie per E-Mail, sobald Ihr Zugang freigeschaltet wurde.";
  const invoice=user.invoicePurchaseEnabled
    ? en?"Invoice purchases are also approved for your account.":"Auch der Rechnungskauf ist für Ihr Firmenkonto freigegeben."
    : en?"Invoice purchase is approved separately and is not automatically available.":"Rechnungskauf wird separat geprüft und ist nicht automatisch freigegeben.";
  const html=[
    '<h1 style="font-size:24px;color:#17281d;line-height:1.25;margin:0 0 18px">',title,'</h1>',
    '<p>',greeting,'</p><p>',message,'</p>',
    '<p style="padding:13px 16px;border-radius:12px;background:#eef1e6;color:#234c30;">',invoice,'</p>',
    '<p>',en?"Best regards":"Freundliche Grüße",'<br>Let Me Bowl Catering</p>'
  ].join("");
  const text=[title,greeting,message,invoice,"Let Me Bowl Catering"].join("\n\n");
  return {to:user.email,subject,html,text};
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
