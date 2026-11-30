import { parser } from "./syntax.grammar";
import {
  LRLanguage,
  LanguageSupport,
  indentNodeProp,
  foldNodeProp,
  foldInside,
  delimitedIndent,
  TreeIndentContext,
} from "@codemirror/language";
import { styleTags, tags as t } from "@lezer/highlight";
import type { SyntaxNode } from "@lezer/common";
import type { EditorState } from "@codemirror/state";
import { localCompletionSource, keywordCompletionSource, memberCompletionSource } from "./complete";

// Lines that close a block, or start its next part, line up with the line
// that opened it.
const closing = /^\s*(End|Else|ElseIf|Catch|Finally|Next|Loop|Wend)\b/i;

function blockIndent(context: TreeIndentContext) {
  if (closing.test(context.textAfter)) return context.baseIndent;
  return context.baseIndent + context.unit;
}

// The Case lines sit one level inside Select Case, and their statements one
// level further in.
function selectIndent(context: TreeIndentContext) {
  if (/^\s*End\b/i.test(context.textAfter)) return context.baseIndent;
  return context.baseIndent + context.unit;
}

function caseIndent(context: TreeIndentContext) {
  if (/^\s*(Case|End)\b/i.test(context.textAfter)) return context.baseIndent;
  return context.baseIndent + context.unit;
}

const blockNodes =
  "NamespaceDeclaration ClassDeclaration ModuleDeclaration StructureDeclaration " +
  "InterfaceDeclaration EnumDeclaration SubDeclaration FunctionDeclaration OperatorDeclaration " +
  "PropertyDeclaration Accessor IfStatement ForStatement ForEachStatement WhileStatement " +
  "DoStatement TryStatement WithStatement UsingStatement SyncLockStatement Lambda";

const bodies = new Set(["Block", "ClassBody", "NamespaceBody", "InterfaceBody", "EnumBody", "AccessorList"]);

// A block folds from the end of the line that opens it to the end of its last
// line, so the closing `End` line stays in view. An If folds up to its first
// ElseIf or Else, which fold on their own.
function foldBlock(node: SyntaxNode, state: EditorState) {
  let body: SyntaxNode | null = null;
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (bodies.has(child.name)) {
      body = child;
      break;
    }
  }
  let from: number, to: number;
  if (body) {
    // Comments above the first statement come before the body, and fold with it.
    let opener = body.prevSibling;
    while (opener && opener.name == "Comment") opener = opener.prevSibling;
    if (body.to <= body.from || !opener) return null;
    from = state.doc.lineAt(opener.to).to;
    to = state.doc.lineAt(body.to - 1).to;
  } else {
    from = state.doc.lineAt(node.from).to;
    to = state.doc.lineAt(node.to).from - 1;
  }
  return to > from ? { from, to } : null;
}

export const vbnetLanguage = LRLanguage.define({
  name: "vbnet",
  parser: parser.configure({
    props: [
      indentNodeProp.add({
        [blockNodes]: blockIndent,
        SelectStatement: selectIndent,
        CaseClause: caseIndent,
        "ArgList ParamList TupleExpression TupleType TypeArguments TypeParameters ArrayBounds":
          delimitedIndent({ closing: ")" }),
        "ArrayLiteral ObjectInitializer": delimitedIndent({ closing: "}" }),
      }),
      foldNodeProp.add({
        [blockNodes + " SelectStatement CaseClause ElseIfClause ElseClause CatchClause FinallyClause"]:
          foldBlock,
        "ArgList ArrayLiteral ObjectInitializer": foldInside,
      }),
      styleTags({
        "Class Module Structure Interface Enum Delegate Sub Function Property Operator Event":
          t.definitionKeyword,
        "Dim Const Get Set As Of Inherits Implements Handles Option": t.definitionKeyword,
        "Imports Namespace": t.moduleKeyword,
        "If Then Else ElseIf End Select Case For Each To Step Next While Wend Do Loop Until":
          t.controlKeyword,
        "Try Catch Finally When Throw Return Exit Continue With Using SyncLock GoTo Stop Yield Call":
          t.controlKeyword,
        "From Where Order By Ascending Descending Take Skip Distinct Let Group Into Join On Equals Aggregate":
          t.controlKeyword,
        "Modifier ParameterModifier MustOverride Preserve Key In Out Assembly": t.modifier,
        "And AndAlso Or OrElse Xor Not Mod Is IsNot Like": t.operatorKeyword,
        "TypeOf AddressOf New Await GetType NameOf CType DirectCast TryCast": t.operatorKeyword,
        "AddHandler RemoveHandler RaiseEvent ReDim Erase": t.keyword,
        "Me MyBase MyClass": t.self,
        Global: t.namespace,
        Nothing: t.null,
        BooleanLiteral: t.bool,
        Number: t.number,
        String: t.string,
        Character: t.character,
        "InterpolatedString InterpolatedStringStart InterpolatedStringEnd": t.string,
        Escape: t.escape,
        FormatSpec: t.special(t.string),
        "Interpolation/{ Interpolation/}": t.special(t.brace),
        Comment: t.lineComment,
        Directive: t.processingInstruction,
        "AttributeList/< AttributeList/>": t.meta,
        "Attribute/TypeName!": t.meta,
        PredefinedType: t.standard(t.typeName),
        ConversionFunction: t.standard(t.function(t.variableName)),
        "TypeName!": t.typeName,
        "QualifiedName/Identifier": t.namespace,
        "ClassDeclaration/Definition! StructureDeclaration/Definition! ModuleDeclaration/Definition!":
          t.definition(t.className),
        "InterfaceDeclaration/Definition! EnumDeclaration/Definition! DelegateDeclaration/Definition!":
          t.definition(t.typeName),
        "TypeParameter/Definition!": t.definition(t.typeName),
        "SubDeclaration/Definition! FunctionDeclaration/Definition! MustOverrideDeclaration/Definition!":
          t.definition(t.function(t.variableName)),
        "SubSignature/Definition! FunctionSignature/Definition!": t.definition(
          t.function(t.variableName),
        ),
        "PropertyDeclaration/Definition! PropertySignature/Definition! EventDeclaration/Definition!":
          t.definition(t.propertyName),
        "EnumMember/Definition!": t.definition(t.propertyName),
        "ImportsStatement/Definition!": t.definition(t.namespace),
        "Definition!": t.definition(t.variableName),
        "CallExpression/Identifier": t.function(t.variableName),
        "CallExpression/MemberExpression/PropertyName!": t.function(t.propertyName),
        "PropertyName!": t.propertyName,
        "ArgumentName!": t.labelName,
        Identifier: t.variableName,
        '+ - "*" "/" \\ ^ &': t.arithmeticOperator,
        "<< >>": t.bitwiseOperator,
        "CompareOp < > =": t.compareOperator,
        "AssignmentStatement/= VariableDeclarator/= FieldInitializer/= Parameter/=":
          t.definitionOperator,
        AssignOp: t.updateOperator,
        ":=": t.definitionOperator,
        ". ?.": t.derefOperator,
        "?": t.operator,
        "( )": t.paren,
        "{ }": t.brace,
        ", :": t.separator,
      }),
    ],
  }),
  languageData: {
    commentTokens: { line: "'" },
    closeBrackets: { brackets: ["(", "{", '"'] },
    indentOnInput: /^\s*(End|Else|ElseIf|Case|Catch|Finally|Next|Loop|Wend)\b/i,
  },
});

/// Visual Basic language support, with completion for keywords, snippets,
/// common .NET types and members, and the names declared in the file.
export function vbnet() {
  return new LanguageSupport(vbnetLanguage, [
    vbnetLanguage.data.of({ autocomplete: localCompletionSource }),
    vbnetLanguage.data.of({ autocomplete: keywordCompletionSource }),
    vbnetLanguage.data.of({ autocomplete: memberCompletionSource }),
  ]);
}

export { parser };
export {
  localCompletionSource,
  keywordCompletionSource,
  memberCompletionSource,
  snippets,
} from "./complete";
