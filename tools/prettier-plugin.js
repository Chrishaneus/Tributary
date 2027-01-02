/*
 * Three layouts Prettier has no setting for, and would otherwise join on one line when they fit:
 * - a function with two or more parameters has each on its own line, also when they're the fields of one
 *   options object; a function passed straight to a call, such as the one given to `sort`, is left alone
 * - an `if` or `while` with three or more conditions has each on its own line
 * - an import of three or more things has each on its own line
 *
 * Everything is still printed by Prettier's own printer. This only marks what has to break.
 */
import { doc } from "prettier";
import * as estree from "prettier/plugins/estree";

const { breakParent } = doc.builders;
const printer = estree.printers.estree;

const FUNCTIONS = new Set(["FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression"]);

/** How many things an import can bring in on one line. */
const MAX_IMPORTS_ON_A_LINE = 2;

/** What a function is handed to: a call, or an attribute in a Svelte template (which is parsed on its own). */
const CALLERS = new Set(["CallExpression", "NewExpression", "JsExpressionRoot"]);

/** @param {any} node @returns {number} */
const countConditions = (node) =>
  node.type === "LogicalExpression" ? countConditions(node.left) + countConditions(node.right) : 1;

/**
 * Whether the ancestor at `level` is a function that isn't passed straight to a call.
 * @param {any} path
 * @param {number} level
 */
function isOwnFunction(
  path,
  level,
) {
  if (!FUNCTIONS.has(path.getParentNode(level)?.type)) {
    return false;
  }

  const holder = path.getParentNode(level + 1);

  return !CALLERS.has(holder?.type) || holder.callee === path.getParentNode(level);
}

/** @param {any} path */
function mustBreak(path) {
  const { node, parent, key } = path;
  if (key === "params") {
    return parent.params.length > 1 && isOwnFunction(path, 0);
  }

  if (
    key === "properties" &&
    parent.type === "ObjectPattern" &&
    parent.properties.length > 1
  ) {
    const hasDefault = path.getParentNode(1)?.type === "AssignmentPattern";
    const holder = path.getParentNode(hasDefault ? 2 : 1);
    const parameter = hasDefault ? path.getParentNode(1) : parent;

    return Boolean(holder?.params?.includes(parameter)) && isOwnFunction(path, hasDefault ? 2 : 1);
  }

  if (parent.type === "ImportDeclaration" && key === "specifiers") {
    return parent.specifiers.length > MAX_IMPORTS_ON_A_LINE;
  }

  const isCondition = key === "test" && ["IfStatement", "WhileStatement"].includes(parent.type);

  return isCondition && countConditions(node) > 2;
}

export const printers = {
  estree: {
    ...printer,
    /** @param {any} path @param {any[]} rest */
    print(path, ...rest) {
      const printed = printer.print(path, ...rest);
      return path.parent && mustBreak(path) ? [breakParent, printed] : printed;
    },
  },
};
