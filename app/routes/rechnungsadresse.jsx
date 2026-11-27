import {
  Form,
  redirect,
  useActionData,
  useLoaderData,
  useNavigation,
} from "react-router";
import { prisma } from "../lib/prisma.server.js";
import { getUserFromRequest } from "../lib/auth.server.js";
import { getLocaleFromRequest, dict } from "../lib/i18n.js";
import PortalLayout from "../components/PortalLayout.jsx";

export async function loader({ request }) {
  const locale = getLocaleFromRequest(request);
  const user = await getUserFromRequest(request);

  if (!user) {
    throw redirect(`/login?lang=${locale}`);
  }

  const billing = await prisma.billingProfile.findUnique({
    where: {
      userId: user.id,
    },
  });

  return {
    user: { companyName: user.companyName, firstName: user.firstName, lastName: user.lastName,
      email: user.email, phone: user.phone },
    locale,
    billing,
  };
}

export async function action({ request }) {
  const locale = getLocaleFromRequest(request);
  const t = dict[locale] || dict.de;
  const user = await getUserFromRequest(request);

  if (!user) {
    throw redirect(`/login?lang=${locale}`);
  }

  const formData = await request.formData();

  const companyName = String(formData.get("companyName") || "").trim();
  const contactName = String(formData.get("contactName") || "").trim();
  const email = String(formData.get("email") || "").trim().toLowerCase();
  const phone = String(formData.get("phone") || "").trim();

  const street = String(formData.get("street") || "").trim();
  const houseNumber = String(formData.get("houseNumber") || "").trim();
  const postalCode = String(formData.get("postalCode") || "").trim();
  const city = String(formData.get("city") || "").trim();
  const country = String(formData.get("country") || "").trim();

  const vatId = String(formData.get("vatId") || "").trim();
  const invoiceEmail = String(formData.get("invoiceEmail") || "")
    .trim()
    .toLowerCase();

  if (!companyName || !contactName || !email || !phone || !street || !houseNumber || !postalCode || !city || !country || !invoiceEmail || !/^\d{5}$/.test(postalCode)) {
    return {
      ok: false,
      message:
        t.addressFormError ||
        (locale === "en"
          ? "Please fill in all required fields."
          : "Bitte fülle alle Pflichtfelder aus."),
    };
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return {
      ok: false,
      message:
        locale === "en"
          ? "Please enter a valid e-mail address."
          : "Bitte gib eine gültige E-Mail-Adresse ein.",
    };
  }

  if (invoiceEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(invoiceEmail)) {
    return {
      ok: false,
      message:
        locale === "en"
          ? "Please enter a valid invoice e-mail address."
          : "Bitte gib eine gültige Rechnungs-E-Mail-Adresse ein.",
    };
  }

  await prisma.billingProfile.upsert({
    where: {
      userId: user.id,
    },
    update: {
      companyName,
      contactName,
      email,
      phone: phone || null,
      street: street || null,
      houseNumber: houseNumber || null,
      postalCode: postalCode || null,
      city: city || null,
      country: country || null,
      vatId: vatId || null,
      invoiceEmail: invoiceEmail || null,
    },
    create: {
      userId: user.id,
      companyName,
      contactName,
      email,
      phone: phone || null,
      street: street || null,
      houseNumber: houseNumber || null,
      postalCode: postalCode || null,
      city: city || null,
      country: country || null,
      vatId: vatId || null,
      invoiceEmail: invoiceEmail || null,
    },
  });

  return {
    ok: true,
    message:
      t.billingUpdated ||
      (locale === "en"
        ? "Billing details have been updated."
        : "Rechnungsdaten wurden gespeichert."),
  };
}

export default function RechnungsadressePage() {
  const { user, locale, billing } = useLoaderData();
  const actionData = useActionData();
  const navigation = useNavigation();
  const t = dict[locale] || dict.de;
  const en = locale === "en";
  const isSaving = navigation.state === "submitting";

  return (
    <PortalLayout title={t.billingAddressTitle} subtitle={t.billingAddressText}>
      <Form method="post" className="lmb-account-form" aria-label={t.billingAddressTitle}>
        <div className="lmb-account-form-section">
          <h2 id="billing-company">{en ? "Company & contact" : "Firma und Kontakt"}</h2>
          <div className="lmb-account-fields" role="group" aria-labelledby="billing-company">
            <Field name="companyName" label={t.company} autoComplete="organization"
              defaultValue={billing?.companyName || user.companyName} />
            <Field name="contactName" label={t.contactPerson} autoComplete="name"
              defaultValue={billing?.contactName || [user.firstName, user.lastName].filter(Boolean).join(" ")} />
            <Field name="email" label={t.email} type="email" autoComplete="email"
              defaultValue={billing?.email || user.email} />
            <Field name="phone" label={t.phone} type="tel" autoComplete="tel"
              defaultValue={billing?.phone || user.phone} />
          </div>
        </div>

        <div className="lmb-account-form-section">
          <h2 id="billing-address">{en ? "Address" : "Anschrift"}</h2>
          <div className="lmb-account-fields lmb-account-fields--address" role="group" aria-labelledby="billing-address">
            <Field name="street" label={t.street} defaultValue={billing?.street} />
            <Field name="houseNumber" label={t.houseNumber} defaultValue={billing?.houseNumber} />
            <Field name="postalCode" label={t.postalCode} autoComplete="billing postal-code"
              inputMode="numeric" pattern="[0-9]{5}" maxLength={5} defaultValue={billing?.postalCode} />
            <Field name="city" label={t.city} autoComplete="billing address-level2" defaultValue={billing?.city} />
            <Field name="country" label={t.country} autoComplete="billing country-name"
              defaultValue={billing?.country || (en ? "Germany" : "Deutschland")} />
          </div>
        </div>

        <div className="lmb-account-form-section">
          <h2 id="billing-invoice">{en ? "Invoicing" : "Abrechnung"}</h2>
          <div className="lmb-account-fields" role="group" aria-labelledby="billing-invoice">
            <Field name="invoiceEmail" label={t.invoiceEmail} type="email" autoComplete="billing email"
              defaultValue={billing?.invoiceEmail || billing?.email || user.email} />
            <Field name="vatId" label={t.vatId} optional defaultValue={billing?.vatId} />
          </div>
        </div>

        <div className="lmb-account-form-footer">
          {actionData?.message && (
            <p className={actionData.ok ? "lmb-auth-success" : "lmb-auth-notice"}
              role={actionData.ok ? "status" : "alert"}>{actionData.message}</p>
          )}
          <button className="lmb-primary-action" type="submit" disabled={isSaving}>
            {isSaving ? t.saving : t.save}
          </button>
        </div>
      </Form>
    </PortalLayout>
  );
}

function Field({ name, label, defaultValue, optional = false, type = "text", ...inputProps }) {
  const id = "billing-field-" + name;
  return (
    <div className="lmb-account-field">
      <label htmlFor={id}>{label}{optional && <small> (optional)</small>}</label>
      <input className="lmb-auth-input" {...inputProps} id={id} name={name} type={type}
        defaultValue={defaultValue || ""} required={!optional} />
    </div>
  );
}
