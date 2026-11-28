// These tests put the cursor at the `‸` in each snippet of code and ask every
// completion source the language provides what it would offer there.

import { expect, test } from "bun:test";
import { EditorState } from "@codemirror/state";
import { ensureSyntaxTree } from "@codemirror/language";
import { CompletionContext } from "@codemirror/autocomplete";
import type { CompletionResult, CompletionSource } from "@codemirror/autocomplete";
import { vbnet } from "../dist/index.js";

async function labelsAt(code: string, explicit = false) {
  const pos = code.indexOf("‸");
  const doc = code.slice(0, pos) + code.slice(pos + 1);
  // A new state parses for a short time and then stops, which on a busy machine
  // leaves the tree unfinished. This finishes the parse, and the empty
  // transaction hands the finished tree to the state.
  const created = EditorState.create({ doc, extensions: [vbnet()] });
  ensureSyntaxTree(created, doc.length, 5000);
  const state = created.update({}).state;
  const context = new CompletionContext(state, pos, explicit);
  const sources = state.languageDataAt<CompletionSource>("autocomplete", pos);
  const labels: string[] = [];
  for (const source of sources) {
    const result = (await source(context)) as CompletionResult | null;
    if (result) for (const option of result.options) labels.push(option.label);
  }
  return labels;
}

async function offers(code: string, ...names: string[]) {
  const labels = await labelsAt(code);
  for (const name of names) expect(labels).toContain(name);
}

async function withholds(code: string, ...names: string[]) {
  const labels = await labelsAt(code);
  for (const name of names) expect(labels).not.toContain(name);
}

const program = `Imports System

Public Module Calculator
    Private total As Integer

    Public Function Add(first As Integer, second As Integer) As Integer
        Dim sum = first + second
        For Each digit In Digits(sum)
            Dim shown = digit
            ‸
        Next
        Return sum
    End Function

    Private Function Digits(number As Integer) As IEnumerable(Of Integer)
        Dim unused = 1
        Return number.ToString().Select(Function(c) AscW(c) - 48)
    End Function
End Module

Public Enum Colour
    Red
    Green
End Enum
`;

function at(word: string) {
  return program.replace("‸", word + "‸");
}

test("keywords, snippets, types and functions are offered", async () => {
  await offers(at("D"), "Dim", "Do");
  await offers(at("Sel"), "Select Case");
  await offers(at("Fo"), "For", "For Each");
  await offers(at("Wh"), "While");
  await offers(at("Tr"), "Try");
  await offers(at("Str"), "String", "StringBuilder", "StrReverse");
  await offers(at("Dic"), "Dictionary");
  await offers(at("CI"), "CInt");
  await offers("Mod‸", "Module");
  await offers("Public Module M\n    Fun‸\nEnd Module", "Function", "Sub");
});

test("names in scope are offered", async () => {
  await offers(at("s"), "sum", "second", "shown");
  await offers(at("f"), "first");
  await offers(at("d"), "digit", "Digits");
  await offers(at("t"), "total");
  await offers(at("A"), "Add");
  await offers(at("Co"), "Colour", "Calculator");
});

test("names out of scope are withheld", async () => {
  await withholds(at("un"), "unused");
  await withholds(at("n"), "number");
  await withholds(at("c"), "c");
  await withholds(at("R"), "Red");
});

test("a lambda's parameter is offered inside it", async () => {
  await offers("Module M\n    Sub F()\n        Dim f = Function(count) co‸\n    End Sub\nEnd Module", "count");
  await offers(
    "Module M\n    Sub F()\n        xs.ForEach(Sub(item)\n                       Console.WriteLine(it‸)\n                   End Sub)\n    End Sub\nEnd Module",
    "item",
  );
});

test("a loop variable is offered in its loop only", async () => {
  const code = "Module M\n    Sub F()\n        For index = 1 To 3\n            ‸\n        Next\n        \n    End Sub\nEnd Module";
  await offers(code.replace("‸", "ind‸"), "index");
  const after = "Module M\n    Sub F()\n        For index = 1 To 3\n        Next\n        ind‸\n    End Sub\nEnd Module";
  await withholds(after, "index");
});

test("nothing is offered in strings and comments", async () => {
  const inString = await labelsAt('Module M\n    Dim s = "Di‸"\nEnd Module');
  expect(inString).toEqual([]);
  const inComment = await labelsAt("Module M\n    ' Di‸\nEnd Module");
  expect(inComment).toEqual([]);
});

test("names are offered inside an interpolation", async () => {
  await offers('Module M\n    Sub F(name As String)\n        Dim s = $"Hi {na‸}"\n    End Sub\nEnd Module', "name");
});

test("nothing is offered for a new name", async () => {
  const labels = await labelsAt(at("Dim su"));
  expect(labels).not.toContain("sum");
  expect(labels).not.toContain("Dim");
});

test("members are offered after a dot", async () => {
  await offers(at("Console.Wr"), "WriteLine");
  await offers(at("sum.ToStr"), "ToString");
  await offers(at("xs."), "Select", "Where", "Count");
  await withholds(at("Console.Wr"), "Dim", "sum");
});

test("an enum's members are offered after its name", async () => {
  await offers(at("Colour."), "Red", "Green");
});

test("the enclosing type's members are offered after Me", async () => {
  const code =
    "Public Class Robot\n    Private name As String\n    Public Function Speak() As String\n        Return Me.‸\n    End Function\nEnd Class";
  await offers(code, "name", "Speak");
});

test("lower-case keywords keep the names in scope", async () => {
  const lower = program.toLowerCase().replace("‸", "su‸");
  await offers(lower, "sum", "second");
});
