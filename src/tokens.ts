import { ExternalTokenizer, InputStream, Stack } from "@lezer/lr";
import * as terms from "./syntax.grammar.terms";

const {
  Identifier,
  PredefinedType,
  Modifier,
  ParameterModifier,
  ConversionFunction,
  BooleanLiteral,
  kwIf,
  kwIfOperator,
  newline,
  propertyBodyStart,
  softNewline,
  ofParen,
} = terms;

const enum Ch {
  Tab = 9,
  Newline = 10,
  Return = 13,
  Space = 32,
  Quote = 34,
  Apostrophe = 39,
  ParenL = 40,
  ParenR = 41,
  Comma = 44,
  Dot = 46,
  Digit0 = 48,
  Digit9 = 57,
  Less = 60,
  Greater = 62,
  UpperA = 65,
  UpperZ = 90,
  BracketL = 91,
  BracketR = 93,
  Underscore = 95,
  LowerA = 97,
  LowerZ = 122,
  BraceL = 123,
  BraceR = 125,
}

// Every keyword term in the grammar is named `kw` plus the keyword, so the
// table of keywords comes from the term names.
const keywords: { [word: string]: number } = Object.create(null);
for (const [name, id] of Object.entries(terms)) {
  if (name.startsWith("kw") && name != "kwIfOperator") keywords[name.slice(2).toLowerCase()] = id;
}

function group(term: number, words: string) {
  for (const word of words.split(" ")) keywords[word] = term;
}

group(
  PredefinedType,
  "boolean byte char date decimal double integer long object sbyte short single string uinteger ulong ushort",
);
group(
  Modifier,
  "public private protected friend shared readonly writeonly overrides overridable " +
    "notoverridable overloads shadows mustinherit notinheritable partial default withevents static " +
    "async iterator widening narrowing",
);
group(ParameterModifier, "byval byref optional paramarray");
group(
  ConversionFunction,
  "cbool cbyte cchar cdate cdbl cdec cint clng cobj csbyte cshort csng cstr cuint culng cushort",
);
group(BooleanLiteral, "true false");

function isLetter(ch: number) {
  return (
    (ch >= Ch.LowerA && ch <= Ch.LowerZ) ||
    (ch >= Ch.UpperA && ch <= Ch.UpperZ) ||
    (ch > 127 && /\p{L}/u.test(String.fromCharCode(ch)))
  );
}

function isWordChar(ch: number) {
  return isLetter(ch) || ch == Ch.Underscore || (ch >= Ch.Digit0 && ch <= Ch.Digit9) ||
    (ch > 127 && /[\p{L}\p{N}\p{Mn}\p{Mc}\p{Pc}]/u.test(String.fromCharCode(ch)));
}

function isSpace(ch: number) {
  return ch == Ch.Space || ch == Ch.Tab;
}

// Reads the word that starts `offset` characters ahead, in lower case.
function wordAt(input: InputStream, offset: number) {
  let word = "";
  for (let ch = input.peek(offset); isWordChar(ch); ch = input.peek(++offset)) {
    word += String.fromCharCode(ch).toLowerCase();
  }
  return { word, end: offset };
}

function skipSpaces(input: InputStream, offset: number) {
  while (isSpace(input.peek(offset))) offset++;
  return offset;
}

// `If(a, b, c)` is an operator, and `If (a) Then` starts a statement. The
// operator always has a comma inside its brackets.
function ternaryAhead(input: InputStream, offset: number) {
  offset = skipSpaces(input, offset);
  if (input.peek(offset) != Ch.ParenL) return false;
  let depth = 0;
  for (let i = offset; i < offset + 5000; i++) {
    const ch = input.peek(i);
    if (ch < 0) return false;
    if (ch == Ch.Quote) {
      for (i++; ; i++) {
        const c = input.peek(i);
        if (c < 0 || c == Ch.Newline) return false;
        if (c == Ch.Quote) {
          if (input.peek(i + 1) == Ch.Quote) i++;
          else break;
        }
      }
    } else if (ch == Ch.ParenL || ch == Ch.BraceL) {
      depth++;
    } else if (ch == Ch.ParenR || ch == Ch.BraceR) {
      if (--depth == 0) return false;
    } else if (ch == Ch.Comma && depth == 1) {
      return true;
    }
  }
  return false;
}

export const words = new ExternalTokenizer(
  (input, stack) => {
    const start = input.next;
    if (start == Ch.BracketL) {
      // `[Select]` is a name, even though `Select` is a keyword.
      let i = 1;
      while (isWordChar(input.peek(i))) i++;
      if (i > 1 && input.peek(i) == Ch.BracketR) input.acceptToken(Identifier, i + 1);
      return;
    }
    if (!isLetter(start) && !(start == Ch.Underscore && isWordChar(input.peek(1)))) return;
    const { word, end } = wordAt(input, 0);
    input.acceptToken(chooseTerm(word, end, input, stack), end);
  },
  { contextual: true },
);

function chooseTerm(word: string, end: number, input: InputStream, stack: Stack) {
  if (word == "if") {
    const operator = stack.canShift(kwIfOperator);
    const statement = stack.canShift(kwIf);
    if (operator && (!statement || ternaryAhead(input, end))) return kwIfOperator;
    if (statement || !stack.canShift(Identifier)) return kwIf;
    return Identifier;
  }
  const keyword = keywords[word];
  if (keyword == null) return Identifier;
  if (stack.canShift(keyword) || !stack.canShift(Identifier)) return keyword;
  // Where the grammar can't use a keyword, an unreserved one such as `Text` or
  // `Key` is a name, and so is any keyword after a dot, such as `random.Next`.
  // A reserved keyword anywhere else stays a keyword, so that a half-typed
  // line doesn't turn the `End Sub` after it into names.
  if (unreserved.has(word) || afterDot(input)) return Identifier;
  return keyword;
}

const unreserved = new Set(
  ("aggregate ansi assembly async auto await binary by compare custom distinct equals explicit " +
    "from group infer into isfalse istrue iterator join key mid off order out preserve skip " +
    "strict take text unicode until where yield ascending descending").split(" "),
);

// A line can end with the dot, as in `xs.Where(...).` with `Select(...)` on
// the next line, so line breaks are skipped too.
function afterDot(input: InputStream) {
  let offset = -1;
  for (;;) {
    const ch = input.peek(offset);
    if (isSpace(ch) || ch == Ch.Newline || ch == Ch.Return) offset--;
    else if (ch == Ch.Underscore && isSpace(input.peek(offset - 1))) offset--;
    else return ch == Ch.Dot;
  }
}

// Skips the line break at `offset`, and any blank or comment lines after it,
// and returns the offset of the first character of code.
function nextCodeLine(input: InputStream, offset: number) {
  for (;;) {
    offset = skipSpaces(input, offset);
    const ch = input.peek(offset);
    if (ch == Ch.Apostrophe) {
      while (input.peek(offset) >= 0 && input.peek(offset) != Ch.Newline) offset++;
    } else if (ch == Ch.Return || ch == Ch.Newline) {
      offset++;
    } else {
      return offset;
    }
  }
}

const accessModifiers = new Set(["public", "private", "protected", "friend"]);

// Does the next line of code start a property's Get or Set block?
function accessorAhead(input: InputStream) {
  let offset = nextCodeLine(input, 0);
  for (;;) {
    if (input.peek(offset) == Ch.Less) {
      while (input.peek(offset) >= 0 && input.peek(offset) != Ch.Greater) offset++;
      offset = nextCodeLine(input, offset + 1);
      continue;
    }
    const { word, end } = wordAt(input, offset);
    if (accessModifiers.has(word)) {
      offset = skipSpaces(input, end);
      continue;
    }
    return word == "get" || word == "set";
  }
}

const queryClauses = new Set([
  "where", "select", "order", "group", "join", "take", "skip", "let", "distinct", "aggregate",
  "from", "into",
]);

// A query can carry on over several lines, with each clause on a line of its
// own.
function queryClauseAhead(input: InputStream, stack: Stack) {
  const offset = skipSpaces(input, 0);
  const { word } = wordAt(input, offset);
  return queryClauses.has(word) && stack.canShift(keywords[word]);
}

export const newlines = new ExternalTokenizer(
  (input, stack) => {
    if (input.next == Ch.Return) {
      input.advance();
      if ((input.next as number) == Ch.Newline) input.advance();
    } else if (input.next == Ch.Newline) {
      input.advance();
    } else {
      return;
    }
    if (stack.canShift(propertyBodyStart) && accessorAhead(input)) {
      input.acceptToken(propertyBodyStart);
    } else if (stack.canShift(newline) && !queryClauseAhead(input, stack)) {
      input.acceptToken(newline);
    } else {
      input.acceptToken(softNewline);
    }
  },
  { contextual: true },
);

export const ofParens = new ExternalTokenizer((input) => {
  if (input.next != Ch.ParenL) return;
  const offset = skipSpaces(input, 1);
  const { word } = wordAt(input, offset);
  if (word == "of") input.acceptToken(ofParen, 1);
});
