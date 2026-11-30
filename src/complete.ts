import { syntaxTree } from "@codemirror/language";
import {
  Completion,
  CompletionContext,
  CompletionResult,
  CompletionSource,
  snippetCompletion as snip,
} from "@codemirror/autocomplete";
import { SyntaxNode, NodeWeakMap, IterMode } from "@lezer/common";
import type { Text } from "@codemirror/state";
import { completeWords } from "./complete-words";

/// Snippets for the constructs people type most often.
export const snippets: readonly Completion[] = [
  snip("Module ${Name}\n\t${}\nEnd Module", { label: "Module", detail: "definition", type: "keyword" }),
  snip("Public Class ${Name}\n\t${}\nEnd Class", { label: "Class", detail: "definition", type: "keyword" }),
  snip("Public Structure ${Name}\n\t${}\nEnd Structure", {
    label: "Structure",
    detail: "definition",
    type: "keyword",
  }),
  snip("Public Enum ${Name}\n\t${}\nEnd Enum", { label: "Enum", detail: "definition", type: "keyword" }),
  snip("Public Interface ${IName}\n\t${}\nEnd Interface", {
    label: "Interface",
    detail: "definition",
    type: "keyword",
  }),
  snip("Public Function ${Name}(${}) As ${Integer}\n\t${}\nEnd Function", {
    label: "Function",
    detail: "definition",
    type: "keyword",
  }),
  snip("Public Sub ${Name}(${})\n\t${}\nEnd Sub", { label: "Sub", detail: "definition", type: "keyword" }),
  snip("Public Sub New(${})\n\t${}\nEnd Sub", { label: "Sub New", detail: "constructor", type: "keyword" }),
  snip("Public Property ${Name} As ${Integer}", { label: "Property", detail: "auto", type: "keyword" }),
  snip("Public Property ${Name} As ${Integer}\n\tGet\n\t\t${}\n\tEnd Get\n\tSet(value As ${Integer})\n\t\t${}\n\tEnd Set\nEnd Property", {
    label: "Property",
    detail: "/ Get / Set",
    type: "keyword",
  }),
  snip("If ${} Then\n\t${}\nEnd If", { label: "If", detail: "block", type: "keyword" }),
  snip("If ${} Then\n\t${}\nElse\n\t${}\nEnd If", { label: "If", detail: "/ Else block", type: "keyword" }),
  snip("If ${} Then\n\t${}\nElseIf ${} Then\n\t${}\nElse\n\t${}\nEnd If", {
    label: "If",
    detail: "/ ElseIf / Else block",
    type: "keyword",
  }),
  snip("ElseIf ${} Then\n\t${}", { label: "ElseIf", detail: "block", type: "keyword" }),
  snip("For ${i} = ${0} To ${n}\n\t${}\nNext", { label: "For", detail: "/ Next loop", type: "keyword" }),
  snip("For Each ${item} In ${collection}\n\t${}\nNext", {
    label: "For Each",
    detail: "loop",
    type: "keyword",
  }),
  snip("While ${}\n\t${}\nEnd While", { label: "While", detail: "loop", type: "keyword" }),
  snip("Do While ${}\n\t${}\nLoop", { label: "Do", detail: "/ Loop", type: "keyword" }),
  snip("Select Case ${}\n\tCase ${}\n\t\t${}\n\tCase Else\n\t\t${}\nEnd Select", {
    label: "Select Case",
    detail: "statement",
    type: "keyword",
  }),
  snip("Try\n\t${}\nCatch ${ex} As ${Exception}\n\t${}\nEnd Try", {
    label: "Try",
    detail: "/ Catch block",
    type: "keyword",
  }),
  snip("Try\n\t${}\nFinally\n\t${}\nEnd Try", { label: "Try", detail: "/ Finally block", type: "keyword" }),
  snip("Using ${name} = ${}\n\t${}\nEnd Using", { label: "Using", detail: "block", type: "keyword" }),
  snip("Function(${x}) ${}", { label: "Function", detail: "lambda", type: "keyword" }),
  snip("Imports ${System}", { label: "Imports", detail: "statement", type: "keyword" }),
  snip('Throw New ${ArgumentException}(${})', { label: "Throw", detail: "new exception", type: "keyword" }),
];

// Nodes that hold names of their own. When the cursor is inside one, the names
// it holds are in scope, and nothing outside it can see them.
const scopeNodes = new Set([
  "Program", "NamespaceDeclaration", "ClassDeclaration", "ModuleDeclaration",
  "StructureDeclaration", "InterfaceDeclaration", "EnumDeclaration", "DelegateDeclaration",
  "SubDeclaration", "FunctionDeclaration", "OperatorDeclaration", "PropertyDeclaration",
  "MustOverrideDeclaration", "SubSignature", "FunctionSignature", "PropertySignature",
  "EventDeclaration", "Accessor", "Block", "Lambda", "QueryExpression", "ForStatement",
  "ForEachStatement", "CatchClause", "UsingStatement",
]);

// Declarations whose Definition is their own name. That name belongs to the
// scope around the declaration.
const ownName = new Set([
  "ClassDeclaration", "ModuleDeclaration", "StructureDeclaration", "InterfaceDeclaration",
  "EnumDeclaration", "DelegateDeclaration", "SubDeclaration", "FunctionDeclaration",
  "PropertyDeclaration", "MustOverrideDeclaration", "SubSignature", "FunctionSignature",
  "PropertySignature", "EventDeclaration",
]);

// For each node that can hold a Definition, the kind of completion its name
// becomes.
const definitionKinds: { [parent: string]: string } = {
  ClassDeclaration: "class",
  StructureDeclaration: "class",
  ModuleDeclaration: "namespace",
  InterfaceDeclaration: "interface",
  EnumDeclaration: "enum",
  DelegateDeclaration: "type",
  TypeParameter: "type",
  EnumMember: "constant",
  SubDeclaration: "method",
  FunctionDeclaration: "method",
  MustOverrideDeclaration: "method",
  SubSignature: "method",
  FunctionSignature: "method",
  PropertyDeclaration: "property",
  PropertySignature: "property",
  EventDeclaration: "property",
  ImportsStatement: "namespace",
  Parameter: "variable",
  VariableDeclarator: "variable",
  ForStatement: "variable",
  ForEachStatement: "variable",
  CatchClause: "variable",
  FromClause: "variable",
  AggregateClause: "variable",
  QueryClause: "variable",
};

function kindOf(def: SyntaxNode): string | null {
  const parent = def.parent;
  if (!parent) return null;
  const kind = definitionKinds[parent.name];
  if (kind == "variable" && parent.name == "VariableDeclarator" && parent.parent?.name == "FieldDeclaration") {
    return "property";
  }
  return kind || null;
}

const cache = new NodeWeakMap<readonly Completion[]>();

function getScope(doc: Text, node: SyntaxNode): readonly Completion[] {
  const cached = cache.get(node);
  if (cached) return cached;
  const completions: Completion[] = [];
  const seen = new Set<string>();
  const add = (def: SyntaxNode) => {
    const kind = kindOf(def);
    const label = doc.sliceString(def.from, def.to);
    if (kind && label && !seen.has(label.toLowerCase())) {
      seen.add(label.toLowerCase());
      completions.push({ label, type: kind });
    }
  };
  node.cursor(IterMode.IncludeAnonymous).iterate((cur) => {
    if (cur.from == node.from && cur.to == node.to && cur.name == node.name) return;
    if (cur.name == "Definition") {
      // A declaration's own name is offered in the scope around it.
      if (ownName.has(node.name) && cur.node.parent!.from == node.from && cur.node.parent!.name == node.name) {
        return false;
      }
      add(cur.node);
      return false;
    }
    // A nested scope keeps its names to itself, apart from a declaration's own
    // name.
    if (scopeNodes.has(cur.name)) {
      if (ownName.has(cur.name)) {
        const def = cur.node.getChild("Definition");
        if (def) add(def);
      }
      return false;
    }
    // The names of a tuple's elements are not variables.
    if (cur.name == "TupleType") return false;
  });
  cache.set(node, completions);
  return completions;
}

const Identifier = /^\[?[\w\xa1-￿]*\]?$/;

// Places where completing a name would get in the way: inside strings and
// comments, and where a new name is being written.
const dontComplete = new Set([
  "String", "Character", "InterpolatedString", "InterpolatedStringStart", "InterpolatedStringEnd",
  "Escape", "FormatSpec", "Comment", "Directive", "Number", "Definition", "ArgumentName",
]);

function inExcluded(node: SyntaxNode | null) {
  for (let pos = node; pos; pos = pos.parent) {
    if (pos.name == "Interpolation") return false;
    if (dontComplete.has(pos.name)) return true;
  }
  return false;
}

// The `.` in front of the cursor, if the word being typed follows one.
function dotBefore(node: SyntaxNode): SyntaxNode | null {
  if (node.name == "." || node.name == "?.") return node;
  if (node.name == "Identifier" && node.parent) node = node.parent;
  if (node.name == "PropertyName" || node.name == "TypeName" || node.type.isError) {
    const prev = node.prevSibling;
    if (prev && (prev.name == "." || prev.name == "?.")) return prev;
  }
  return null;
}

// Error recovery can leave the cursor just after a `.` with nothing joined to
// it, so the text decides as well.
function afterDot(context: CompletionContext, node: SyntaxNode) {
  return !!dotBefore(node) || /\??\.[\w\xa1-￿]*$/.test(context.state.sliceDoc(Math.max(0, context.pos - 80), context.pos));
}

function wordBefore(context: CompletionContext) {
  return context.matchBefore(/\[?[\w\xa1-￿]+/);
}

/// Completion source that offers the names declared in the file and in scope
/// at the cursor: types, members of the enclosing types, parameters and
/// locals.
export const localCompletionSource: CompletionSource = (context) => {
  const inner = syntaxTree(context.state).resolveInner(context.pos, -1);
  if (inExcluded(inner) || afterDot(context, inner)) return null;
  const word = wordBefore(context);
  if (!word && !context.explicit) return null;
  let options: Completion[] = [];
  for (let pos: SyntaxNode | null = inner; pos; pos = pos.parent) {
    if (scopeNodes.has(pos.name)) options = options.concat(getScope(context.state.doc, pos));
  }
  return { options, from: word ? word.from : context.pos, validFor: Identifier };
};

const keywords = (
  "AddHandler AddressOf And AndAlso As Async Await ByRef ByVal Call Case Catch Class Const " +
  "Continue CType Delegate Dim DirectCast Do Each Else ElseIf End Enum Erase Event Exit False " +
  "Finally For Friend From Function Get GetType Global Handles If Implements Imports In Inherits " +
  "Interface Is IsNot Iterator Key Like Loop Me Mod Module MustInherit MustOverride MyBase " +
  "NameOf Namespace New Next Not Nothing NotInheritable NotOverridable Of Operator Option " +
  "Optional Or OrElse Overloads Overridable Overrides ParamArray Partial Preserve Private " +
  "Property Protected Public RaiseEvent ReadOnly ReDim RemoveHandler Return Select Set Shadows " +
  "Shared Static Step Stop Structure Sub SyncLock Then Throw To True Try TryCast TypeOf Until " +
  "Using When Where While With WriteOnly Xor Yield"
)
  .split(" ")
  .map((label) => ({ label, type: "keyword" }));

// The types written as keywords, and the corner of the .NET library that
// exercises reach for most.
const types = (
  "Boolean Byte Char Date Decimal Double Integer Long Object SByte Short Single String " +
  "UInteger ULong UShort " +
  "List Dictionary HashSet Queue Stack Array IEnumerable ICollection IList IDictionary " +
  "IReadOnlyList IReadOnlyDictionary IComparable IEquatable IDisposable Exception " +
  "ArgumentException ArgumentOutOfRangeException ArgumentNullException InvalidOperationException " +
  "NotImplementedException Console Math Convert Enumerable StringBuilder Regex DateTime " +
  "TimeSpan DayOfWeek Environment Strings Random BigInteger Tuple KeyValuePair Func Action " +
  "Predicate Nullable CultureInfo StringComparison StringSplitOptions Linq Text"
)
  .split(" ")
  .map((label) => ({ label, type: "type" }));

// Visual Basic's own functions, which need no type in front of them.
const functions = (
  "CBool CByte CChar CDate CDbl CDec CInt CLng CObj CShort CSng CStr " +
  "Len Mid Left Right UCase LCase Trim InStr Asc AscW Chr ChrW Val Int Fix IsNumeric IsNothing StrReverse"
)
  .split(" ")
  .map((label) => ({ label, type: "function" }));

// Members are offered after a dot, where they are what people type next.
const members = (
  "WriteLine ReadLine Write ToString Parse TryParse Length Count Add AddRange Remove RemoveAt " +
  "Contains ContainsKey TryGetValue IndexOf Substring Split Join Replace Trim ToUpper ToLower " +
  "ToCharArray StartsWith EndsWith PadLeft PadRight Insert IsNullOrEmpty IsNullOrWhiteSpace " +
  "IsDigit IsLetter IsUpper IsLower IsWhiteSpace IsLetterOrDigit Select SelectMany Where OrderBy " +
  "OrderByDescending ThenBy GroupBy Distinct First FirstOrDefault Last LastOrDefault Single Any " +
  "All Sum Min Max Average Range Repeat Empty ToArray ToList ToDictionary ToHashSet Aggregate " +
  "Zip Skip Take TakeWhile SkipWhile Reverse Equals GetHashCode GetType Format Concat Sort " +
  "Clear Abs Pow Sqrt Floor Ceiling Round Now Today Value HasValue Keys Values Key Item"
)
  .split(" ")
  .map((label) => ({ label, type: "method" }));

const keywordList = completeWords([...snippets, ...keywords, ...types, ...functions]);

/// Keywords, snippets, Visual Basic's functions and common .NET types,
/// offered wherever a name could start.
export const keywordCompletionSource: CompletionSource = (context) => {
  const inner = syntaxTree(context.state).resolveInner(context.pos, -1);
  if (inExcluded(inner) || afterDot(context, inner)) return null;
  return keywordList(context);
};

const memberKinds = new Set(["property", "method"]);

function enclosingType(node: SyntaxNode | null) {
  for (let pos = node; pos; pos = pos.parent) {
    if (pos.name == "ClassDeclaration" || pos.name == "StructureDeclaration" || pos.name == "ModuleDeclaration") {
      return pos;
    }
  }
  return null;
}

// The declaration in the file that a name such as `Colour` in `Colour.Red`
// refers to.
function declarationNamed(doc: Text, tree: SyntaxNode, name: string) {
  let found: SyntaxNode | null = null;
  const lower = name.toLowerCase();
  tree.cursor().iterate((cur) => {
    if (found) return false;
    if (ownName.has(cur.name) || cur.name == "EnumDeclaration") {
      const def = cur.node.getChild("Definition");
      if (def && doc.sliceString(def.from, def.to).toLowerCase() == lower) {
        found = cur.node;
        return false;
      }
    }
  });
  return found as SyntaxNode | null;
}

/// Members offered after a `.`. After `Me.` they are the members of the
/// enclosing type. After the name of an enum, class or module declared in the
/// file, they are its members. After anything else they are the common .NET
/// members.
export const memberCompletionSource: CompletionSource = (context) => {
  const tree = syntaxTree(context.state);
  const inner = tree.resolveInner(context.pos, -1);
  if (inExcluded(inner) || !afterDot(context, inner)) return null;
  const doc = context.state.doc;
  const word = context.matchBefore(/\[?[\w\xa1-￿]*/);
  const from = word ? word.from : context.pos;
  const before = context.state.sliceDoc(Math.max(0, from - 200), from);
  const target = /(\[?[\w\xa1-￿]+\]?)\s*\??\.$/.exec(before);
  let options: readonly Completion[] = members;
  if (target) {
    const name = target[1].replace(/^\[|\]$/g, "");
    if (/^(me|myclass|mybase)$/i.test(name)) {
      const type = enclosingType(inner);
      if (type) options = getScope(doc, type).filter((o) => memberKinds.has(o.type!));
    } else {
      const decl = declarationNamed(doc, tree.topNode, name);
      if (decl && decl.name == "EnumDeclaration") {
        options = getScope(doc, decl).filter((o) => o.type == "constant");
      } else if (decl && (decl.name == "ClassDeclaration" || decl.name == "ModuleDeclaration" || decl.name == "StructureDeclaration")) {
        options = getScope(doc, decl).filter((o) => memberKinds.has(o.type!)).concat(members);
      }
    }
  }
  return { options, from, validFor: Identifier };
};
