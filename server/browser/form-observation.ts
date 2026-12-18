export interface ObservationRequest {
  scope: string;
  labels: string[];
  recordId?: string;
  selector?: string;
  table?: boolean;
}

export function observationScript(request: ObservationRequest) {
  return String.raw`(() => {
    const {scope, labels, selector, table, recordId} = ` + JSON.stringify(request) + String.raw`;
    const clean = value => String(value ?? "").replace(/\s+/g," ").trim();
    const visible = el => {
      if (el.closest('[hidden],[inert],[aria-hidden=true]')) return false;
      const style = getComputedStyle(el);
      return style.display !== "none" && style.visibility !== "hidden" && (!el.checkVisibility || el.checkVisibility());
    };
    const all = (root, css) => Array.from(root.querySelectorAll(css)).filter(visible);
    const text = el => clean(el.innerText ?? el.textContent);
    const fail = error => ({error});
    const roots = all(document, scope);
    if (roots.length !== 1 || roots[0] === document.body || roots[0] === document.documentElement) return fail("scope_not_unique");
    const root = roots[0];
    const origin = location.origin;
    const ticket = /(?:^|[./#?&=_-])(?:newbug|cloudreq)(?=$|[./#?&=_:-])/i.test(location.href) || (text(root).includes("提出人") && text(root).includes("责任人"));
    const target = selector ? all(document, selector) : [];
    if (selector && (target.length !== 1 || !root.contains(target[0]) || document.querySelectorAll(selector).length !== 1)) return fail("target_not_unique");
    const normal = s => clean(s).replace(/^[*＊]\s*|\s*[:：*＊]+$/g, "");
    const fields = [];
    for (const label of labels) {
      const controls = all(root, 'input:not([type=hidden]),textarea,select,[contenteditable=true],[role=combobox],[role=textbox],[data-field-label]');
      const matches = controls.filter(el => {
        const names = [el.getAttribute("aria-label"),el.getAttribute("data-field-label")];
        for (const l of el.labels ?? []) if (root.contains(l) && visible(l)) names.push(text(l));
        for (const id of (el.getAttribute("aria-labelledby") || "").split(" ")) {
          const l = document.getElementById(id);
          if (l && root.contains(l) && visible(l)) names.push(text(l));
        }
        const box = el.closest('[role=group],fieldset,[data-field],.form-item,.form-group,.el-form-item,.ant-form-item');
        if (box && root.contains(box) && all(box,"label,legend").length === 1) names.push(text(all(box,"label,legend")[0]));
        return names.map(normal).includes(label);
      });
      if (matches.length !== 1) return fail("field_missing_or_ambiguous");
      const el = matches[0];
      if (el.matches('[type=password],[autocomplete*=password],[autocomplete=one-time-code],[autocomplete^=cc-]') || /密码|密钥|验证码|password|secret|token/i.test(label)) return fail("protected_field");
      if (fields.some(f => f.el === el || f.el.contains(el) || el.contains(f.el))) return fail("shared_control");
      const value = el.tagName === "SELECT" ? Array.from(el.selectedOptions,text).join(", ") :
        el.type === "file" ? Array.from(el.files,f=>f.name).join(", ") :
        el.type === "checkbox" ? String(el.checked) : clean(el.value ?? text(el));
      if (value.length > 4000) return fail("field_too_long");
      const list = document.getElementById(el.getAttribute("aria-controls") || "");
      const option = list && target[0]?.matches('[role=option]') && list.contains(target[0]);
      fields.push({label,value,el,selected:el === target[0] || !!option,readonly:!!(el.disabled || el.readOnly || el.matches('[aria-readonly=true],[aria-disabled=true]'))});
    }
    const values = fields.map(({el,...f})=>f);
    if (table) {
      const tables = root.matches('table,[role=grid],[role=table]') ? [root] : all(root,'table,[role=grid],[role=table]');
      if (tables.length !== 1) return fail("table_not_unique");
      const grid = tables[0];
      const headers = all(grid,'thead th,[role=columnheader]').map(text);
      const rows = all(grid,'tbody tr,[role=row]').map(row => all(row,':scope > td,:scope > [role=cell],:scope > [role=gridcell]').map(text)).filter(cells=>cells.length);
      if (!headers.length || new Set(headers).size !== headers.length || rows.some(r => r.length !== headers.length)) return fail("ambiguous_columns");
      const columns = headers.map((h,i)=>/^(编号|单号|缺陷编号|问题编号|ID|Issue ID)$/i.test(h) ? i : -1).filter(i=>i>=0);
      const matched = recordId ? rows.filter(row => columns.length === 1 && row[columns[0]] === recordId) : rows;
      if (recordId && matched.length !== 1) return fail("record_not_unique");
      const page = all(root,'[role=navigation],nav,.pagination,[data-pagination],.el-pagination,.ant-pagination');
      const pager = page.length === 1 ? text(page[0]) : "";
      const totals = Array.from(pager.matchAll(/(?:共|合计)\s*(\d+)\s*条/g));
      const total = totals.length === 1 && Number(totals[0][1]) >= rows.length ? Number(totals[0][1]) : null;
      const capacity = pager.match(/每页\s*(\d+)\s*条|(\d+)\s*条\s*\/\s*页/);
      return {origin,ticket,headers,visibleRows:rows.length,total,pageSize:capacity ? Number(capacity[1] || capacity[2]) : null,filters:values,
        rows:matched.slice(0,20),partial:total === null || total !== matched.length || matched.length > 20};
    }
    const records = [root,...all(root,'[data-record-id]')].filter(el=>el.hasAttribute('data-record-id'));
    const ids = all(root,'[data-field-label="编号"],[data-field-label="单号"],[data-field-label="缺陷编号"],[aria-label="单号"],[aria-label="缺陷编号"]');
    const id = root.getAttribute("data-record-id") || (ids.length === 1 ? clean(ids[0].value ?? text(ids[0])) : null);
    if (ids.length > 1 || (ids.length && clean(ids[0].value ?? text(ids[0])) !== id) || (recordId && id !== recordId)) return fail("record_not_unique");
    if (records.some(el => el !== root) || all(root,'form,[role=form]').length > 1 || all(root,'table tbody tr').length > 1) return fail("mixed_records");
    const button = target[0]?.closest("button,[role=button],input[type=submit],input[type=button],a");
    return {origin,ticket,fields:values,recordId:id,button:button && root.contains(button) ? clean(text(button) || button.value || button.getAttribute('aria-label')) : null,
      submit:button?.type === "submit"};
  })()`;
}
