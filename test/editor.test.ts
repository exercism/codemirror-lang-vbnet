// The grammar tests check the tree. These check what the tree is for: that the
// highlighter tags the right nodes, that new lines are indented the way Visual
// Studio lays them out, and that blocks fold.

import { expect, test } from "bun:test";
import { highlightTree, tagHighlighter, tags as t } from "@lezer/highlight";
import { EditorState } from "@codemirror/state";
import { ensureSyntaxTree, foldable, getIndentation, indentUnit } from "@codemirror/language";
import { vbnet, vbnetLanguage } from "../dist/index.js";

const probe = tagHighlighter([
  { tag: t.moduleKeyword, class: "module" },
  { tag: t.definitionKeyword, class: "definition" },
  { tag: t.controlKeyword, class: "control" },
  { tag: t.operatorKeyword, class: "operatorKeyword" },
  { tag: t.modifier, class: "modifier" },
  { tag: t.number, class: "number" },
  { tag: t.string, class: "string" },
  { tag: t.character, class: "char" },
  { tag: t.bool, class: "bool" },
  { tag: t.null, class: "null" },
  { tag: t.self, class: "self" },
  { tag: t.lineComment, class: "comment" },
  { tag: t.definition(t.function(t.variableName)), class: "defFunction" },
  { tag: t.definition(t.className), class: "defClass" },
  { tag: t.definition(t.propertyName), class: "defProperty" },
  { tag: t.definition(t.variableName), class: "defVariable" },
  { tag: t.function(t.propertyName), class: "callMember" },
  { tag: t.function(t.variableName), class: "call" },
  { tag: t.standard(t.typeName), class: "builtinType" },
  { tag: t.typeName, class: "type" },
  { tag: t.propertyName, class: "property" },
  { tag: t.variableName, class: "variable" },
  { tag: t.arithmeticOperator, class: "arith" },
  { tag: t.compareOperator, class: "compare" },
  { tag: t.definitionOperator, class: "assign" },
]);

function classes(code: string) {
  const tree = vbnetLanguage.parser.parse(code);
  const found: { [text: string]: string } = {};
  highlightTree(tree, probe, (from, to, cls) => {
    found[code.slice(from, to)] = cls;
  });
  return found;
}

test("the highlighter tags each kind of token", () => {
  const code = [
    "Imports System",
    "' Note",
    "Public Class Robot",
    "    Public Property Name As String",
    "    Public Function Speak(times As Integer) As List(Of String)",
    "        Dim done = True",
    '        If times > 0 AndAlso Me.Name IsNot Nothing Then Return Greet("h"c + 1)',
    "        Return xs.Count()",
    "    End Function",
    "End Class",
  ].join("\n");
  const found = classes(code);
  expect(found["Imports"]).toBe("module");
  expect(found["' Note"]).toBe("comment");
  expect(found["Public"]).toBe("modifier");
  expect(found["Class"]).toBe("definition");
  expect(found["Robot"]).toBe("defClass");
  expect(found["Name"]).toBe("property");
  expect(found["Speak"]).toBe("defFunction");
  expect(found["times"]).toBe("variable");
  expect(found["String"]).toBe("builtinType");
  expect(found["List"]).toBe("type");
  expect(found["done"]).toBe("defVariable");
  expect(found["True"]).toBe("bool");
  expect(found["If"]).toBe("control");
  expect(found["AndAlso"]).toBe("operatorKeyword");
  expect(found["Me"]).toBe("self");
  expect(found["Nothing"]).toBe("null");
  expect(found["Greet"]).toBe("call");
  expect(found['"h"c']).toBe("char");
  expect(found["1"]).toBe("number");
  expect(found["+"]).toBe("arith");
  expect(found[">"]).toBe("compare");
  expect(found["="]).toBe("assign");
  expect(found["Count"]).toBe("callMember");
});

test("a property's name is a definition", () => {
  expect(classes("Class A\n    Public Property Total As Integer\nEnd Class")["Total"]).toBe("defProperty");
});

function indentAt(code: string) {
  const pos = code.indexOf("‸");
  const doc = code.slice(0, pos) + code.slice(pos + 1);
  const created = EditorState.create({ doc, extensions: [vbnet(), indentUnit.of("    ")] });
  ensureSyntaxTree(created, doc.length, 5000);
  return getIndentation(created.update({}).state, pos);
}

test("new lines inside a block are indented one level", () => {
  expect(indentAt("Module M\n‸\nEnd Module")).toBe(4);
  expect(indentAt("Module M\n    Sub F()\n‸\n    End Sub\nEnd Module")).toBe(8);
  expect(indentAt("Module M\n    Sub F()\n        If x Then\n‸\n        End If\n    End Sub\nEnd Module")).toBe(12);
});

test("an unfinished block indents the next line", () => {
  expect(indentAt("Module M\n    Sub F()\n        If x Then\n‸")).toBe(12);
  expect(indentAt("Module M\n    Sub F()\n        For i = 1 To 3\n‸")).toBe(12);
});

test("closing lines line up with the line that opened the block", () => {
  expect(indentAt("Module M\n    Sub F()\n        If x Then\n            y = 1\n‸End If\n    End Sub\nEnd Module")).toBe(8);
  expect(indentAt("Module M\n    Sub F()\n        If x Then\n            y = 1\n‸Else\n        End If\n    End Sub\nEnd Module")).toBe(8);
  expect(indentAt("Module M\n    Sub F()\n‸End Sub\nEnd Module")).toBe(4);
});

test("Case lines sit inside Select Case and their statements further in", () => {
  const code = "Module M\n    Sub F()\n        Select Case x\n            Case 1\n‸\n        End Select\n    End Sub\nEnd Module";
  expect(indentAt(code)).toBe(16);
  const next = "Module M\n    Sub F()\n        Select Case x\n            Case 1\n                y = 1\n‸Case 2\n        End Select\n    End Sub\nEnd Module";
  expect(indentAt(next)).toBe(12);
});

test("blocks fold up to their End line", () => {
  const doc = "Module M\n    Sub F()\n        y = 1\n    End Sub\nEnd Module";
  const created = EditorState.create({ doc, extensions: [vbnet()] });
  ensureSyntaxTree(created, doc.length, 5000);
  const state = created.update({}).state;
  const sub = foldable(state, doc.indexOf("Sub F"), doc.indexOf("Sub F") + 10);
  expect(sub).toEqual({ from: doc.indexOf("()") + 2, to: doc.indexOf("y = 1") + 5 });
  const module = foldable(state, 0, 8);
  expect(module).toEqual({ from: 8, to: doc.indexOf("End Sub") + 7 });
});

test("a comment above a body's first line folds with the line that opens the block", () => {
  const doc = `Module Robots
    ' Every robot starts here.
    ' It has no name yet.
    Sub Start()
        ' Say something first.
        Greet()
    End Sub
End Module

Namespace Parts
    ' The only part so far.
    Public Enum Part
        Arm
    End Enum
End Namespace
`;
  const created = EditorState.create({ doc, extensions: [vbnet()] });
  ensureSyntaxTree(created, doc.length, 5000);
  const state = created.update({}).state;
  const folding: string[] = [];
  for (let i = 1; i <= state.doc.lines; i++) {
    const line = state.doc.line(i);
    if (foldable(state, line.from, line.to)) folding.push(line.text.trim());
  }
  expect(folding).toEqual(["Module Robots", "Sub Start()", "Namespace Parts", "Public Enum Part"]);
});
