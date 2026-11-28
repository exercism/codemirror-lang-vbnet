import { parser } from "./syntax.grammar";
import { LRLanguage, LanguageSupport } from "@codemirror/language";

export const vbnetLanguage = LRLanguage.define({
  name: "vbnet",
  parser,
});

export function vbnet() {
  return new LanguageSupport(vbnetLanguage);
}

export { parser };
