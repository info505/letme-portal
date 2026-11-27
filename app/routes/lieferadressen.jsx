import {
  Form,
  redirect,
  useActionData,
  useLoaderData,
  useNavigation,
} from "react-router";
import { prisma } from "../lib/prisma.server.js";
import { accountIdentity, getUserFromRequest } from "../lib/auth.server.js";
import { getLocaleFromRequest, dict } from "../lib/i18n.js";
import { AccountField, AccountNotice } from "../components/AccountUI.jsx";
import PortalLayout from "../components/PortalLayout.jsx";

export async function loader({ request }) {
  const locale = getLocaleFromRequest(request);
  const user = await getUserFromRequest(request);

  if (!user) {
    throw redirect(`/login?lang=${locale}`);
  }

  const url = new URL(request.url);
  const editId = String(url.searchParams.get("edit") || "");

  const addresses = await prisma.deliveryAddress.findMany({
    where: { userId: user.id },
    orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }],
  });

  const editAddress =
    editId ? addresses.find((item) => item.id === editId) || null : null;

  return { user: accountIdentity(user), locale, addresses, editAddress };
}

export async function action({ request }) {
  const locale = getLocaleFromRequest(request);
  const t = dict[locale] || dict.de;
  const user = await getUserFromRequest(request);

  if (!user) {
    throw redirect(`/login?lang=${locale}`);
  }

  const formData = await request.formData();
  const intent = String(formData.get("intent") || "");

  const getAddressData = () => {
    const label = String(formData.get("label") || "").trim();
    const companyName = String(formData.get("companyName") || "").trim();
    const contactName = String(formData.get("contactName") || "").trim();
    const phone = String(formData.get("phone") || "").trim();
    const street = String(formData.get("street") || "").trim();
    const houseNumber = String(formData.get("houseNumber") || "").trim();
    const postalCode = String(formData.get("postalCode") || "").trim();
    const city = String(formData.get("city") || "").trim();
    const country = String(formData.get("country") || "").trim();
    const notes = String(formData.get("notes") || "").trim();
    const isDefault = String(formData.get("isDefault") || "") === "on";

    return {
      label,
      companyName,
      contactName,
      phone,
      street,
      houseNumber,
      postalCode,
      city,
      country,
      notes,
      isDefault,
    };
  };

  if (intent === "addDelivery") {
    const data = getAddressData();

    if (!data.street || !data.postalCode || !data.city || !data.country) {
      return { ok: false, message: t.addressFormError };
    }

    if (data.isDefault) {
      await prisma.deliveryAddress.updateMany({
        where: { userId: user.id, isDefault: true },
        data: { isDefault: false },
      });
    }

    await prisma.deliveryAddress.create({
      data: {
        userId: user.id,
        label: data.label || null,
        companyName: data.companyName || null,
        contactName: data.contactName || null,
        phone: data.phone || null,
        street: data.street,
        houseNumber: data.houseNumber || null,
        postalCode: data.postalCode,
        city: data.city,
        country: data.country,
        notes: data.notes || null,
        isDefault: data.isDefault,
      },
    });

    return { ok: true, message: t.deliveryCreated };
  }

  if (intent === "updateDelivery") {
    const addressId = String(formData.get("addressId") || "");
    const data = getAddressData();

    if (!addressId || !data.street || !data.postalCode || !data.city || !data.country) {
      return { ok: false, message: t.addressFormError };
    }

    const existing = await prisma.deliveryAddress.findFirst({
      where: {
        id: addressId,
        userId: user.id,
      },
    });

    if (!existing) {
      return { ok: false, message: t.generalError };
    }

    if (data.isDefault) {
      await prisma.deliveryAddress.updateMany({
        where: { userId: user.id, isDefault: true },
        data: { isDefault: false },
      });
    }

    await prisma.deliveryAddress.update({
      where: { id: addressId },
      data: {
        label: data.label || null,
        companyName: data.companyName || null,
        contactName: data.contactName || null,
        phone: data.phone || null,
        street: data.street,
        houseNumber: data.houseNumber || null,
        postalCode: data.postalCode,
        city: data.city,
        country: data.country,
        notes: data.notes || null,
        isDefault: data.isDefault,
      },
    });

    return { ok: true, message: t.deliveryUpdated };
  }

  if (intent === "deleteDelivery") {
    const addressId = String(formData.get("addressId") || "");

    if (addressId) {
      await prisma.deliveryAddress.deleteMany({
        where: { id: addressId, userId: user.id },
      });
    }

    return { ok: true, message: t.deliveryDeleted };
  }

  if (intent === "setDefaultDelivery") {
    const addressId = String(formData.get("addressId") || "");

    if (addressId) {
      await prisma.deliveryAddress.updateMany({
        where: { userId: user.id, isDefault: true },
        data: { isDefault: false },
      });

      await prisma.deliveryAddress.updateMany({
        where: { id: addressId, userId: user.id },
        data: { isDefault: true },
      });
    }

    return { ok: true, message: t.deliveryDefaultUpdated };
  }

  return { ok: false, message: t.generalError };
}

export default function LieferadressenPage() {
  const { locale, addresses, editAddress } = useLoaderData();
  const actionData = useActionData();
  const navigation = useNavigation();
  const t = dict[locale] || dict.de;

  const isSaving = navigation.state === "submitting";
  const en = locale === "en";
  return <PortalLayout title={t.shippingAddressesNav} subtitle={en ? "Saved delivery locations for your company." : "Deine gespeicherten Lieferorte für Firmenbestellungen."}>
    <div className="account-stack">
      <AccountNotice message={actionData?.message} success={actionData?.ok}/>
      <section className="account-panel"><h2>{en ? "Saved addresses" : "Gespeicherte Lieferadressen"}</h2>
        {addresses.length ? <ul className="account-list">{addresses.map(address =>
          <li key={address.id}>
            <div className="account-row"><strong>{address.label || address.companyName || address.street}</strong>
              {address.isDefault && <span className="account-status" data-tone="success">{t.defaultAddress}</span>}</div>
            <p>{[address.companyName, address.contactName].filter(Boolean).join(" · ")}<br/>
              {[address.street, address.houseNumber].filter(Boolean).join(" ")}, {address.postalCode} {address.city}, {address.country}
              {address.phone && <><br/>{address.phone}</>}{address.notes && <><br/>{address.notes}</>}</p>
            <div className="account-actions"><a className="account-secondary" href={`?lang=${locale}&edit=${address.id}#address-form`}>{t.edit}</a>
              {!address.isDefault && <Form method="post"><input type="hidden" name="addressId" value={address.id}/>
                <button className="account-secondary" name="intent" value="setDefaultDelivery">{t.setAsDefault}</button></Form>}
              <Form method="post"><input type="hidden" name="addressId" value={address.id}/>
                <button className="account-link account-delete" name="intent" value="deleteDelivery">{t.delete}</button></Form>
            </div>
          </li>)}</ul> : <p className="account-hint">{t.noShippingAddress}</p>}
      </section>
      <section id="address-form" className="account-panel">
        <h2>{editAddress ? t.editDeliveryTitle : t.addDeliveryTitle}</h2>
        <Form key={editAddress?.id || "new"} method="post" className="account-editor">
          <input type="hidden" name="intent" value={editAddress ? "updateDelivery" : "addDelivery"}/>
          {editAddress && <input type="hidden" name="addressId" value={editAddress.id}/>}
          <div className="lmb-account-fields">
            <AccountField name="label" label={t.label} placeholder={t.labelPlaceholder} defaultValue={editAddress?.label}/>
            <AccountField name="companyName" label={t.company} defaultValue={editAddress?.companyName}/>
            <AccountField name="contactName" label={t.contactPerson} defaultValue={editAddress?.contactName}/>
            <AccountField name="phone" label={t.phone} type="tel" defaultValue={editAddress?.phone}/>
            <AccountField name="street" label={t.street} required defaultValue={editAddress?.street}/>
            <AccountField name="houseNumber" label={t.houseNumber} defaultValue={editAddress?.houseNumber}/>
            <AccountField name="postalCode" label={t.postalCode} required defaultValue={editAddress?.postalCode}/>
            <AccountField name="city" label={t.city} required defaultValue={editAddress?.city}/>
            <AccountField name="country" label={t.country} required defaultValue={editAddress?.country || (en ? "Germany" : "Deutschland")}/>
          </div>
          <label className="lmb-account-field">{t.notes}<textarea name="notes" rows={3} defaultValue={editAddress?.notes || ""}/></label>
          <label className="account-check"><input type="checkbox" name="isDefault" defaultChecked={Boolean(editAddress?.isDefault)}/>{t.setAsDefault}</label>
          <div className="account-actions"><button className="lmb-primary-action" disabled={isSaving}>{isSaving ? t.saving : t.save}</button>
            {editAddress && <a className="account-link" href={`?lang=${locale}`}>{t.cancel}</a>}</div>
        </Form>
      </section>
    </div>
  </PortalLayout>;
}
