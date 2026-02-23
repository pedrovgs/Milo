import en from "./locales/en.json";
import es from "./locales/es.json";
import fr from "./locales/fr.json";
import de from "./locales/de.json";
import it from "./locales/it.json";
import pt from "./locales/pt.json";
import zhTW from "./locales/zh-TW.json";
import zhCN from "./locales/zh-CN.json";
import ja from "./locales/ja.json";

export interface LocaleStrings {
  greetings: string[];
  sessionStart: string;
  sessionEnd: string;
  taskCompleted: string;
  toolMessages: Record<string, string[]>;
}

const locales: Record<string, LocaleStrings> = {
  en,
  es,
  fr,
  de,
  it,
  pt,
  "zh-TW": zhTW,
  "zh-CN": zhCN,
  ja,
};

function detectLocale(): string {
  const browserLang = navigator.language;

  if (browserLang in locales) {
    return browserLang;
  }

  const baseTag = browserLang.split("-")[0];
  if (baseTag in locales) {
    return baseTag;
  }

  for (const key of Object.keys(locales)) {
    if (key.startsWith(baseTag)) {
      return key;
    }
  }

  return "en";
}

const currentLocale = detectLocale();

export function locale(): LocaleStrings {
  return locales[currentLocale];
}

export function currentLocaleName(): string {
  return currentLocale;
}
