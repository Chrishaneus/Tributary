/*
 * The project's own ESLint rules. All but short-names and types-in-types-files fix what they find with `npx eslint --fix`.
 * tools/prettier-plugin.js has the layouts that Prettier itself would otherwise undo.
 */

import { globSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Object types have one field per line. Prettier keeps them that way once there's a line break after the `{`,
 * except in a function's only parameter, which it joins again when it fits, so that one is left alone.
 *
 * @type {import("eslint").Rule.RuleModule}
 */
const multilineTypes = {
  meta: {
    type: "layout",
    fixable: "whitespace",
    schema: [],
    messages: { multiline: "Write object types with one field per line." },
  },
  create(context) {
    /** @param {any} node */
    const isOnlyParameter = (node) => {
      const parameter = node.parent?.type === "TSTypeAnnotation" ? node.parent.parent : null;
      const parameters = parameter?.parent?.params;

      return parameters?.length === 1 && parameters[0] === parameter;
    };
    return {
      /** @param {any} node */
      TSTypeLiteral(node) {
        const [first, second] = node.members;
        if (
          !second ||
          first.loc.start.line !== node.loc.start.line ||
          isOnlyParameter(node)
        ) {
          return;
        }

        const afterBrace = node.range[0] + 1;

        context.report({
          node,
          messageId: "multiline",
          fix: (fixer) => fixer.insertTextAfterRange([afterBrace - 1, afterBrace], "\n"),
        });
      },
    };
  },
};

/** Names of one or two letters that are words, or as well known as one. `cn` is what shadcn-svelte calls its helper. */
const SHORT_NAMES = new Set([
  "id",
  "ip",
  "db",
  "fs",
  "os",
  "ms",
  "ok",
  "to",
  "on",
  "at",
  "me",
  "go",
  "i",
  "x",
  "y",
  "cn",
]);

/**
 * Refuses names of one or two letters for variables, functions and parameters, also in short callbacks.
 * @type {import("eslint").Rule.RuleModule}
 */
const shortNames = {
  meta: {
    type: "suggestion",
    schema: [],
    messages: { short: "Write the name out: `{{name}}` is too short to tell what it is." },
  },
  create(context) {
    const named = new Set(["Variable", "FunctionName", "CatchClause", "Parameter"]);
    return {
      "Program:exit"() {
        for (const scope of context.sourceCode.scopeManager.scopes) {
          for (const { name, defs: definitions, identifiers } of scope.variables) {
            if (
              name.length > 2 ||
              /^[_$]/.test(name) ||
              SHORT_NAMES.has(name)
            ) {
              continue;
            }

            if (definitions[0] && named.has(definitions[0].type)) {
              context.report({
                node: identifiers[0],
                messageId: "short",
                data: { name },
              });
            }
          }
        }
      },
    };
  },
};

/**
 * An object passed to a call has one field per line when it has two or more. Prettier keeps it that way
 * once there's a line break after the `{`.
 * @type {import("eslint").Rule.RuleModule}
 */
const multilineArguments = {
  meta: {
    type: "layout",
    fixable: "whitespace",
    schema: [],
    messages: { multiline: "Write objects passed to a call with one field per line." },
  },
  create(context) {
    /** @param {any} call */
    const check = (call) => {
      for (const node of call.arguments) {
        if (node.type !== "ObjectExpression" || node.properties.length < 2) {
          continue;
        }

        if (node.properties[0].loc.start.line !== node.loc.start.line) {
          continue;
        }

        const afterBrace = node.range[0] + 1;

        context.report({
          node,
          messageId: "multiline",
          fix: (fixer) => fixer.insertTextAfterRange([afterBrace - 1, afterBrace], "\n"),
        });
      }
    };
    return { CallExpression: check, NewExpression: check };
  },
};

/** How many things an import can bring in on one line. */
const MAX_IMPORTS_ON_A_LINE = 2;

/**
 * An import of three or more things has each on its own line.
 * @type {import("eslint").Rule.RuleModule}
 */
const multilineImports = {
  meta: {
    type: "layout",
    fixable: "whitespace",
    schema: [],
    messages: { multiline: "Write an import of three or more things with each on its own line." },
  },
  create(context) {
    return {
      /** @param {any} node */
      ImportDeclaration(node) {
        if (node.specifiers.length <= MAX_IMPORTS_ON_A_LINE) {
          return;
        }

        const named = node.specifiers.filter((/** @type {any} */ item) => item.type === "ImportSpecifier");
        const joined = named.filter((/** @type {any} */ item) => {
          const before = context.sourceCode.getTokenBefore(item);
          return before?.loc.end.line === item.loc.start.line;
        });
        if (!joined.length) {
          return;
        }

        context.report({
          node,
          messageId: "multiline",
          fix: (fixer) => joined.map((/** @type {any} */ item) => fixer.insertTextBefore(item, "\n")),
        });
      },
    };
  },
};

/**
 * Groups of imports that can change places. An import without names, such as a stylesheet, runs for its effects,
 * so it stays where it is and nothing moves past it.
 * @param {any[]} statements
 * @returns {any[][]}
 */
function importGroups(statements) {
  /** @type {any[][]} */
  const groups = [[]];
  for (const statement of statements) {
    const canMove = statement.type === "ImportDeclaration" && statement.specifiers.length > 0;
    if (canMove) {
      groups[groups.length - 1].push(statement);
    } else {
      groups.push([]);
    }
  }

  return groups.filter((group) => group.length > 1);
}

/**
 * By path, the same on every computer and in every language. Imports of the same path keep their order.
 * @param {any} first
 * @param {any} second
 */
function byPath(
  first,
  second,
) {
  const [firstPath, secondPath] = [first.source.value.toLowerCase(), second.source.value.toLowerCase()];
  if (firstPath === secondPath) {
    return 0;
  }

  return firstPath < secondPath ? -1 : 1;
}

/**
 * Imports are in alphabetical order of the package or path they come from. A comment above an import moves with it,
 * except above the first one, where it's about the file.
 * @type {import("eslint").Rule.RuleModule}
 */
const sortedImports = {
  meta: {
    type: "layout",
    fixable: "code",
    schema: [],
    messages: { order: 'Sort imports by path: "{{path}}" comes earlier.' },
  },
  create(context) {
    const { text } = context.sourceCode;

    /**
     * Where the line an import ends on ends, so a comment after it moves with it.
     * @param {any} node
     */
    const lineEnd = (node) => {
      const end = text.indexOf("\n", node.range[1]);
      return end === -1 ? text.length : end;
    };

    /** @param {any[]} group */
    const check = (group) => {
      const sorted = group.toSorted(byPath);
      const misplaced = group.findIndex((node, i) => node !== sorted[i]);
      if (misplaced === -1) {
        return;
      }

      const start = group[0].range[0];
      const indent = " ".repeat(group[0].loc.start.column);
      const textOf = new Map(
        group.map((node, i) => [node, text.slice(i ? lineEnd(group[i - 1]) : start, lineEnd(node)).trim()]),
      );

      context.report({
        node: sorted[misplaced],
        messageId: "order",
        data: { path: sorted[misplaced].source.value },
        fix: (fixer) =>
          fixer.replaceTextRange(
            [start, lineEnd(group[group.length - 1])],
            sorted.map((node) => textOf.get(node)).join(`\n${indent}`),
          ),
      });
    };

    /** @param {any} node */
    const checkBody = (node) => importGroups(node.body).forEach(check);

    return { Program: checkBody, SvelteScriptElement: checkBody };
  },
};

const BLOCKS = new Set([
  "IfStatement",
  "ForStatement",
  "ForOfStatement",
  "ForInStatement",
  "WhileStatement",
  "DoWhileStatement",
  "TryStatement",
  "SwitchStatement",
  "FunctionDeclaration",
  "ClassDeclaration",
]);

/**
 * A blank line after a block (if, for, try, a function...), and between declarations and the action or
 * return that follows them. A value and the `if` that checks it stay together, and so do the two lines of
 * a two-line function.
 * @type {import("eslint").Rule.RuleModule}
 */
const blankLines = {
  meta: {
    type: "layout",
    fixable: "whitespace",
    schema: [],
    messages: { blank: "Leave a blank line between these two steps." },
  },
  create(context) {
    const { lines } = context.sourceCode;

    /**
     * @param {any} previous
     * @param {any} next
     * @param {number} count How many statements the function or block has.
     */
    const areSeparateSteps = (
      previous,
      next,
      count,
    ) => {
      if (BLOCKS.has(previous.type)) {
        return true;
      }

      if (previous.type !== "VariableDeclaration" || count < 3) {
        return false;
      }

      return ["ExpressionStatement", "ReturnStatement", "ThrowStatement"].includes(next.type);
    };

    /** @param {any[]} statements */
    const check = (statements) => {
      statements.slice(1).forEach((next, index) => {
        const previous = statements[index];
        const line = previous.loc.end.line;
        const isTogether = next.loc.start.line === line || lines[line].trim() === "";
        if (isTogether || !areSeparateSteps(previous, next, statements.length)) {
          return;
        }

        const lineEnd = context.sourceCode.getIndexFromLoc({
          line,
          column: lines[line - 1].length,
        });

        context.report({
          node: next,
          messageId: "blank",
          fix: (fixer) => fixer.insertTextAfterRange([lineEnd, lineEnd], "\n"),
        });
      });
    };

    return {
      /** @param {any} node */
      Program: (node) => check(node.body.filter((/** @type {any} */ child) => !child.type.startsWith("Svelte"))),
      /** @param {any} node */
      SvelteScriptElement: (node) => check(node.body),
      /** @param {any} node */
      BlockStatement: (node) => check(node.body),
      /** @param {any} node */
      SwitchCase: (node) => check(node.consequent),
    };
  },
};

/**
 * Types belong in a types file, also those only one file uses. Types worked out from a value (`typeof`) stay beside
 * it, and so do a component's or a test's own.
 */
const typesInTypesFiles = {
  meta: {
    type: "suggestion",
    schema: [],
    messages: {
      move: "Move this type to the types.ts of this folder, or to src/lib/common/types/ when both sides use it.",
    },
  },
  /** @param {any} context */
  create(context) {
    /** @param {any} node */
    const check = (node) => {
      if (!context.sourceCode.getText(node).includes("typeof ")) {
        context.report({
          node,
          messageId: "move",
        });
      }
    };

    /** @type {Record<string, typeof check>} */
    const exported = {
      "ExportNamedDeclaration > TSInterfaceDeclaration": check,
      "ExportNamedDeclaration > TSTypeAliasDeclaration": check,
    };
    if (context.filename.endsWith(".svelte") || /[\\/](__tests__|tests)[\\/]/.test(context.filename)) {
      return exported;
    }

    return {
      ...exported,
      "Program > TSInterfaceDeclaration": check,
      "Program > TSTypeAliasDeclaration": check,
    };
  },
};

const LIB = fileURLToPath(new URL("../src/lib/", import.meta.url));

/**
 * The index.ts of each folder in `src/lib` that has one, by folder ("common/constants").
 * @type {Map<string, string>}
 */
const folderIndexes = new Map(
  globSync("**/index.ts", { cwd: LIB }).map((file) => [
    path.dirname(file).replaceAll(path.sep, "/"),
    readFileSync(path.join(LIB, file), "utf8"),
  ]),
);

/**
 * Files outside a folder import what its index.ts exports from the folder; files inside it import from each
 * other, since importing their own index.ts would make a loop.
 */
const folderImports = {
  meta: {
    type: "suggestion",
    fixable: "code",
    schema: [],
    messages: {
      folder: 'Import this from "{{folder}}", which exports it.',
      loop: "This file is part of that folder: import from the specific file, so the imports don't form a loop.",
    },
  },
  /** @param {any} context */
  create(context) {
    const importer = path.relative(LIB, context.filename).replaceAll(path.sep, "/");

    /** @param {any} node */
    const check = (node) => {
      const source = node.source.value;
      if (!source.startsWith("#lib/")) {
        return;
      }

      const target = source.slice("#lib/".length);
      if (folderIndexes.has(target) && importer.startsWith(`${target}/`)) {
        context.report({
          node: node.source,
          messageId: "loop",
        });
        return;
      }

      const folder = path.posix.dirname(target);
      const isExported = target.endsWith("/index.ts") || folderIndexes.get(folder)?.includes(`* from "${source}"`);
      if (isExported && !importer.startsWith(`${folder}/`)) {
        context.report({
          node: node.source,
          messageId: "folder",
          data: { folder: `#lib/${folder}` },
          fix: (/** @type {any} */ fixer) => fixer.replaceText(node.source, `"#lib/${folder}"`),
        });
      }
    };

    return { ImportDeclaration: check };
  },
};

export const localRules = {
  "multiline-types": multilineTypes,
  "multiline-arguments": multilineArguments,
  "multiline-imports": multilineImports,
  "blank-lines": blankLines,
  "folder-imports": folderImports,
  "short-names": shortNames,
  "sorted-imports": sortedImports,
  "types-in-types-files": typesInTypesFiles,
};
