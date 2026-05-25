// Deterministic text → caveman-speak transformer.
// Reduces token count by stripping articles, hedges, and substituting verbose
// phrases. Preserves: numbers, ticker symbols, snake_case identifiers, and
// anything inside backticks or fenced code blocks (those carry schema-relevant
// names that the model must echo back).

const PHRASE_SUBS: Array<[RegExp, string]> = [
  // multi-word reductions (apply first, longest first)
  [/\byou might want to\b/gi, "you may"],
  [/\bplease verify that\b/gi, "check"],
  [/\bverify that\b/gi, "check"],
  [/\bmake sure that\b/gi, "check"],
  [/\bmake sure\b/gi, "check"],
  [/\bin order to\b/gi, "to"],
  [/\bso as to\b/gi, "to"],
  [/\bas well as\b/gi, "and"],
  [/\bgreater than or equal to\b/gi, "≥"],
  [/\bless than or equal to\b/gi, "≤"],
  [/\bgreater than\b/gi, ">"],
  [/\bless than\b/gi, "<"],
  [/\bat least\b/gi, "≥"],
  [/\bat most\b/gi, "≤"],
  [/\bmore than\b/gi, ">"],
  [/\bfewer than\b/gi, "<"],
  [/\bequal to\b/gi, "="],
  [/\bdo not\b/gi, "no"],
  [/\bdoes not\b/gi, "no"],
  [/\bdon['']t\b/gi, "no"],
  [/\bdoesn['']t\b/gi, "no"],
  [/\bcannot\b/gi, "no"],
  [/\bcan't\b/gi, "no"],
  [/\bmust not\b/gi, "no"],
  [/\byou must\b/gi, "you"],
  [/\byou should\b/gi, "you"],
  [/\bobey [\w\s.-]*?verbatim\b/gi, "follow rules"],
  [/\bverbatim\b/gi, ""],
  [/\bhonestly\b/gi, ""],
  [/\bbe honest\b/gi, ""],

  // domain-specific shorthand
  [/\btake[- ]profit\b/gi, "tp"],
  [/\bstop[- ]loss\b/gi, "sl"],
  [/\breward\/risk\b/gi, "r:r"],
  [/\brisk\/reward\b/gi, "r:r"],
  [/\breward[- ]to[- ]risk\b/gi, "r:r"],
  [/\bconfluences?\b/gi, "conflu"],
  [/\bconfidence\b/gi, "conf"],
  [/\bquantitative-discretionary\b/gi, "quant"],
  [/\btechnical analysis\b/gi, "TA"],
  [/\bcandlestick pattern\b/gi, "candle"],
  [/\bindicator signal\b/gi, "ind"],
  [/\bmoving average\b/gi, "MA"],
  [/\baverage volume\b/gi, "avg vol"],
  [/\baverage true range\b/gi, "ATR"],
];

const HEDGE_WORDS = [
  "please",
  "kindly",
  "really",
  "very",
  "quite",
  "rather",
  "somewhat",
  "perhaps",
  "maybe",
  "actually",
  "basically",
  "essentially",
  "literally",
  "simply",
  "just",
  "additionally",
  "furthermore",
  "moreover",
  "however",
  "therefore",
];
const HEDGE_RE = new RegExp(`\\b(${HEDGE_WORDS.join("|")})\\b`, "gi");

const ARTICLE_RE = /\b(the|a|an)\b/gi;

// Match fenced code blocks (```...```), backtick spans (`...`), and
// snake_case / dotted identifiers — these must pass through unchanged.
const PROTECT_RE = /(```[\s\S]*?```|`[^`\n]*`|\b[a-z]+(?:_[a-z0-9]+)+\b|\b\w+\.(?:md|json|ts|tsx|py)\b)/g;

function transformSegment(text: string): string {
  let out = text;
  for (const [re, sub] of PHRASE_SUBS) out = out.replace(re, sub);
  out = out.replace(HEDGE_RE, "");
  out = out.replace(ARTICLE_RE, "");
  out = out.replace(/[ \t]+/g, " ");
  out = out.replace(/ ([,.;:!?)])/g, "$1");
  out = out.replace(/([(]) /g, "$1");
  return out;
}

export function toCaveman(text: string): string {
  if (!text) return text;
  const parts = text.split(PROTECT_RE);
  const out: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    // Odd indices are the captured protected groups — pass through.
    if (i % 2 === 1) out.push(parts[i]);
    else out.push(transformSegment(parts[i]));
  }
  return out
    .join("")
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/g, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n");
}
