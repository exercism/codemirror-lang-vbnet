# Visual Basic language support for CodeMirror

![NPM Version](https://img.shields.io/npm/v/@exercism/codemirror-lang-vbnet)

This package gives the CodeMirror 6 editor a Lezer grammar for Visual Basic (VB.NET), with highlighting, indentation, folding and autocompletion.
Exercism uses it in the in-browser editor for the Visual Basic track.

⚠️ To ensure that the package can be integrated on the Exercism website, don't change the packages' versions:

```json
"@codemirror/language": "^6.10.1",
"@lezer/highlight": "^1.2.0",
"@lezer/lr": "^1.4.0"
```

## Install

- NPM: `npm install @exercism/codemirror-lang-vbnet`
- Yarn: `yarn add @exercism/codemirror-lang-vbnet`
- Bun: `bun add @exercism/codemirror-lang-vbnet`

## Usage

```js
import { EditorView, basicSetup } from "codemirror";
import { vbnet } from "@exercism/codemirror-lang-vbnet";

new EditorView({
  extensions: [basicSetup, vbnet()],
  parent: document.body,
});
```

Visual Studio indents Visual Basic by four spaces. To match it, add `indentUnit.of("    ")` from `@codemirror/language` to the editor's extensions.

## What it does

- It reads modules, classes, structures, interfaces, enums, namespaces, subs, functions, properties (with or without Get and Set blocks), operators, fields and attributes.
- It reads every statement block (If, Select Case, For, For Each, While, Do, Try, With, Using, SyncLock), single-line Ifs, lambdas on one line or many, LINQ queries, object and collection initializers, tuples, interpolated strings and generics.
- It highlights keywords, strings, numbers, comments, declarations, calls, types and operators.
- It indents the lines inside a block, lines up `End`, `Else`, `Case`, `Catch` and `Next` with the line that opened the block, and folds every block.
- Its autocompletion offers:
  - keywords, and snippets for Module, Class, Structure, Enum, Interface, Function, Sub, Sub New, Property, If, ElseIf, For, For Each, While, Do, Select Case, Try, Using, a lambda, Imports and Throw.
  - the types written as keywords, such as `Integer` and `String`, common .NET types such as `List`, `Dictionary` and `StringBuilder`, and Visual Basic's own functions, such as `CInt` and `Len`.
  - common .NET members after a dot, such as `WriteLine`, `Select` and `ToString`.
  - the members of the enclosing type after `Me.`, and an enum's members after its name, as in `Colour.Red`.
  - the names declared in the file that are in scope at the cursor: types, the members of the enclosing type, parameters, locals, loop variables and lambda parameters.

## How the grammar reads lines and words

A Visual Basic statement ends at the end of its line. If the line clearly carries on, the statement continues on the next line.
The newline tokenizer in `src/tokens.ts` decides what each line break means:

- If the grammar can end a statement at the line break, the line break ends it.
- Anywhere else, such as after a comma, an operator, a dot or an open bracket, the line break is skipped like a space. This is Visual Basic's implicit line continuation.
- If the next line starts a query clause such as `Where` or `Select`, and the grammar is in a query, the line break is skipped too.
- If the next line starts a property's `Get` or `Set`, the line break starts the property's body.

A ` _` at the end of a line is always skipped.

Visual Basic keywords ignore case, and many of them can also be names, such as `Text`, `Key` or `random.Next`.
The word tokenizer in the same file reads a word as a keyword where the grammar can use that keyword.
Elsewhere, an unreserved keyword such as `Text`, and any keyword after a dot, is read as a name.
The tokenizer also tells the `If(a, b, c)` operator apart from an `If` statement, and reads `(Of` as the start of a list of type arguments.

## Prerequisites

- [Bun](https://bun.sh/)

## Setup

Run `bun install` to install all dependencies.

## Developing

To help with development, run `bun run dev`.
This starts a [Vite](https://vite.dev/) dev server (usually at http://localhost:5173/) that renders `index.html` with some sample Visual Basic code.

The grammar is in `src/syntax.grammar`, the tokenizers are in `src/tokens.ts`, and the completion is in `src/complete.ts`.
If `src/tokens.ts` starts to use another term by name, add it to `src/syntax.grammar.terms.d.ts`.

## Building

Run `bun run prepare` to build the package into `dist`.
`bun install` also runs this script.

## Testing

Run `bun run test`. It builds the package and then runs the tests in `test/`.

- `test/cases/*.txt` hold the grammar tests, in [Lezer's test format](https://lezer.codemirror.net/docs/guide/#running-the-grammar).
- `test/completion.test.ts` checks what the completion offers at a given position.
- `test/editor.test.ts` checks highlighting, indentation and folding.

## Resources

- [CodeMirror](https://codemirror.net/docs/)
- [Lezer](https://lezer.codemirror.net/docs/guide/)

## Publishing

To publish a new version, set `version` in `package.json` and commit it.
Then push a git tag named `v` followed by that version, such as `v1.0.1` for version 1.0.1.
The publish workflow builds and tests the package, then publishes it to npm.
