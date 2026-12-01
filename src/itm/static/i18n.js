const I18N = {
  lang: "en",
  fallbackLang: "en",
  table: {},
  fallback: {},
  languages: [],
};

function matchLanguage(value, languages) {
  const raw = String(value || "").trim().toLowerCase().replace(/_/g, "-");
  if (!raw) return "";
  const normalized = (code) => code.toLowerCase().replace(/_/g, "-");
  const exact = languages.find((item) => normalized(item.code) === raw);
  if (exact) return exact.code;
  const base = raw.split("-")[0];
  const partial = languages.find((item) => normalized(item.code).split("-")[0] === base);
  return partial ? partial.code : "";
}

function resolveLanguage(preference, languages) {
  const list = languages && languages.length
    ? languages
    : [{ code: I18N.fallbackLang, name: I18N.fallbackLang }];
  const explicit = matchLanguage(preference, list);
  if (explicit) return explicit;
  const system = navigator.languages && navigator.languages.length
    ? navigator.languages
    : [navigator.language || ""];
  for (const item of system) {
    const matched = matchLanguage(item, list);
    if (matched) return matched;
  }
  return list.some((item) => item.code === I18N.fallbackLang) ? I18N.fallbackLang : list[0].code;
}

async function fetchLocale(language) {
  try {
    const response = await fetch(`/api/locale?lang=${encodeURIComponent(language)}`, { cache: "no-store" });
    if (!response.ok) return null;
    return await response.json();
  } catch (_) {
    return null;
  }
}

async function loadLocale(preference, languages) {
  I18N.languages = languages && languages.length
    ? languages
    : [{ code: I18N.fallbackLang, name: I18N.fallbackLang }];
  const language = resolveLanguage(preference, I18N.languages);
  let fallback = await fetchLocale(I18N.fallbackLang);
  if (!fallback) fallback = await fetchLocale(language);
  const table = language === I18N.fallbackLang ? null : await fetchLocale(language);
  I18N.lang = language;
  I18N.fallback = fallback || {};
  I18N.table = language === I18N.fallbackLang ? I18N.fallback : (table || I18N.fallback);
  document.documentElement.lang = language;
  return language;
}

function lookupTranslation(key) {
  if (I18N.table[key] !== undefined) return I18N.table[key];
  if (I18N.fallback[key] !== undefined) return I18N.fallback[key];
  return undefined;
}

function t(key, params = {}) {
  const count = params.n !== undefined ? params.n : params.count;
  let text;
  if (typeof count === "number" && Number.isFinite(count)) {
    text = lookupTranslation(`${key}.${count === 1 ? "one" : "other"}`);
  }
  if (text === undefined) text = lookupTranslation(key);
  if (text === undefined) return key;
  return text.replace(/\{(\w+)\}/g, (match, name) => (params[name] === undefined ? match : String(params[name])));
}

function applyStaticTranslations(root = document) {
  root.querySelectorAll("[data-i18n]").forEach((element) => {
    element.textContent = t(element.dataset.i18n);
  });
  root.querySelectorAll("[data-i18n-placeholder]").forEach((element) => {
    element.placeholder = t(element.dataset.i18nPlaceholder);
  });
  root.querySelectorAll("[data-i18n-title]").forEach((element) => {
    element.title = t(element.dataset.i18nTitle);
  });
  root.querySelectorAll("[data-i18n-aria-label]").forEach((element) => {
    element.setAttribute("aria-label", t(element.dataset.i18nAriaLabel));
  });
  root.querySelectorAll("[data-i18n-alt]").forEach((element) => {
    element.alt = t(element.dataset.i18nAlt);
  });
}
