import { createHash } from "node:crypto";
import { z } from "zod";
import { observationScript, type ObservationRequest } from "./form-observation.ts";
import { acknowledgeWrite, hasPendingWrites, reserveWrite } from "./pending-write.ts";

const selector = z.string().trim().min(1).max(512);
const label = z.string().trim().min(1).max(80);
const recordId = z.string().trim().min(1).max(128);
const inspect = z.object({
  scope: selector, labels: z.array(label).max(16).optional(), recordId: recordId.optional(), table: z.boolean().optional(),
}).strict().describe("Read one CSS container. Use table for visible rows, explicit totals and labelled filters. Use exact labels for form values. Verify a single record by exact ID.");
const field = z.object({ scope: selector, label }).strict().describe("One CSS container and exact label of the control selected by selector.");
const checkpoint = z.object({
  action: z.enum(["create", "update", "transition"]), scope: selector, button: label, recordId: recordId.optional(),
  expectedStatus: label.optional().describe("For transitions, the exact new status to verify in the list by record ID."),
  fields: z.array(z.object({ label, expected: z.string().max(4000) }).strict()).min(1).max(16),
}).strict().describe("Before saving or changing state, give one form CSS scope, exact button text, expected values and existing record ID. One confirmation per click. Verify the resulting record separately.");
const schemas = new Map<string, Record<string, z.ZodType>>([
  ["agent_browser_snapshot", { inspect }], ["agent_browser_click", { checkpoint, field }],
  ...["fill","type","select","upload","check","uncheck"].map(verb => ["agent_browser_" + verb, { field }] as const),
] as const);

const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const textOf = (v: unknown) => object(v) && Array.isArray(v.content) && typeof v.content[0]?.text === "string" ? String(v.content[0].text) : "";
const reply = (text: string, isError = false) => ({ ...(isError ? { isError } : {}), content: [{ type: "text", text }] });
const reasons = new Map([
  ["invalid_selector","定位表达式无效，请检查 CSS 或重新读取页面"],
  ["scope_not_unique","未找到唯一的可见检查范围"],
  ["target_missing","找不到可见的操作目标，请重新读取页面"],
  ["target_disabled","目标不可操作，请核对当前页面状态"],
  ["target_not_unique","目标定位不唯一，请缩小范围"],
  ["outside_scope","目标不在指定范围内"],
  ["field_missing_or_ambiguous","字段缺失或同名字段不唯一"],
  ["protected_field","不能读取敏感字段"],
  ["shared_control","多个字段指向同一控件"],
  ["field_too_long","字段内容过长，无法核验"],
  ["table_not_unique","未找到唯一的列表"],
  ["ambiguous_columns","表格列无法一一对应"],
  ["record_not_unique","单号缺失、不唯一或不匹配"],
  ["mixed_records","范围内混有多个表单或记录"],
  ["observation_failed","无法读取页面状态，请刷新快照或交给用户"],
]);
function blocked(reason:string, code = "form_check") {
  const structuredContent = { source:"ai_bot", code, executed:false };
  return { ...reply("AI Bot 安全检查 [" + code + "]：" + reason + "。未执行该操作。请勿改用脚本、按键或重建绕过检查。", true), structuredContent };
}
function observationFailure(data: Record<string, unknown> | undefined) {
  const code = typeof data?.error === "string" && reasons.has(data.error) ? data.error : "observation_failed";
  return blocked(reasons.get(code)!,code);
}
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
const normalize = (s: string) => s.trim().replace(/\s+/g," ");
const fieldDigest = (scope: string, fields: { label: string; value: string }[]) =>
  digest(JSON.stringify([scope, fields.map(f => [f.label, f.value]).sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0)]));
const required = ["标题", "描述", "附件", "提出人", "责任人", "严重程度"];
const ticketPage = /(?:^|[./#?&=_-])(?:newbug|cloudreq)(?=$|[./#?&=_:-])/i;
const mutation = /^agent_browser_(?:click|fill|type|select|upload|check|uncheck|press|eval|drag|drag_and_drop|dialog_accept)$/;
const checked = new WeakSet<object>();
const observedRefs = new WeakMap<object,string>();
export const observationRef = (request: unknown) => object(request) ? observedRefs.get(request) : undefined;
function approvedRequest<T extends object>(request: T) {
  checked.add(request);
  return request;
}

export function uncheckedFormAction(request: unknown, name: string, url: string) {
  if (!object(request) || checked.has(request) || !ticketPage.test(url)) return false;
  const args = object(request.arguments) ? request.arguments : {};
  return mutation.test(name) || name === "agent_browser_reload" || args.action === "reload" || args.accept === true;
}

export const formWarning = "CloudReq / newbug 需要先按字段检查页面。请用 snapshot.inspect 和 field，保存或流转用 click.checkpoint。禁止脚本、快捷键和刷新。";

const formResult = z.object({
  origin: z.string(),
  fields: z.array(z.object({ label, value:z.string().max(4000), readonly:z.boolean(), selected:z.boolean() })),
  ticket:z.boolean(), button:z.string().nullable(), recordId:z.string().nullable(), submit:z.boolean(), navigate:z.boolean(), path:z.string().optional(),
});

export function formTools(result: unknown) {
  if (!object(result) || !Array.isArray(result.tools)) return result;
  return { ...result, tools: result.tools.map(tool => {
    const additions = schemas.get(tool?.name);
    if (!additions || !object(tool.inputSchema)) return tool;
    const properties = Object.fromEntries(Object.entries(additions).map(([name,schema]) => {
      const { $schema: _schema, ...body } = z.toJSONSchema(schema);
      return [name,body];
    }));
    const description = tool.name === "agent_browser_click"
      ? "On protected pages use a unique CSS selector or a verified snapshot ref for list navigation only. Bind field edits by CSS and field. Confirm writes by CSS and checkpoint. No coordinates, scripts or key shortcuts there. Otherwise: " + (tool.description ?? "")
      : tool.description;
    return { ...tool, description, inputSchema:{ ...tool.inputSchema, properties:{ ...tool.inputSchema.properties, ...properties } } };
  }) };
}

function parsedResult(result: unknown) {
  if (!object(result) || result.isError) return;
  try {
    const data: unknown = JSON.parse(textOf(result));
    const parsed: unknown = typeof data === "string" ? JSON.parse(data) : data;
    if (object(parsed)) return parsed;
  } catch { return; }
}

type LookupRef = (session:string,ref:string)=>{role:string;name:string;inFrame:boolean}|undefined;

export class FormWorkflow {
  readonly #lookupRef?: LookupRef;

  private readonly writeDir?: string;
  readonly #personalCurrent?: () => boolean;
  constructor(lookupRef?: LookupRef, writeDir?: string, personalCurrent?: () => boolean) {
    this.writeDir = writeDir;
    this.#lookupRef = lookupRef;
    this.#personalCurrent = personalCurrent;
  }
  personalLease(current: () => boolean): FormWorkflow {
    return new FormWorkflow(this.#lookupRef, this.writeDir, current);
  }
  hasPendingWork(ignoreTemporaryChrome = false): boolean {
    return this.#busy.size > 0 || this.#pending.size > 0 || this.#editing.size > 0 || !!this.writeDir && hasPendingWrites(this.writeDir, ignoreTemporaryChrome);
  }
  readonly #editing = new Set<string>();
  readonly #states = new Map<string, { status: string; at: number }>();
  readonly #tickets = new Set<string>();
  readonly #attempts = new Map<string, number>();
  readonly #busy = new Set<string>();
  readonly #lists = new Map<string, { at:number; titles:Set<string>; filter?:string; complete:boolean }>();
  readonly #pending = new Map<string, { title:string; owner:string; at:number }>();

  #readList(session:string, data:Record<string,unknown>, id?:string) {
    const table = z.object({
      origin:z.string(), headers:z.array(z.string()), rows:z.array(z.array(z.string())), partial:z.boolean(),
      filters:z.array(z.object({label:z.string(),value:z.string()})),
    }).safeParse(data);
    if (!table.success) return;
    const { origin, headers, rows, filters, partial } = table.data;
    const scope = digest(JSON.stringify([session,origin]));
    const title = headers.findIndex(h=>/^(标题|缺陷标题|问题标题)$/.test(h));
    const owner = headers.indexOf("责任人"), status = headers.indexOf("状态");
    if (title < 0) { this.#lists.delete(scope); return; }
    const titles = new Set(rows.map(row=>digest(normalize(row[title]).toLowerCase())));
    if (id) {
      const record = digest(JSON.stringify([scope,id]));
      this.#states.delete(record);
      if (rows.length === 1 && status >= 0 && rows[0][status]) {
        if (this.#states.size >= 256) this.#states.delete(this.#states.keys().next().value!);
        this.#states.set(record, { status:normalize(rows[0][status]), at:Date.now() });
      }
      if (this.writeDir && rows.length === 1 && status >= 0 && rows[0][status] && owner >= 0 &&
          acknowledgeWrite(this.writeDir, ["record", origin, id], digest(JSON.stringify([scope, normalize(rows[0][title]), normalize(rows[0][owner]), normalize(rows[0][status])])))) {
        return "已按单号核对标题、责任人和目标状态，请报告实际结果。";
      }
      const pending = this.#pending.get(scope);
      if (!pending && rows.length === 1 && owner >= 0 && status >= 0 && rows[0][status] && this.writeDir) {
        const titleHash = digest(normalize(rows[0][title]).toLowerCase());
        const ownerHash = digest(normalize(rows[0][owner]));
        if (acknowledgeWrite(this.writeDir, ["create", origin, titleHash], digest(scope + ownerHash))) {
          return "已按单号核对标题、责任人和状态，请报告实际结果。";
        }
      }
      if (!pending) return;
      const match = rows.length === 1 && titles.has(pending.title) && owner >= 0 &&
        digest(normalize(rows[0][owner])) === pending.owner && status >= 0 && !!rows[0][status];
      if (match) {
        if (this.writeDir) acknowledgeWrite(this.writeDir, ["create", origin, pending.title], digest(scope + pending.owner));
        this.#pending.delete(scope);
      }
      return match ? "编号、标题、责任人及状态在同一行可见，请按该行实际状态汇报。"
        : "此行未能核实新建结果。请报告待核对项，勿重建或继续流转。";
    }
    const filter = filters.find(f=>f.label === "标题" && f.value);
    const narrowed = filters.some(f=>["状态","责任人","提出人"].includes(f.label) && f.value && !/^(全部|所有)$/.test(f.value));
    if (this.#lists.size >= 256) this.#lists.delete(this.#lists.keys().next().value!);
    this.#lists.set(scope,{ at:Date.now(), titles, complete:!partial && !narrowed, filter:filter && digest(normalize(filter.value).toLowerCase()) });
    return partial || narrowed ? "存在未检查的分页或筛选，不能排除重复单。" : "仅覆盖本次筛选范围。";
  }

  async call(session: string, chrome: boolean, params: unknown, rpc: (request:unknown) => Promise<unknown>) {
    if (!object(params) || typeof params.name !== "string") return rpc(params);
    const name = params.name;
    const args = object(params.arguments) ? params.arguments : {};
    const { inspect: read, checkpoint: commit, field: binding, ...input } = args;
    const tab = JSON.stringify([session,input.tab ?? "active"]);
    const tracked = this.#tickets.has(tab);
    const observe = async (query: ObservationRequest) => {
      const script = observationScript(query);
      const request = approvedRequest({ name:"agent_browser_eval", arguments: chrome
        ? { expression: script, world:"isolated", tab:input.tab } : { script, timeoutMs:5000 } });
      if (query.ref) observedRefs.set(request,query.ref);
      const data = parsedResult(await rpc(request));
      if (data?.ticket === true) this.#tickets.add(tab);
      if (data?.ticket === false) this.#tickets.delete(tab);
      return data;
    };
    if (read !== undefined) {
      if (this.#busy.has(session)) return blocked("上一项表单操作尚未结束","busy");
      const query = inspect.safeParse(read);
      if (name !== "agent_browser_snapshot" || !query.success || commit !== undefined || binding !== undefined ||
          Object.keys(input).some(key=>key !== "tab")) return blocked("请单独指定 inspect 和可选的 tab");
      const { scope, labels = [], ...options } = query.data;
      const data = await observe({scope, labels, ...options});
      if (this.#personalCurrent?.() === false) return blocked("临时 Chrome 连接已失效","session_changed");
      if (!data || data.error) return observationFailure(data);
      if (JSON.stringify(data).length > 15500) return blocked("结果过大，请按单号或少量字段读取");
      let verification = options.table ? this.#readList(session,data,options.recordId) : undefined;
      if (!options.table && options.recordId && this.writeDir) {
        const detail = formResult.safeParse(data);
        if (detail.success && data.detail === true && detail.data.recordId === options.recordId) {
          const { origin, fields } = detail.data;
          const scope = digest(JSON.stringify([session,origin]));
          if (acknowledgeWrite(this.writeDir, ["record", origin, options.recordId], fieldDigest(scope, fields)))
            verification = "已按单号核对只读详情中的全部修改字段，请报告实际结果。";
        }
      }
      const { origin: _origin, ...visible } = data;
      const text = JSON.stringify({ ...visible, verification });
      return reply(text);
    }
    if (this.#busy.has(session) && (mutation.test(name) || /_(open|navigate|reload|tabs|close|dialog|dialog_dismiss)$/.test(name))) return blocked("上一项表单操作尚未结束","busy");
    if (tracked && (name === "agent_browser_reload" || input.action === "reload" || input.submit ||
        name === "agent_browser_eval" || name === "agent_browser_press" || input.accept === true)) {
      return blocked("缺陷页请使用字段和按钮操作。保存后按新单号查列表，勿刷新临时表单","unsafe_action");
    }
    if (commit !== undefined || binding !== undefined || tracked && mutation.test(name)) {
      this.#busy.add(session);
      try {
        const button = name === "agent_browser_click";
        const check = commit === undefined ? undefined : checkpoint.safeParse(commit);
        const control = binding === undefined ? undefined : field.safeParse(binding);
        const ref = typeof input.ref === "string" && /^@?e\d+$/.test(input.ref) ? input.ref : undefined;
        if (input.ref !== undefined && (!chrome || !ref || input.selector !== undefined || !button || check || control))
          return blocked("该操作需要唯一的 CSS 定位，不能使用此引用","ref_requires_selector");
        const css = selector.safeParse(ref ?? input.selector);
        const legacyRef = !chrome && css.success && /^@e\d+$/.test(css.data);
        const known = legacyRef ? this.#lookupRef?.(session,css.data) : undefined;
        if (legacyRef && (!known?.name || known.inFrame || !button || check || control || !/^(button|link|tab)$/.test(known.role)))
          return blocked("引用已失效或无法安全核验，请重新读取快照并使用唯一 CSS 定位","ref_requires_selector");
        if (!css.success || !schemas.has(name) || name === "agent_browser_snapshot" || check && (!button || !check.success || control) ||
            control && !control.success || !check && !control && !button ||
            ["x","y","point","submit"].some(key=>input[key] !== undefined && input[key] !== false) ||
            input.clickCount !== undefined && input.clickCount !== 1 || input.button !== undefined && input.button !== "left" ||
            name === "agent_browser_type" && /[\r\n]/.test(String(input.text))) return blocked("请提供唯一 CSS selector 和准确的 field 或 checkpoint");
        const goal = check?.data;
        if (goal && goal.action !== "create" && !goal.recordId) return blocked("保存现有单据或流转时需要记录编号","record_required");
        const labels = goal ? goal.fields.map(f=>f.label) : control ? [control.data.label] : [];
        const query = { scope:goal?.scope ?? control?.data.scope ?? css.data, labels, ref,
          snapshotTarget:known && {role:known.role,name:known.name},
          navigation:!goal && !control, selector:ref || known ? undefined : css.data, recordId:goal?.recordId };
        const data = await observe(query);
        const observation = formResult.safeParse(data);
        if (!observation.success || data?.error) return observationFailure(data);
        const page = observation.data;
        if (control && (!page.fields[0]?.selected || page.fields[0].readonly)) return blocked("字段标签与控件不符或字段只读","field_unavailable");
        if (!goal && button && (page.submit || (!control && !page.navigate) ||
            /保存|新建并|确定|提交|走单|转入|分析|删除|确认|完成|流转|重建|save|submit|delete|confirm/i.test(page.button ?? ""))) {
          return blocked("未确认是安全的导航入口。保存和流转需 checkpoint 核验并逐次确认","checkpoint_required");
        }
        if ((!ref && !page.path) || JSON.stringify(data) !== JSON.stringify(await observe(query)))
          return blocked("页面已变化，请重新读取并核对操作目标","target_changed");
        if (this.#personalCurrent?.() === false) return blocked("临时 Chrome 连接已失效","session_changed");
        if (goal) {
          const ticket = tracked || page.ticket;
          if (page.button !== goal.button || (goal.action === "create" ? !!(goal.recordId || page.recordId) : !goal.recordId || page.recordId !== goal.recordId)) return blocked("操作与按钮或记录编号不一致","checkpoint_mismatch");
          if (ticket && required.some(l => !labels.includes(l) || l !== "附件" && !goal.fields.find(f=>f.label === l)?.expected.trim())) return blocked("缺陷单必须核对标题、描述、附件、提出人、责任人和严重程度");
          if (new Set(labels).size !== labels.length || page.fields.length !== labels.length || goal.fields.some(({label,expected},i)=>
            page.fields[i]?.label !== label || page.fields[i].value !== normalize(expected))) return blocked("字段回读与预期不符，请对照原请求逐项检查","field_mismatch");
          const scope = digest(JSON.stringify([session,page.origin]));
          const key = digest(JSON.stringify([scope,goal.action,goal.recordId,goal.action === "create"
            ? normalize(goal.fields.find(f=>/^(标题|title)$/i.test(f.label))?.expected ?? JSON.stringify(goal.fields)).toLowerCase()
            : [goal.button,goal.fields]]));
          const now = Date.now();
          for (const [id, at] of this.#attempts) if (now - at >= 86400000) this.#attempts.delete(id);
          if (this.#attempts.has(key)) return blocked("此前已尝试相同操作，结果可能已经生效。按单号回查并列出所有受影响记录","already_attempted");
          if (this.#attempts.size >= 2048) return blocked("待核对的操作过多");
          if (ticket && this.#pending.has(scope)) return blocked("此前新建的单据尚未按单号查证，请先在列表回查所有受影响的单据");
          if (ticket && goal.action !== "create" && this.writeDir) {
            const title = page.fields.find(f => f.label === "标题")!.value;
            const owner = page.fields.find(f => f.label === "责任人")!.value;
            const record = digest(JSON.stringify([scope,goal.recordId]));
            const prior = this.#states.get(record);
            if (goal.action === "transition" && (!goal.expectedStatus || !prior || now - prior.at > 600000 || prior.status === normalize(goal.expectedStatus)))
              return blocked("请先按单号读取列表中的原状态，再提供不同的流转目标状态 expectedStatus。","status_required");
            const receipt = goal.action === "transition" ? digest(JSON.stringify([scope, title, owner, normalize(goal.expectedStatus!)])) : fieldDigest(scope,page.fields);
            if (!reserveWrite(this.writeDir, ["record", page.origin, goal.recordId], receipt, !!this.#personalCurrent))
              return blocked("该单据有待核实的操作或无法保存操作记录。请用原账号按单号回查只读详情或目标状态，勿重发。","already_attempted");
            this.#states.delete(record);
          }
          if (ticket && goal.action === "create") {
            const list = this.#lists.get(scope);
            const title = digest(page.fields.find(f=>f.label === "标题")!.value.toLowerCase());
            if (list?.titles.has(title)) return blocked("列表中已有同标题记录，请先核对旧单并说明影响","duplicate_title");
            if (!list?.complete || now - list.at > 600000 || list.filter && list.filter !== title) return blocked("请先用 snapshot.inspect 在同一站点按标题查重，核对筛选条件并取得完整结果");
            const owner = digest(page.fields.find(f=>f.label === "责任人")!.value);
            // A generic form has no trusted account identifier. Serialize same-title creates across profiles on this origin.
            if (this.writeDir && !reserveWrite(this.writeDir, ["create", page.origin, title], digest(scope + owner), !!this.#personalCurrent)) {
              return blocked("同标题建单待核实或无法保存操作记录。请用原账号按标题、责任人和时间查找，再按单号核对。无法唯一确认时请用户接管，勿重发。","already_attempted");
            }
            this.#pending.set(scope,{ title, owner, at:now });
            this.#lists.delete(scope);
          }
          this.#attempts.set(key,now);
        }
        const result = await rpc(approvedRequest({ ...params, arguments:query.navigation && !ref ? { ...input, selector:page.path } : input })).catch(error => {
          if (!goal || error instanceof Error && ("status" in error || error.name === "AbortError")) throw error;
          return null;
        });
        if (!goal) {
          if (control && page.ticket && object(result) && !result.isError) this.#editing.add(session);
          return result;
        }
        this.#editing.delete(session);
        if (!object(result) || result.isError || !Array.isArray(result.content)) return {
          ...reply("AI Bot 已尝试提交，操作结果未知。请按单号回查所有受影响记录，勿重试或新建。",true),
          structuredContent:{source:"ai_bot",code:"write_unknown",executed:null},
        };
        const note = "本次已尝试操作，业务结果待核实。按单号核对同一记录的标题、责任人和状态，报告旧单和未解决项。不要重发或另建。";
        return { ...result, content:[{ type:"text", text:note },...result.content] };
      } finally { this.#busy.delete(session); }
    }
    const result = await rpc(params);
    const evidence = textOf(result);
    if (evidence.includes(formWarning) || ticketPage.test(String(input.url)) ||
        /_(open|navigate|get_url|status)$/.test(name) && ticketPage.test(evidence) || evidence.includes("提出人") && evidence.includes("责任人")) this.#tickets.add(tab);
    else if (["agent_browser_open","agent_browser_navigate"].includes(name) && /^https?:\/\//.test(String(input.url)) && object(result) && !result.isError) this.#tickets.delete(tab);
    if (object(result) && result.isError && evidence === formWarning)
      return blocked("当前页面需要表单检查，请重新读取快照，核对控件后再操作","inspection_required");
    return result;
  }
}
