// Both languages share the published catalogue's category navigation anchor.
export function shopProductsUrl(locale) {
  const path = locale === "en" ? "/en/bestellen" : "/bestellen";
  return `https://www.letmebowl-catering.de${path}#lmb-kategorien`;
}

export function shopRepeatUrl(id, locale) {
  const path = locale === "en" ? "/en/warenkorb" : "/warenkorb";
  return `https://www.letmebowl-catering.de${path}?wiederholen=${encodeURIComponent(id)}`;
}
