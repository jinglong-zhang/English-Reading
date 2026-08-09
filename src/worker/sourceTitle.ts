const HAN_PATTERN = /[\u3400-\u9fff]/;

export function cleanSourceChineseTitle(value: unknown) {
  if (typeof value !== "string") return "";
  const title = value
    .replace(/^\s*(?:\[?CHINESE HEADLINE\]?|中文标题|标题)\s*[:：-]?\s*/i, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!HAN_PATTERN.test(title) || title.length < 2 || title.length > 100) return "";
  return title;
}
