import ts from "@typescript/typescript6";
import { fromMarkdown } from "mdast-util-from-markdown";
import type { UiAnswer, UiProgram } from "../../shared/intelligent-ui.ts";

class UiError extends Error {}

function assert(condition: unknown, issue = "不支持这段交互代码"): asserts condition {
  if (!condition) throw new UiError(issue);
}

export const basic = ["Box", "Row", "Text", "Metric", "Slider", "Select", "Progress", "Table"];
export const names = [...basic, "Chart", "Tabs", "Button", "Diff", "RangeBar"];
const native = ["div", "span", "p", "h1", "h2", "h3", "h4", "input"];
const denied = new Set(["Date", "performance", "Intl", "crypto", "eval", "Function", "fetch", "globalThis",
  "WebAssembly", "document", "window", "process", "require", "setTimeout", "setInterval", "Promise", "Proxy",
  "localStorage", "sessionStorage", "self", "navigator", "postMessage", "XMLHttpRequest", "WebSocket",
  "constructor", "__proto__", "prototype", "random", "WeakRef", "SharedArrayBuffer", "Atomics"]);

function chartData(node: ts.Expression): boolean {
  if (ts.isIdentifier(node) || ts.isStringLiteral(node) || ts.isNumericLiteral(node)) return true;
  if (ts.isParenthesizedExpression(node) || ts.isPropertyAccessExpression(node)) return chartData(node.expression);
  if (ts.isArrayLiteralExpression(node)) return node.elements.every(chartData);
  if (ts.isObjectLiteralExpression(node)) return node.properties.every(p =>
    ts.isPropertyAssignment(p) && !ts.isComputedPropertyName(p.name) && chartData(p.initializer));
  if (ts.isBinaryExpression(node)) return ["+", "-", "*", "/", "%"].includes(node.operatorToken.getText()) &&
    chartData(node.left) && chartData(node.right);
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return false;
  if (/^Math\.(ceil|floor|round|abs|min|max)$/.test(node.expression.getText())) return node.arguments.every(chartData);
  const [fn] = node.arguments;
  return node.expression.name.text === "map" && chartData(node.expression.expression) &&
    node.arguments.length === 1 && ts.isArrowFunction(fn) && fn.parameters.every(p =>
      ts.isIdentifier(p.name) && !p.initializer && !p.dotDotDotToken) && !ts.isBlock(fn.body) && chartData(fn.body);
}

function optionalChart(node: ts.JsxOpeningElement | ts.JsxSelfClosingElement) {
  if (!ts.isJsxSelfClosingElement(node) || !ts.isJsxElement(node.parent) ||
      !["Box", "Row"].includes(node.parent.openingElement.tagName.getText())) return false;
  const seen = new Set<string>();
  for (const prop of node.attributes.properties) {
    if (!ts.isJsxAttribute(prop) || !prop.initializer) return false;
    const name = prop.name.getText(), v = prop.initializer;
    if (seen.has(name)) return false;
    seen.add(name);
    if (name === "data") {
      if (!ts.isJsxExpression(v) || !v.expression || !chartData(v.expression)) return false;
    } else if (!["type", "xKey", "yKey", "unit", "key"].includes(name) || !ts.isStringLiteral(v) ||
        !v.text.trim() || (name === "type" && !["bar", "line", "pie", "scatter"].includes(v.text))) return false;
  }
  return ["type", "data", "xKey", "yKey"].every(k => seen.has(k));
}

export function compile(source: string, binding?: UiProgram["binding"], supported = names): UiProgram {
  assert(source.length <= 16000, "交互区过长");
  assert(!binding || (binding.ref && binding.revision), "缺少数据版本");
  assert(supported.every(tag => names.includes(tag)), "不支持的组件清单");
  assert(!/@jsx\b|@jsx(?:ImportSource|Runtime|Frag)\b/i.test(source), "不支持自定义 JSX 配置");
  const ast = ts.createSourceFile("block.jsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JSX);
  const options = { allowJs: true, noLib: true, noResolve: true, types: [] };
  const project = ts.createProgram([ast.fileName], options, {
    getSourceFile: file => file === ast.fileName ? ast : undefined,
    fileExists: file => file === ast.fileName,
    readFile: () => undefined,
    writeFile: () => {},
    getDefaultLibFileName: () => "",
    getCurrentDirectory: () => "",
    getCanonicalFileName: file => file,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => "\n",
  });
  assert(!project.getSyntacticDiagnostics().length, "JSX 语法不完整");
  const checker = project.getTypeChecker();
  const changes: [number, number, string][] = [];
  const edit = (node: ts.Node, replacement: string) => changes.push([node.getStart(), node.end, replacement]);
  const declarations = new Map<string, ts.FunctionDeclaration | ts.ArrowFunction | ts.FunctionExpression>();
  const used = new Set<string>();
  const missing = new Set<string>();
  const charts: (ts.JsxOpeningElement | ts.JsxSelfClosingElement)[] = [];
  const hooks: ts.CallExpression[] = [];
  const setters = new Set<ts.Symbol>();
  let unboundData = false;
  const dataParams = new Set<ts.Node>();
  for (const statement of ast.statements) {
    if (ts.isImportDeclaration(statement)) {
      const clause = statement.importClause;
      const bindings = clause?.namedBindings;
      assert(statement.moduleSpecifier.getText().slice(1, -1) === "react" && clause &&
        (!clause.name || clause.name.text === "React") && (!bindings || (ts.isNamedImports(bindings) &&
        bindings.elements.every(e => !e.propertyName && ["useState", "useMemo"].includes(e.name.text)))),
        "仅支持 React、useState 和 useMemo 的直接导入");
      edit(statement, "");
      continue;
    }
    if (ts.isEmptyStatement(statement)) continue;
    if (ts.isFunctionDeclaration(statement) && statement.name) {
      declarations.set(statement.name.text, statement);
      for (const m of statement.modifiers ?? []) {
        assert([ts.SyntaxKind.ExportKeyword, ts.SyntaxKind.DefaultKeyword].includes(m.kind));
        edit(m, "");
      }
    } else if (ts.isVariableStatement(statement) && (statement.declarationList.flags & ts.NodeFlags.Const)) {
      for (const m of statement.modifiers ?? []) {
        assert(m.kind === ts.SyntaxKind.ExportKeyword);
        edit(m, "");
      }
      for (const d of statement.declarationList.declarations) {
        assert(ts.isIdentifier(d.name) && d.initializer && (ts.isArrowFunction(d.initializer) ||
          ts.isFunctionExpression(d.initializer)), "顶层仅支持函数定义");
        declarations.set(d.name.text, d.initializer);
      }
    } else throw new UiError("顶层仅支持组件和辅助函数");
  }

  let nodes = 0;
  function inspect(n: ts.Node) {
    assert(++nodes <= 6000, "交互区过于复杂");
    assert(![ts.SyntaxKind.ImportKeyword, ts.SyntaxKind.AsyncKeyword, ts.SyntaxKind.AwaitExpression,
      ts.SyntaxKind.ThisKeyword, ts.SyntaxKind.YieldExpression].includes(n.kind), "不支持异步或动态加载");
    if (ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n)) assert(!n.asteriskToken, "不支持生成器");
    if (ts.isIdentifier(n)) {
      if (n.text === "data" && (ts.isPropertyAccessExpression(n.parent) || ts.isElementAccessExpression(n.parent)) &&
          n.parent.expression === n) {
        const origin = checker.getSymbolAtLocation(n)?.valueDeclaration;
        if (!origin) unboundData = true;
        else if (ts.isBindingElement(origin) && ts.isParameter(origin.parent.parent)) dataParams.add(origin.parent.parent);
      }
      assert(!denied.has(n.text) && !n.text.startsWith("__"), "不支持的标识符");
      if (n.text === "React") {
        assert(ts.isPropertyAccessExpression(n.parent) && ["useState", "useMemo"].includes(n.parent.name.text));
      }
      if (n.text === "useState" || n.text === "useMemo") {
        const expr = ts.isPropertyAccessExpression(n.parent) ? n.parent : n;
        assert(ts.isCallExpression(expr.parent) && expr.parent.expression === expr &&
          (expr === n || expr.getText() === "React." + n.text), "Hook 必须直接调用");
        if (n.text === "useState") hooks.push(expr.parent);
      }
    }
    if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) {
      const tag = n.tagName.getText();
      used.add(tag);
      if (!supported.includes(tag) && !native.includes(tag) && (!/^[A-Z]\w*$/.test(tag) ||
        !checker.getSymbolAtLocation(n.tagName)?.valueDeclaration)) {
        missing.add(tag);
        if (tag === "Chart") charts.push(n);
      }
      const props = new Map<string, ts.JsxAttribute["initializer"]>();
      for (const attr of n.attributes.properties) {
        assert(ts.isJsxAttribute(attr), "不支持展开组件属性");
        const name = attr.name.getText();
        assert(!props.has(name), "不支持重复的组件属性");
        props.set(name, attr.initializer);
        if (tag === "Chart") assert(["key", "type", "data", "xKey", "yKey", "unit"].includes(name),
          "不支持该图表属性");
      }
      if (tag === "Table" || (tag === "Metric" && ["datasetRef", "aggregate", "filters"].some(k => props.has(k)))) {
        const ref = props.get("datasetRef");
        assert(binding && ref && ts.isStringLiteral(ref) && ref.text === binding.ref, "该组件缺少数据授权");
        if (tag === "Metric") assert(binding.ref === "result" && props.has("aggregate") && !props.has("value"),
          "不支持该指标查询");
      }
    }
    ts.forEachChild(n, inspect);
  }
  for (const st of ast.statements) if (!ts.isImportDeclaration(st)) inspect(st);
  if (missing.size) {
    assert(missing.size === 1 && charts.length && charts.every(optionalChart) &&
      (used.has("Slider") || used.has("Select")) && (used.has("Metric") || used.has("Progress")),
      "当前版本暂不支持 " + [...missing].join("、").slice(0, 60));
    // Check the entire input before removing the node. Its props must never execute.
    for (const chart of charts) edit(chart, "{null}");
  }
  const roots = [...declarations].filter(([name]) => /^[A-Z]/.test(name) && !used.has(name));
  assert(roots.length === 1 && !names.includes(roots[0][0]), "需要一个明确的根组件");
  const [root, fn] = roots[0];
  assert(binding || (!unboundData && !fn.parameters.some(p => dataParams.has(p))),
    "交互区使用了数据，但没有声明数据引用");
  if (binding && unboundData && !fn.parameters.length && ts.isFunctionDeclaration(fn)) {
    changes.push([fn.parameters.pos, fn.parameters.pos, "{data}"]);
  }
  assert(hooks.length <= 16, "状态数量超限");
  for (const hook of hooks) {
    const d = hook.parent;
    const fail = "useState 仅限根组件顶层，且须在提前返回之前";
    assert(ts.isVariableDeclaration(d) && d.initializer === hook && ts.isArrayBindingPattern(d.name) &&
      d.name.elements.length === 2 && d.name.elements.every(x => ts.isBindingElement(x) && ts.isIdentifier(x.name) &&
      !x.dotDotDotToken && !x.initializer) && hook.arguments.length === 1 && ts.isVariableDeclarationList(d.parent) &&
      (d.parent.flags & ts.NodeFlags.Const) && ts.isVariableStatement(d.parent.parent) &&
      d.parent.parent.parent === fn.body && ts.isBlock(fn.body), fail);
    for (const st of fn.body.statements) {
      if (st === d.parent.parent) break;
      assert(ts.isVariableStatement(st) || ts.isFunctionDeclaration(st), fail);
    }
    const setter = d.name.elements[1] as ts.BindingElement;
    const symbol = checker.getSymbolAtLocation(setter.name);
    if (symbol) setters.add(symbol);
  }
  function fold(n: ts.Node) {
    if (ts.isJsxAttribute(n) && n.name.getText() === "onChange" && n.initializer &&
        ts.isJsxExpression(n.initializer) && ["Slider", "Select", "Tabs"].includes(n.parent.parent.tagName.getText())) {
      const cb = n.initializer.expression;
      if (cb && ts.isArrowFunction(cb) && cb.parameters.length === 1 && ts.isCallExpression(cb.body)) {
        const p = cb.parameters[0];
        const call = cb.body;
        const symbol = checker.getSymbolAtLocation(call.expression);
        if (!p.initializer && !p.dotDotDotToken && ts.isIdentifier(p.name) && !call.questionDotToken &&
            ts.isIdentifier(call.expression) && symbol && setters.has(symbol) && call.arguments.length === 1 &&
            ts.isIdentifier(call.arguments[0]) && call.arguments[0].text === p.name.text) edit(cb, call.expression.text);
      }
    }
    ts.forEachChild(n, fold);
  }
  fold(ast);
  for (const [a, b, replacement] of changes.sort(([a], [b]) => b - a)) source = source.slice(0, a) + replacement + source.slice(b);
  try {
    const {outputText: code, diagnostics} = ts.transpileModule(source, {
      fileName: ast.fileName,
      reportDiagnostics: true,
      compilerOptions: {
        target: ts.ScriptTarget.ES2022, allowJs: true, module: ts.ModuleKind.ESNext,
        moduleDetection: ts.ModuleDetectionKind.Legacy, jsx: ts.JsxEmit.React,
        jsxFactory: "__h", jsxFragmentFactory: "Box", removeComments: true,
      },
    });
    assert(!diagnostics?.some(d => d.category === ts.DiagnosticCategory.Error) && code.length <= 32000);
    return {version: 1, source: `(__api)=>{
const {__h,React,useMemo,useState,time,${supported.join(",")}} = __api;
${code}
return ${root}; }`, slots: hooks.length, binding, ...(charts.length ? {omittedChart: true} : {})};
  } catch { throw new UiError("无法编译这段 JSX"); }
}

export function parseAnswer(raw: string, grant?: UiProgram["binding"], supported = names,
  stream?: { final: boolean; compiled: Map<string, UiProgram>; textOnly?: boolean }): UiAnswer {
  const blocks: NonNullable<UiAnswer["blocks"]> = [];
  if (stream && !stream.final) raw = raw.replace(/(^|[\r\n]) {0,3}(?:`+|~+)[^\r\n]*$/, "$1");
  let offset = 0, count = 0;
  function markdown(end: number) {
    const text = raw.slice(offset, end).trim();
    if (text) blocks.push({kind: "markdown", text});
  }
  for (const node of fromMarkdown(raw).children) {
    if (node.type !== "code" || node.lang?.toLowerCase() !== "aibot-ui" || !node.position) continue;
    const {start, end} = node.position;
    const src = raw.slice(start.offset, end.offset);
    const fence = /^(?:`{3,}|~{3,})/.exec(src)?.[0];
    if (!fence) continue;
    markdown(start.offset!);
    offset = end.offset!;
    const blockId = "ui-" + ++count;
    if (stream?.textOnly || count > 4) continue;
    const header = node.meta ?? "";
    let title = /(?:^|\s)title="([^"\r\n]{1,60})"/.exec(header)?.[1] ?? "交互试算";
    try {
      const close = /[\n\r] {0,3}(`+|~+)[\t ]*$/.exec(src)?.[1];
      const complete = !stream || stream.final || end.offset! < raw.length;
      if (!complete || (!close && stream && !stream.final)) {
        blocks.push({kind: "interactive", blockId, title, pending: true});
        continue;
      }
      assert(/^(?:(?:data|title)="[^"\r\n]{1,60}"(?:\s+|$)){0,2}$/.test(header), "区块声明不受支持");
      const args = new Map<string, string>();
      for (const [, name, value] of header.matchAll(/(data|title)="([^"]+)"/g)) {
        assert(!args.has(name), "不支持重复的区块声明");
        args.set(name, value);
      }
      title = args.get("title") ?? title;
      const ref = args.get("data");
      if (ref && ref !== grant?.ref) {
        blocks.push({kind: "interactive", blockId, title, issue: "该回答无权访问指定数据"});
        continue;
      }
      assert(close?.startsWith(fence), "回答未完成，未运行交互区");
      const binding = ref ? grant : undefined;
      const key = JSON.stringify([supported, binding?.ref, binding?.revision, binding?.sourceMessageId, src]);
      const program = stream?.compiled.get(key) ?? compile(node.value, binding, supported);
      stream?.compiled.set(key, program);
      blocks.push({kind: "interactive", blockId, title, program});
    } catch (e) {
      blocks.push({kind: "interactive", blockId, title, issue: e instanceof UiError ? e.message : "编译失败",
        ...(stream?.final ? {retry: grant ? {revision: grant.revision} : {}} : {})});
    }
  }
  markdown(raw.length);
  const text = blocks.map(b => b.kind === "markdown" ? b.text : "").filter(Boolean).join("\n\n");
  return {blocks, text: !text && count ? stream && !stream.final ? "正在生成交互回答…" : "此回答缺少可用的文字结论。" : text};
}
