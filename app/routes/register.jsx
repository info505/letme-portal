import {
  Form,
  redirect,
  useActionData,
  useLoaderData,
  useNavigation,
} from "react-router";
import { prisma } from "../lib/prisma.server.js";
import { hashPassword, getUserFromRequest } from "../lib/auth.server.js";
import { getLocaleFromRequest, dict, withLang } from "../lib/i18n.js";
import { syncCustomerToShopify } from "../lib/shopify.server.js";
import AuthFrame from "../components/AuthFrame.jsx";
import { AccountField as Field } from "../components/AccountUI.jsx";
import { queueRegistrationNotices, dispatchPortalAccountNotices } from "../lib/account-notices.server.js";

export async function loader({ request }) {
  const locale = getLocaleFromRequest(request);
  const user = await getUserFromRequest(request);

  if (user) {
    throw redirect(`/dashboard?lang=${locale}`);
  }

  return { locale };
}

export async function action({ request }) {
  const locale = getLocaleFromRequest(request);
  const t = dict[locale] || dict.de;
  const formData = await request.formData();

  const companyName = String(formData.get("companyName") || "").trim();
  const firstName = String(formData.get("firstName") || "").trim();
  const lastName = String(formData.get("lastName") || "").trim();
  const email = String(formData.get("email") || "").trim().toLowerCase();
  const phone = String(formData.get("phone") || "").trim();
  const street = String(formData.get("street") || "").trim();
  const houseNumber = String(formData.get("houseNumber") || "").trim();
  const postalCode = String(formData.get("postalCode") || "").trim();
  const city = String(formData.get("city") || "").trim();
  const country = String(formData.get("country") || "Deutschland").trim();
  const vatId = String(formData.get("vatId") || "").trim();
  const invoiceEmail = String(formData.get("invoiceEmail") || "").trim().toLowerCase();
  const password = String(formData.get("password") || "");
  const confirmPassword = String(formData.get("confirmPassword") || "");
  const privacyAccepted = String(formData.get("privacyAccepted") || "") === "on";

  const values = {
    companyName,
    firstName,
    lastName,
    email,
    phone,
    street, houseNumber, postalCode, city, country, vatId, invoiceEmail,
  };

  if (
    !companyName ||
    !firstName ||
    !lastName ||
    !email ||
    !phone || !street || !houseNumber || !postalCode || !city || !country || !invoiceEmail ||
    !password ||
    !confirmPassword
  ) {
    return {
      ok: false,
      locale,
      message: t.registerFillRequired || "Bitte alle Pflichtfelder ausfüllen.",
      values,
    };
  }

  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(invoiceEmail) ||
      !/^\d{5}$/.test(postalCode) ||
      [companyName, firstName, lastName, phone, street, houseNumber, city, country, vatId].some(value => value.length > 160)) {
    return {
      ok: false,
      locale,
      message:
        t.registerEmailInvalid || "Bitte gib eine gültige E-Mail-Adresse ein.",
      values,
    };
  }

  if (password.length < 8) {
    return {
      ok: false,
      locale,
      message:
        t.registerPasswordShort ||
        "Das Passwort muss mindestens 8 Zeichen lang sein.",
      values,
    };
  }

  if (password !== confirmPassword) {
    return {
      ok: false,
      locale,
      message:
        t.registerPasswordMismatch || "Die Passwörter stimmen nicht überein.",
      values,
    };
  }

  if (!privacyAccepted) {
    return {
      ok: false,
      locale,
      message:
        locale === "en"
          ? "Please confirm that the company account request may be processed."
          : "Bitte bestätige, dass die Anfrage für das Firmenkonto verarbeitet werden darf.",
      values,
    };
  }

  const existingUser = await prisma.portalUser.findFirst({
    where: {
      OR: [{ email: { equals: email, mode: "insensitive" } }, { username: email }],
    },
    select: { id: true },
  });

  if (existingUser) {
    return {
      ok: false,
      locale,
      message: t.registerUserExists,
      values,
    };
  }

  const passwordHash = await hashPassword(password);

  let user;

  try {
    user = await prisma.$transaction(async (tx) => {
      const account = await tx.portalUser.create({
        data: {
          companyName,
          firstName,
          lastName,
          email,
          phone,
          passwordHash,

          isActive: false,
          isAdmin: false,
          role: "ORDERER",
          mustResetPassword: false,
          invoicePurchaseEnabled: false,

          billing: {
            create: {
              companyName,
              contactName: `${firstName} ${lastName}`.trim(),
              email,
              phone,
              street, houseNumber, postalCode, city, country, vatId: vatId || null, invoiceEmail,
            },
          },
        },
        include: {
          billing: true,
        },
      });
      await queueRegistrationNotices(account, locale, tx);
      return account;
    });
  } catch (dbError) {
    if (dbError.code === "P2002") {
      return { ok: false, locale, message: t.registerUserExists, values };
    }
    console.error("Registrierung DB-Fehler:", dbError.code || dbError.name);

    return {
      ok: false,
      locale,
      message:
        locale === "en"
          ? "The registration could not be saved. Please try again."
          : "Die Registrierung konnte nicht gespeichert werden. Bitte versuche es erneut.",
      values,
    };
  }

  // Account creation is authoritative; notifications never block registration.
  // The durable outbox is retried independently if the mail/push provider fails.
  try {
    await dispatchPortalAccountNotices({ userId: user.id, limit: 2 });
  } catch (notifyError) {
    console.error("Portal registration notifications:", notifyError instanceof Error ? notifyError.name : "unavailable");
  }

  // WICHTIG:
  // Shopify-Sync darf die Registrierung nicht blockieren.
  // Der Nutzer wird im Portal angelegt. Shopify läuft danach optional im Hintergrund.
  syncCustomerToShopify({
    id: user.id,
    companyName: user.companyName,
    firstName: user.firstName,
    lastName: user.lastName,
    email: user.email,
    phone: user.phone,

    billingAddress: user.billing
      ? [
          user.billing.companyName,
          user.billing.contactName,
          user.billing.street,
          user.billing.zip,
          user.billing.city,
          user.billing.country,
        ]
          .filter(Boolean)
          .join(", ")
      : "",
    billingStreet: user.billing?.street || "",
    billingZip: user.billing?.zip || "",
    billingCity: user.billing?.city || "",
    billingCountry: user.billing?.country || "",
  })
    .then((shopifyResult) => {
      console.log(
        "Shopify Sync erfolgreich:",
        shopifyResult.action,
        shopifyResult.customer?.id
      );
    })
    .catch((shopifyError) => {
      console.error(
        "Shopify Sync fehlgeschlagen, Registrierung bleibt trotzdem gültig:",
        shopifyError
      );
    });

  return {
    ok: true,
    locale,
    message:
      locale === "en"
        ? "Thank you for registering. We have received your company account request and will review it shortly. Once approved, you will be able to access your Let Me Bowl portal. Invoice purchase is reviewed and approved separately."
        : "Vielen Dank für deine Registrierung. Wir haben deine Anfrage für ein Firmenkonto erhalten und prüfen sie zeitnah. Sobald dein Zugang freigegeben wurde, kannst du dein Let Me Bowl Portal nutzen. Rechnungskauf wird separat geprüft und freigegeben.",
    values: {},
  };
}

export default function RegisterPage() {
  const { locale } = useLoaderData();
  const actionData = useActionData();
  const navigation = useNavigation();

  const isSubmitting = navigation.state === "submitting";
  const values = actionData?.values || {};
  const t = dict[locale] || dict.de;
  const isSuccess = actionData?.ok === true;

  const en = locale === "en";
  return (
    <AuthFrame wide locale={locale}
      title={en ? "Request a company account" : "Firmenkonto beantragen"}
      description={en ? "We confirm your request by email and notify you when you can sign in. Invoice purchasing is reviewed separately." : "Du erhältst eine Eingangsbestätigung per E-Mail. Sobald du dich anmelden kannst, geben wir dir Bescheid. Den Rechnungskauf prüfen wir separat."}>
      {actionData?.message && !isSuccess ? (
        <div role="alert" className="lmb-auth-notice">{actionData.message}</div>
      ) : null}

      {isSuccess ? (
        <div role="status" className="lmb-auth-success">
          <h2>
            {locale === "en" ? "Request received" : "Anfrage erhalten"}
          </h2>
          <p>{actionData.message}</p>

          <div className="account-hint">
            {locale === "en"
              ? "Important: Invoice purchase is not activated automatically. It will be reviewed separately and enabled only after approval."
              : "Wichtig: Rechnungskauf ist nicht automatisch aktiviert. Diese Zahlungsart wird separat geprüft und erst nach Freigabe aktiviert."}
          </div>
        </div>
      ) : null}

      {!isSuccess ? (
        <Form method="post" className="account-editor">
          <div className="account-register-section">
            <h2>
              {locale === "en" ? "Company" : "Firma"}
            </h2>

            <div className="lmb-account-fields">
              <div className="account-full">
                <Field
                  label={t.company || "Firma"}
                  name="companyName"
                  defaultValue={values.companyName}
                  placeholder={t.companyPlaceholder || "z. B. Muster GmbH"}
                  required
                />
              </div>
            </div>
          </div>

          <div className="account-register-section">
            <h2>{locale === "en" ? "Billing information" : "Vollständige Rechnungsadresse"}</h2>
            <p className="account-hint">{locale === "en" ? "These details are needed to review your company's eligibility for invoice purchases." : "Wir benötigen diese Angaben für die Prüfung und spätere Freigabe des Rechnungskaufs."}</p>
            <div className="lmb-account-fields">
              <Field label={locale === "en" ? "Street" : "Straße"} name="street" defaultValue={values.street} required />
              <Field label={locale === "en" ? "House number" : "Hausnummer"} name="houseNumber" defaultValue={values.houseNumber} required />
              <Field label={locale === "en" ? "Postal code" : "Postleitzahl"} name="postalCode" defaultValue={values.postalCode} required />
              <Field label={locale === "en" ? "City" : "Ort"} name="city" defaultValue={values.city} required />
              <Field label={locale === "en" ? "Country" : "Land"} name="country" defaultValue={values.country || "Deutschland"} required />
              <Field label={locale === "en" ? "VAT ID (if available)" : "USt-IdNr. (falls vorhanden)"} name="vatId" defaultValue={values.vatId} />
              <div className="account-full"><Field label={locale === "en" ? "Invoice email" : "Rechnungs-E-Mail"} name="invoiceEmail" type="email" defaultValue={values.invoiceEmail} required /></div>
            </div>
          </div>

          <div className="account-register-section">
            <h2>
              {locale === "en" ? "Contact person" : "Ansprechpartner"}
            </h2>

            <div className="lmb-account-fields">
              <Field
                label={t.firstName || "Vorname"}
                name="firstName"
                defaultValue={values.firstName}
                placeholder={t.firstNamePlaceholder || "Vorname"}
                required
              />

              <Field
                label={t.lastName || "Nachname"}
                name="lastName"
                defaultValue={values.lastName}
                placeholder={t.lastNamePlaceholder || "Nachname"}
                required
              />

              <Field
                label={t.phone || "Telefon"}
                name="phone"
                defaultValue={values.phone}
                placeholder={t.phonePlaceholder || "Telefonnummer"}
                required
              />

              <div className="account-full">
                <Field
                  label={locale === "en" ? "Email address for sign-in" : "E-Mail-Adresse für die Anmeldung"}
                  name="email"
                  type="email"
                  autoComplete="username"
                  maxLength={254}
                  defaultValue={values.email}
                  placeholder={t.emailPlaceholder || "name@firma.de"}
                  required
                />
              </div>
            </div>
          </div>

          <div className="account-register-section">
            <h2>
              {locale === "en" ? "Access" : "Zugang"}
            </h2>

            <div className="lmb-account-fields">
              <Field
                label={t.password || "Passwort"}
                name="password"
                type="password"
                autoComplete="new-password"
                placeholder={t.passwordRegisterPlaceholder || "Mindestens 8 Zeichen"}
                required
                help={
                  locale === "en"
                    ? "Minimum 8 characters."
                    : "Mindestens 8 Zeichen."
                }
              />

              <Field
                label={t.confirmPassword || "Passwort bestätigen"}
                name="confirmPassword"
                type="password"
                autoComplete="new-password"
                placeholder={t.confirmPasswordPlaceholder || "Passwort wiederholen"}
                required
              />
            </div>
          </div>

          <label className="account-check">
            <input type="checkbox" name="privacyAccepted" required />
            <span>
              {locale === "en"
                ? "I confirm that Let Me Bowl may process this company account request and contact me regarding activation."
                : "Ich bestätige, dass Let Me Bowl diese Firmenkonto-Anfrage verarbeiten und mich zur Freischaltung kontaktieren darf."}
            </span>
          </label>

          <button
            type="submit"
            className="lmb-auth-submit"
            disabled={isSubmitting}
          >
            {isSubmitting
              ? t.registerSubmitting || "Wird gesendet..."
              : locale === "en"
              ? "Submit company account request"
              : "Firmenkonto beantragen"}
          </button>
        </Form>
      ) : null}

      <div className="lmb-auth-links">
        {t.alreadyRegistered || "Bereits registriert?"}{" "}
        <a href={withLang("/login", locale)} className="account-link">
          {t.loginNow || "Jetzt anmelden"}
        </a>
      </div>
    </AuthFrame>
  );
}
