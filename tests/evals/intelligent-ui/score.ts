import ts from "@typescript/typescript6";
import { fromMarkdown } from "mdast-util-from-markdown";
import type { Case } from "./cases.ts";
import { components } from "./prompt.ts";

const roots = (source: ts.SourceFile) => {
  const out = new Map<string, ts.FunctionDeclaration | ts.ArrowFunction | ts.FunctionExpression>();
  for (const node of source.statements) {
    if (ts.isFunctionDeclaration(node)) out.set(node.name?.text ?? "default", node);
    if (ts.isVariableStatement(node)) for (const decl of node.declarationList.declarations) {
      if (decl.initializer && (ts.isArrowFunction(decl.initializer) || ts.isFunctionExpression(decl.initializer))) out.set(decl.name.getText(), decl.initializer);
    }
  }
  return out;
};

function inspect(code: string, ref?: string) {
  const source = ts.createSourceFile("block.jsx", code, ts.ScriptTarget.Latest, true, ts.ScriptKind.JSX);
  const errors = new Set<string>(), review = new Set<string>(), tags = new Set<string>();
  const syntax = (source as ts.SourceFile & { parseDiagnostics: readonly ts.Diagnostic[] }).parseDiagnostics;
  if (syntax.length) errors.add("syntax:" + syntax[0].code);
  const functions = roots(source);
  const candidates = [...functions].filter(([name]) => /^[A-Z]/.test(name) || name === "default");
  const used = new Set<string>();
  const hooks: ts.CallExpression[] = [];
  function visit(n: ts.Node) {
    if (ts.isCallExpression(n)) {
      const fn = n.expression.getText();
      if (fn === "useState" || fn === "React.useState") hooks.push(n);
      if (["fetch", "eval", "Function", "require", "import", "Math.random", "setTimeout", "setInterval"].includes(fn)) errors.add("api:" + fn);
    }
    if (ts.isImportDeclaration(n) && ts.isStringLiteral(n.moduleSpecifier)) {
      if (n.moduleSpecifier.text !== "react") errors.add("import");
      else review.add("react-import");
    }
    if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) {
      const tag = n.tagName.getText();
      tags.add(tag);
      if (functions.has(tag)) used.add(tag);
      else if (Object.hasOwn(components, tag)) {
        const fields = components[tag as keyof typeof components].split(" ").map(x => x.split(":")[0]);
        const allowed = new Set(["key", ...fields.map(x => x.replace(/\?$/, ""))]);
        const seen = new Set<string>();
        let spread = false;
        for (const prop of n.attributes.properties) {
          if (ts.isJsxSpreadAttribute(prop)) { spread = true; review.add("spread"); continue; }
          const name = prop.name.getText();
          if (!allowed.has(name) || seen.has(name)) errors.add("prop:" + tag + "." + name);
          seen.add(name);
          const value = prop.initializer;
          if (name === "datasetRef") {
            if (value && ts.isStringLiteral(value)) {
              if (value.text !== ref) errors.add("table-ref");
            } else review.add("dynamic-ref");
          }
        }
        for (const f of fields) if (!spread && !f.endsWith("?") && !seen.has(f)) errors.add("missing:" + tag + "." + f);
      } else if (/^(div|span|p|h[1-4]|input|button)$/.test(tag)) review.add("native:" + tag);
      else errors.add("component:" + tag);
    }
    ts.forEachChild(n, visit);
  }
  visit(source);
  const outer = candidates.filter(([name]) => !used.has(name));
  const root = outer.length === 1 ? outer[0][1] : undefined;
  if (!root?.body || !tags.size) errors.add("root");
  for (const hook of hooks) {
    const decl = hook.parent;
    if (!root?.body || !ts.isBlock(root.body) || !ts.isVariableDeclaration(decl) || decl.initializer !== hook
        || !ts.isVariableDeclarationList(decl.parent) || !ts.isVariableStatement(decl.parent.parent)
        || decl.parent.parent.parent !== root.body) { errors.add("state-scope"); continue; }
    const statement = decl.parent.parent;
    if (root.body.statements.some(s => s.pos < statement.pos && (ts.isReturnStatement(s) || (ts.isIfStatement(s) && /\breturn\b/.test(s.getText()))))) errors.add("state-after-return");
  }
  if (ref && !root?.parameters.length) errors.add("data-parameter");
  return { tags: [...tags], errors: [...errors], review: [...review] };
}

export function score(test: Case, answer: string) {
  const lines = answer.split(/\r?\n/);
  const nodes = fromMarkdown(answer).children;
  const blocks = nodes.filter(n => n.type === "code" && n.lang === "aibot-ui").map(node => {
    if (node.type !== "code" || !node.position) throw new Error("missing code location");
    const { start, end } = node.position;
    const fence = lines[start.line - 1].trimStart().match(/^`{3,}/)?.[0];
    const close = lines[end.line - 1].trim();
    const declared = [...(node.meta ?? "").matchAll(/(?:^|\s)data="([^"]+)"/g)];
    const result = inspect(node.value, test.ref);
    if (!fence || end.line <= start.line || !/^`+$/.test(close) || close.length < fence.length) result.errors.push("unclosed");
    if (declared.length > 1 || declared[0]?.[1] !== test.ref) result.errors.push("ref");
    return result;
  });
  const intro = nodes.some(n => n.type === "paragraph" && (!blocks.length || n.position!.start.line < nodes.find(x => x.type === "code" && x.lang === "aibot-ui")!.position!.start.line));
  return { intro, triggered: blocks.length > 0, blocks };
}
