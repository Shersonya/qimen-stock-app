import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const rootDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_OUTPUT_PATH = join(rootDir, 'public', 'dragon-lab', 'index.html');

/**
 * Split a CSS selector list by top-level commas (ignoring commas inside (), [], or strings).
 */
function splitSelectorList(selectorText) {
  const parts = [];
  let current = '';
  let parenDepth = 0;
  let bracketDepth = 0;
  let quote = null;

  for (let i = 0; i < selectorText.length; i += 1) {
    const ch = selectorText[i];

    if (quote) {
      current += ch;
      if (ch === '\\' && i + 1 < selectorText.length) {
        current += selectorText[i + 1];
        i += 1;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }

    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }

    if (ch === '(') {
      parenDepth += 1;
      current += ch;
      continue;
    }

    if (ch === ')') {
      parenDepth = Math.max(0, parenDepth - 1);
      current += ch;
      continue;
    }

    if (ch === '[') {
      bracketDepth += 1;
      current += ch;
      continue;
    }

    if (ch === ']') {
      bracketDepth = Math.max(0, bracketDepth - 1);
      current += ch;
      continue;
    }

    if (ch === ',' && parenDepth === 0 && bracketDepth === 0) {
      if (current.trim()) {
        parts.push(current.trim());
      }
      current = '';
      continue;
    }

    current += ch;
  }

  if (current.trim()) {
    parts.push(current.trim());
  }

  return parts;
}

/**
 * Prefix a CSS selector list so it applies strictly under `scopeSelector` (e.g. `#rating`),
 * matching the semantics of `@scope (#rating) { ... }` in all browsers.
 */
function prefixSelectors(selectorText, scopeSelector) {
  const selectors = splitSelectorList(selectorText);
  const escapedScope = scopeSelector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const alreadyScopedRe = new RegExp(`^${escapedScope}(?:$|[\\s.:#>+~\\[])`);

  return selectors
    .map((sel) => {
      if (!sel) {
        return sel;
      }

      if (sel.includes(':scope')) {
        return sel.replace(/:scope\b/g, scopeSelector);
      }

      if (sel === '*') {
        return `:where(${scopeSelector}, ${scopeSelector} *)`;
      }

      if (sel.startsWith('::')) {
        return `${scopeSelector}${sel}, ${scopeSelector} ${sel}`;
      }

      if (alreadyScopedRe.test(sel)) {
        return sel;
      }

      return `${scopeSelector} ${sel}`;
    })
    .join(',');
}

/**
 * Find the matching closing brace index for an opening `{` at `openIndex`,
 * skipping CSS comments and quoted strings.
 */
function findMatchingBrace(css, openIndex) {
  let depth = 0;
  let quote = null;

  for (let i = openIndex; i < css.length; i += 1) {
    const ch = css[i];

    if (quote) {
      if (ch === '\\' && i + 1 < css.length) {
        i += 1;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }

    if (ch === '/' && css[i + 1] === '*') {
      const endComment = css.indexOf('*/', i + 2);
      if (endComment === -1) {
        return -1;
      }
      i = endComment + 1;
      continue;
    }

    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }

    if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        return i;
      }
    }
  }

  return -1;
}

/**
 * Recursively rewrite CSS rules inside a `@scope (<scopeSelector>) { ... }` block
 * into standard descendant-prefixed CSS rules while preserving `@media` nesting
 * and leaving `@keyframes` / `@font-face` untouched.
 */
function scopeCssBody(css, scopeSelector) {
  let out = '';
  let i = 0;

  while (i < css.length) {
    // Preserve whitespace cleanly.
    if (/\s/.test(css[i])) {
      out += css[i];
      i += 1;
      continue;
    }

    // Strip comments inside scoped blocks so comments containing `@scope` or `{}` never leak.
    if (css[i] === '/' && css[i + 1] === '*') {
      const endComment = css.indexOf('*/', i + 2);
      if (endComment === -1) {
        break;
      }
      i = endComment + 2;
      continue;
    }

    // Read prelude up to `{` or `;` (skipping strings and comments).
    const start = i;
    let quote = null;
    let delimiter = '';

    while (i < css.length) {
      const ch = css[i];
      if (quote) {
        if (ch === '\\' && i + 1 < css.length) {
          i += 2;
          continue;
        }
        if (ch === quote) {
          quote = null;
        }
        i += 1;
        continue;
      }

      if (ch === '/' && css[i + 1] === '*') {
        const endComment = css.indexOf('*/', i + 2);
        if (endComment === -1) {
          i = css.length;
          break;
        }
        i = endComment + 2;
        continue;
      }

      if (ch === '"' || ch === "'") {
        quote = ch;
        i += 1;
        continue;
      }

      if (ch === '{' || ch === ';') {
        delimiter = ch;
        break;
      }

      i += 1;
    }

    const rawPrelude = css.slice(start, i);
    const prelude = rawPrelude.replace(/\/\*[\s\S]*?\*\//g, '').trim();

    if (delimiter === ';') {
      out += `${prelude};`;
      i += 1;
      continue;
    }

    if (delimiter !== '{') {
      out += prelude;
      break;
    }

    const closeIndex = findMatchingBrace(css, i);
    if (closeIndex === -1) {
      throw new Error(`Unmatched '{' in CSS block starting near: ${prelude.slice(0, 80)}`);
    }

    const body = css.slice(i + 1, closeIndex);
    i = closeIndex + 1;

    if (prelude.startsWith('@')) {
      if (/^@(?:-\w+-)?(?:keyframes|font-face)\b/i.test(prelude)) {
        out += `${prelude}{${body}}`;
      } else if (/^@(?:media|supports|container|layer)\b/i.test(prelude)) {
        out += `${prelude}{${scopeCssBody(body, scopeSelector)}}`;
      } else {
        out += `${prelude}{${body}}`;
      }
    } else if (prelude) {
      out += `${prefixSelectors(prelude, scopeSelector)}{${body}}`;
    }
  }

  return out;
}

/**
 * Replace all `@scope (<selector>) { ... }` blocks in a CSS stylesheet with
 * cross-browser standard scoped rules.
 */
export function rewriteScopedCss(css) {
  let out = '';
  let i = 0;

  while (i < css.length) {
    if (css[i] === '/' && css[i + 1] === '*') {
      const endComment = css.indexOf('*/', i + 2);
      if (endComment === -1) {
        out += css.slice(i).replace(/@scope/gi, 'scoped');
        break;
      }
      const comment = css.slice(i, endComment + 2).replace(/@scope/gi, 'scoped');
      out += comment;
      i = endComment + 2;
      continue;
    }

    if (css[i] === '@' && /^@scope\b/i.test(css.slice(i))) {
      const braceIdx = css.indexOf('{', i);
      if (braceIdx === -1) {
        throw new Error('Malformed @scope block: missing opening brace');
      }
      const header = css.slice(i, braceIdx);
      const match = header.match(/^@scope\s*\(\s*([^)]+?)\s*\)\s*$/i);
      if (!match) {
        throw new Error(`Unsupported @scope header: ${header}`);
      }
      const scopeSelector = match[1].trim();
      const closeIdx = findMatchingBrace(css, braceIdx);
      if (closeIdx === -1) {
        throw new Error(`Unmatched '{' for @scope (${scopeSelector})`);
      }
      const body = css.slice(braceIdx + 1, closeIdx);
      out += `/* Cross-browser scoped rules for ${scopeSelector} */\n`;
      out += scopeCssBody(body, scopeSelector);
      i = closeIdx + 1;
      continue;
    }

    out += css[i];
    i += 1;
  }

  return out;
}

function replaceExact(source, target, replacement, label) {
  const index = source.indexOf(target);
  if (index === -1) {
    throw new Error(`Transform target not found for [${label}]`);
  }
  return source.slice(0, index) + replacement + source.slice(index + target.length);
}

const QIMEN_BRIDGE_CSS = `
<style id="qm-bridge-style">
#qm-bridge-bar{
  display:flex;align-items:center;flex-wrap:wrap;gap:8px 12px;
  padding:7px 16px;
  background:linear-gradient(90deg,#121a2a 0%,#162135 55%,#121a2a 100%);
  border-bottom:1px solid rgba(255,211,77,.28);
  font-size:12px;color:#dce6f5;
}
#qm-bridge-bar .qm-left,#qm-bridge-bar .qm-right{
  display:flex;align-items:center;flex-wrap:wrap;gap:8px;
}
#qm-bridge-bar .qm-right{margin-left:auto}
#qm-bridge-bar .qm-badge{
  display:inline-flex;align-items:center;gap:6px;
  padding:2px 9px;border-radius:999px;
  background:rgba(255,211,77,.12);border:1px solid rgba(255,211,77,.42);
  color:#ffd34d;font-weight:700;font-size:11.5px;white-space:nowrap;
}
#qm-bridge-bar .qm-btn{
  display:inline-flex;align-items:center;gap:4px;
  height:28px;padding:0 10px;border-radius:7px;cursor:pointer;
  border:1px solid #2b3c58;background:#162033;color:#e6eefb;
  font-size:12px;font-weight:600;text-decoration:none;white-space:nowrap;
  transition:border-color .15s,background .15s,color .15s;
}
#qm-bridge-bar .qm-btn:hover{border-color:#ffd34d;color:#ffd34d;background:#1b2840}
#qm-bridge-bar .qm-btn.primary{
  background:linear-gradient(135deg,#2563eb,#1d4ed8);
  border-color:rgba(122,178,255,.65);color:#fff;
}
#qm-bridge-bar .qm-btn.primary:hover{filter:brightness(1.1);color:#fff}
#qm-bridge-bar .qm-btn.pool{
  background:rgba(16,185,129,.14);border-color:rgba(52,211,153,.45);color:#6ee7b7;
}
#qm-bridge-bar .qm-btn.pool:hover{background:rgba(16,185,129,.25);color:#ecfdf5}
#qm-bridge-bar .qm-input{
  width:158px;height:28px;padding:0 9px;border-radius:7px;
  border:1px solid #2d3f5e;background:#0c1220;color:#fff;
  font-size:12px;font-family:Consolas,"Courier New",monospace;outline:none;
}
#qm-bridge-bar .qm-input:focus{border-color:#ffd34d}
#qm-bridge-bar .qm-picked{
  font-size:11.5px;color:#93c5fd;max-width:120px;
  overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
}
#qm-review-tip{
  display:flex;align-items:center;gap:10px;flex-wrap:wrap;
  padding:7px 16px;
  background:rgba(245,158,11,.08);
  border-bottom:1px solid rgba(245,158,11,.26);
  color:#f5d08a;font-size:11.5px;line-height:1.55;
}
#qm-review-tip b{color:#ffe4a3}
#qm-review-tip .qm-tip-tag{
  display:inline-flex;align-items:center;
  padding:1px 8px;border-radius:999px;
  background:rgba(90,169,255,.14);border:1px solid rgba(90,169,255,.35);
  color:#93c5fd;font-size:11px;white-space:nowrap;
}
#qm-review-tip .qm-tip-close{
  margin-left:auto;background:transparent;border:1px solid rgba(245,158,11,.35);
  color:#f5d08a;border-radius:6px;padding:1px 7px;cursor:pointer;font-size:11px;
}
#qm-review-tip .qm-tip-close:hover{background:rgba(245,158,11,.16)}
#qm-review-tip.hidden{display:none}
.qpool{
  font-size:10.5px;color:#6ee7b7;cursor:pointer;
  border:1px solid rgba(52,211,153,.35);border-radius:4px;
  padding:0 3px;line-height:1.4;user-select:none;
}
td.ccell .qpool{opacity:.42}
tbody tr:hover td.ccell .qpool{opacity:1}
.qpool:hover{color:#ecfdf5;border-color:#34d399;background:rgba(16,185,129,.22)}
@media (max-width: 900px){
  #qm-bridge-bar{padding:6px 10px}
  #qm-bridge-bar .qm-right{margin-left:0;width:100%}
  #qm-bridge-bar .qm-input{flex:1 1 120px}
  #qm-review-tip{padding:6px 10px}
}
</style>
`;

const QIMEN_BRIDGE_HTML = `
<div id="qm-bridge-bar" role="region" aria-label="奇门联动快捷栏">
  <div class="qm-left">
    <span class="qm-badge">奇门 × 龙头量化 V1 · 阶段 B 预览</span>
    <a id="qm-back-btn" class="qm-btn" href="/strategy?tab=dragonHead" target="_top" onclick="return window.__QM_BRIDGE ? window.__QM_BRIDGE.handleBack(event) : true">← 返回奇门</a>
    <button id="qm-full-btn" class="qm-btn" type="button" onclick="window.__QM_BRIDGE && window.__QM_BRIDGE.toggleFullscreen()">⤢ 全屏打开</button>
  </div>
  <div class="qm-right">
    <input id="qm-code-input" class="qm-input" type="text" inputmode="numeric" maxlength="6" placeholder="输入6位代码或点选表格" aria-label="输入6位A股代码" onkeydown="if(event.key==='Enter'){window.__QM_BRIDGE&&window.__QM_BRIDGE.diagnoseInput();}">
    <span id="qm-picked-name" class="qm-picked" title="当前选中股票"></span>
    <button id="qm-diag-btn" class="qm-btn primary" type="button" onclick="window.__QM_BRIDGE && window.__QM_BRIDGE.diagnoseInput()">奇门诊断</button>
    <button id="qm-pool-btn" class="qm-btn pool" type="button" onclick="window.__QM_BRIDGE && window.__QM_BRIDGE.addInputToPool()">+ 奇门股票池</button>
  </div>
</div>
<div id="qm-review-tip" role="note">
  <span><b>盘前 / 盘后复盘提示：</b>15:00 收盘后看板将自动拉取全市场实时收盘数据，建议在「① 飞龙潜渊」点击 <b>「⏺ 定格收盘」</b> 保存本机快照供次日 09:25 盘前复用；点击任意个股代码可一键跳转奇门深度诊断，点代码旁 <b>「池」</b> 可加入奇门股票池。</span>
  <span class="qm-tip-tag">阶段 A 预告：将升级为服务端每日 15:05 全站共享收盘定格与 09:25 竞价快照</span>
  <button type="button" class="qm-tip-close" onclick="window.__QM_BRIDGE && window.__QM_BRIDGE.dismissTip()" aria-label="收起提示">收起</button>
</div>
`;

const QIMEN_BRIDGE_SCRIPT = `
<script id="qm-bridge-js">
(function(){
  "use strict";
  var SELECTED_STOCK = { code: '', name: '' };

  function cleanCode(raw){
    var m = String(raw || '').trim().match(/(\\d{6})/);
    return m ? m[1] : '';
  }

  function isEmbedded(){
    try { return window.parent && window.parent !== window; } catch (e) { return false; }
  }

  function safeOrigin(){
    try {
      return window.location.origin && window.location.origin !== 'null'
        ? window.location.origin
        : '';
    } catch (e) {
      return '';
    }
  }

  function stageLabel(){
    var map = {
      rating: '消息评级',
      feilong: '①飞龙潜渊',
      panhou: '②盘前寻龙',
      panqian: '③竞价辨龙',
      panzhong: '④盘中追龙',
      feitian: '⑤飞龙在天'
    };
    return map[window.__TAB || 'panhou'] || '龙头量化V1';
  }

  function lookupStockMeta(code, explicitName){
    var c = cleanCode(code);
    var name = String(explicitName || '').trim();
    var price = null;
    var pct = null;
    var sector = null;
    try {
      if (typeof LIVE !== 'undefined' && LIVE && LIVE[c]) {
        if (!name && LIVE[c].name) name = String(LIVE[c].name);
        if (isFinite(LIVE[c].price) && LIVE[c].price > 0) price = Number(LIVE[c].price);
        if (isFinite(LIVE[c].pct)) pct = Number(LIVE[c].pct);
      }
    } catch (e) {}
    try {
      if (!name && typeof stockName === 'function') {
        var sn = stockName({ code: c });
        if (sn && sn !== '—') name = String(sn);
      }
    } catch (e) {}
    try {
      if (typeof hyOf === 'function') {
        var h = hyOf(c);
        if (h && h.hy) sector = String(h.hy);
      }
    } catch (e) {}
    return {
      stockCode: c,
      stockName: name || c,
      latestPrice: price,
      latestChangePct: pct,
      sector: sector,
      poolStage: stageLabel(),
      signalTags: ['龙头量化V1', stageLabel()]
    };
  }

  function postToHost(payload){
    if (!isEmbedded()) return false;
    var origin = safeOrigin();
    if (!origin) return false;
    try {
      window.parent.postMessage(payload, origin);
      return true;
    } catch (e) {
      return false;
    }
  }

  function notify(text){
    try {
      if (typeof msg === 'function') {
        msg(text);
        return;
      }
    } catch (e) {}
    try {
      var box = document.getElementById('toastBox');
      if (box) {
        box.style.display = 'block';
        var el = document.createElement('div');
        el.className = 'toast ok';
        el.textContent = text;
        box.appendChild(el);
        setTimeout(function(){ el.remove(); if (!box.children.length) box.style.display = 'none'; }, 3200);
      }
    } catch (e) {}
  }

  function selectStock(code, name){
    var c = cleanCode(code);
    if (!c) return null;
    var meta = lookupStockMeta(c, name);
    SELECTED_STOCK = { code: meta.stockCode, name: meta.stockName };
    var inp = document.getElementById('qm-code-input');
    if (inp) inp.value = meta.stockCode;
    var lbl = document.getElementById('qm-picked-name');
    if (lbl) lbl.textContent = meta.stockName && meta.stockName !== meta.stockCode ? meta.stockName : '';
    return meta;
  }

  function diagnose(code, name){
    var meta = selectStock(code, name);
    if (!meta) {
      notify('请输入有效的 6 位 A 股代码');
      return false;
    }
    try { if (typeof copy === 'function') copy(meta.stockCode, true); } catch (e) {}
    if (postToHost({
      type: 'qimen:dragon-lab:diagnose',
      stockCode: meta.stockCode,
      stockName: meta.stockName,
      sector: meta.sector,
      poolStage: meta.poolStage
    })) {
      notify('已发起奇门个股诊断：' + meta.stockCode + (meta.stockName !== meta.stockCode ? ' ' + meta.stockName : ''));
      return true;
    }
    var targetUrl = '/diagnosis/' + encodeURIComponent(meta.stockCode) + '?from=/strategy';
    var popup = null;
    try { popup = window.open(targetUrl, '_blank', 'noopener,noreferrer'); } catch (e) {}
    if (!popup) {
      window.location.href = targetUrl;
    } else {
      notify('已在新标签打开奇门诊断：' + meta.stockCode + (meta.stockName !== meta.stockCode ? ' ' + meta.stockName : ''));
    }
    return true;
  }

  function addToPool(code, name){
    var meta = selectStock(code, name);
    if (!meta) {
      notify('请输入有效的 6 位 A 股代码');
      return false;
    }
    try { if (typeof copy === 'function') copy(meta.stockCode, true); } catch (e) {}
    if (postToHost({
      type: 'qimen:dragon-lab:add-to-pool',
      stock: meta
    })) {
      notify('已发送至奇门股票池：' + meta.stockCode + (meta.stockName !== meta.stockCode ? ' ' + meta.stockName : ''));
      return true;
    }
    notify('已复制 ' + meta.stockCode + '；请在奇门「龙头博弈」嵌入页内一键入池或前往股票池添加');
    return false;
  }

  function addBatchToPool(codes){
    var list = [];
    var seen = {};
    (codes || []).forEach(function(raw){
      var c = cleanCode(raw);
      if (!c || seen[c]) return;
      seen[c] = true;
      list.push(lookupStockMeta(c, ''));
    });
    if (!list.length) {
      notify('没有可加入奇门股票池的个股');
      return false;
    }
    if (postToHost({
      type: 'qimen:dragon-lab:add-to-pool-batch',
      stocks: list
    })) {
      notify('已发送 ' + list.length + ' 只标的至奇门股票池');
      return true;
    }
    notify('已复制 ' + list.length + ' 只代码；在奇门「龙头博弈」页内可一键批量入池');
    return false;
  }

  function diagnoseInput(){
    var inp = document.getElementById('qm-code-input');
    var c = cleanCode(inp ? inp.value : SELECTED_STOCK.code);
    var nm = c === SELECTED_STOCK.code ? SELECTED_STOCK.name : '';
    return diagnose(c, nm);
  }

  function addInputToPool(){
    var inp = document.getElementById('qm-code-input');
    var c = cleanCode(inp ? inp.value : SELECTED_STOCK.code);
    var nm = c === SELECTED_STOCK.code ? SELECTED_STOCK.name : '';
    return addToPool(c, nm);
  }

  function handleBack(ev){
    if (isEmbedded()) {
      if (ev && ev.preventDefault) ev.preventDefault();
      postToHost({ type: 'qimen:dragon-lab:back' });
      return false;
    }
    return true;
  }

  function toggleFullscreen(){
    if (isEmbedded()) {
      try {
        window.open('/dragon-lab/index.html', '_blank', 'noopener,noreferrer');
      } catch (e) {
        window.location.href = '/dragon-lab/index.html';
      }
      return;
    }
    if (document.fullscreenElement) {
      try { document.exitFullscreen(); } catch (e) {}
    } else if (document.documentElement && document.documentElement.requestFullscreen) {
      try { document.documentElement.requestFullscreen(); } catch (e) {}
    }
  }

  function dismissTip(){
    var tip = document.getElementById('qm-review-tip');
    if (tip) tip.classList.add('hidden');
    try { sessionStorage.setItem('qm_dragon_tip_hidden', '1'); } catch (e) {}
    scheduleHeightReport();
  }

  var heightRaf = 0;
  var lastSentHeight = 0;
  function reportHeight(){
    heightRaf = 0;
    if (!isEmbedded()) return;
    var bodyH = document.body ? document.body.scrollHeight : 0;
    var docH = document.documentElement ? document.documentElement.scrollHeight : 0;
    var nextH = Math.max(820, Math.min(2600, Math.ceil(Math.max(bodyH, docH)) + 16));
    if (Math.abs(nextH - lastSentHeight) < 12) return;
    lastSentHeight = nextH;
    postToHost({ type: 'qimen:dragon-lab:resize', height: nextH });
  }

  function scheduleHeightReport(){
    if (!isEmbedded() || heightRaf) return;
    heightRaf = requestAnimationFrame(reportHeight);
  }

  function syncUiForMode(){
    var backBtn = document.getElementById('qm-back-btn');
    var fullBtn = document.getElementById('qm-full-btn');
    if (isEmbedded()) {
      if (backBtn) backBtn.textContent = '↑ 返回奇门顶部';
      if (fullBtn) fullBtn.textContent = '⤢ 新窗口全屏打开';
    } else {
      if (backBtn) backBtn.textContent = '← 返回奇门策略页';
      if (fullBtn) fullBtn.textContent = document.fullscreenElement ? '✕ 退出全屏' : '⤢ 全屏显示';
    }
    try {
      if (sessionStorage.getItem('qm_dragon_tip_hidden') === '1') {
        var tip = document.getElementById('qm-review-tip');
        if (tip) tip.classList.add('hidden');
      }
    } catch (e) {}
  }

  window.qmAddPool = function(code, name){
    addToPool(code, name);
  };

  window.__QM_BRIDGE = {
    selectStock: selectStock,
    diagnose: diagnose,
    addToPool: addToPool,
    addBatchToPool: addBatchToPool,
    diagnoseInput: diagnoseInput,
    addInputToPool: addInputToPool,
    handleBack: handleBack,
    toggleFullscreen: toggleFullscreen,
    dismissTip: dismissTip,
    reportHeight: scheduleHeightReport
  };

  window.addEventListener('message', function(ev){
    var origin = safeOrigin();
    if (!origin || ev.origin !== origin) return;
    var data = ev.data;
    if (!data || typeof data !== 'object') return;
    if (data.type === 'qimen:dragon-lab:ack' && typeof data.message === 'string') {
      notify(data.message);
    }
  });

  document.addEventListener('fullscreenchange', syncUiForMode);
  document.addEventListener('DOMContentLoaded', function(){
    syncUiForMode();
    scheduleHeightReport();
    if (typeof ResizeObserver !== 'undefined' && document.body) {
      try {
        var ro = new ResizeObserver(scheduleHeightReport);
        ro.observe(document.body);
      } catch (e) {}
    }
  });
  window.addEventListener('load', scheduleHeightReport);
})();
</script>
`;

/**
 * Transform raw 龙头量化选股平台V1.html into hardened Web edition for public/dragon-lab/index.html.
 */
export function transformDragonLabHtml(rawHtml) {
  let html = rawHtml;

  // 1. Rewrite `@scope (#rating)` in #rt-style and sanitize CSS comment mentions of `@scope`.
  const rtStyleRe = /(<style id="rt-style">)([\s\S]*?)(<\/style>)/;
  const rtStyleMatch = html.match(rtStyleRe);
  if (!rtStyleMatch) {
    throw new Error('Could not find <style id="rt-style"> block');
  }
  const rewrittenRtCss = rewriteScopedCss(rtStyleMatch[2]);
  html = html.replace(rtStyleRe, `${rtStyleMatch[1]}${rewrittenRtCss}${rtStyleMatch[3]}`);

  // Sanitize any remaining `@scope` mentions in first <style> comments.
  const firstStyleRe = /(<style>)([\s\S]*?)(<\/style>)/;
  const firstStyleMatch = html.match(firstStyleRe);
  if (!firstStyleMatch) {
    throw new Error('Could not find first <style> block');
  }
  html = html.replace(
    firstStyleRe,
    `${firstStyleMatch[1]}${firstStyleMatch[2].replace(/@scope/gi, 'scoped')}${firstStyleMatch[3]}`,
  );

  // Inject bridge styles before </head>.
  html = replaceExact(html, '</head>', `${QIMEN_BRIDGE_CSS}</head>`, 'inject bridge CSS');

  // 2. Inject top Qimen bridge bar & pre/post-market review tip right after #sc-bar (normal flow).
  html = replaceExact(
    html,
    '  <button type="button" onclick="scBarOff()">知道了</button>\r\n</div>',
    `  <button type="button" onclick="scBarOff()">知道了</button>\n</div>\n${QIMEN_BRIDGE_HTML}`,
    'inject bridge bar (CRLF)',
  );

  // 3. Clean #pm-data stale packaging dates & stale offline draft headlines while keeping all 10 tracks.
  const pmDataRe =
    /(<script id="pm-data" type="application\/json">\/\*PM_DATA_START\*\/)([\s\S]*?)(\/\*PM_DATA_END\*\/<\/script>)/;
  const pmMatch = html.match(pmDataRe);
  if (!pmMatch) {
    throw new Error('Could not find <script id="pm-data"> block');
  }
  const pmJson = JSON.parse(pmMatch[2]);
  if (!Array.isArray(pmJson.dirs) || pmJson.dirs.length !== 10) {
    throw new Error(`Expected 10 tracks in #pm-data dirs, found ${pmJson.dirs?.length ?? 0}`);
  }
  const cleanedPm = {
    ...pmJson,
    generated: '',
    basis: '实时数据加载中',
    nextTrade: '',
    news: [],
    history: [],
    holidays: [],
  };
  html = html.replace(pmDataRe, `${pmMatch[1]}${JSON.stringify(cleanedPm)}${pmMatch[3]}`);

  // 4. Disable default 127.0.0.1 probing in proxyProbe() unless explicitly opted in with ?localproxy=1.
  const oldProxyProbe = [
    'let PROXY=null, PROXY_TRYING=null, PROXY_DONE=false;',
    'function proxyProbe(){',
    '  if(PROXY_DONE) return Promise.resolve(PROXY);',
    '  if(PROXY_TRYING) return PROXY_TRYING;',
    '  PROXY_TRYING=new Promise(function(res){',
    '    const ports=[8787,8788];',
    '    let i=0, settled=false;',
    '    function fin(v){ if(settled)return; settled=true; PROXY=v; PROXY_DONE=true; PROXY_TRYING=null; res(v); }',
    '    function tryNext(){',
    '      if(i>=ports.length){ fin(null); return; }',
    '      const port=ports[i++];',
    '      const to=setTimeout(function(){ fin(null); }, 2000);',
    '      let out=null;',
    '      try{',
    '        out=httpJSON("http://127.0.0.1:"+port+"/api/ping",2000)',
    '          .then(function(j){ clearTimeout(to); if(j && j.ok===1) fin("http://127.0.0.1:"+port); else tryNext(); })',
    '          .catch(function(){ clearTimeout(to); tryNext(); });',
    '      }catch(e){ clearTimeout(to); tryNext(); }',
    '    }',
    '    tryNext();',
    '  });',
    '  return PROXY_TRYING;',
    '}',
  ].join('\r\n');

  const newProxyProbe = [
    'let PROXY=null, PROXY_TRYING=null, PROXY_DONE=false;',
    'function proxyProbe(){',
    '  if(PROXY_DONE) return Promise.resolve(PROXY);',
    '  if(PROXY_TRYING) return PROXY_TRYING;',
    '  var allowLocalProxy=false;',
    '  try{ allowLocalProxy=new URLSearchParams(location.search).get("localproxy")==="1"; }catch(e){}',
    '  if(!allowLocalProxy){',
    '    PROXY=null; PROXY_DONE=true;',
    '    return Promise.resolve(null);',
    '  }',
    '  PROXY_TRYING=new Promise(function(res){',
    '    const ports=[8787,8788];',
    '    let i=0, settled=false;',
    '    function fin(v){ if(settled)return; settled=true; PROXY=v; PROXY_DONE=true; PROXY_TRYING=null; res(v); }',
    '    function tryNext(){',
    '      if(i>=ports.length){ fin(null); return; }',
    '      const port=ports[i++];',
    '      const to=setTimeout(function(){ fin(null); }, 2000);',
    '      let out=null;',
    '      try{',
    '        out=httpJSON("http://127.0.0.1:"+port+"/api/ping",2000)',
    '          .then(function(j){ clearTimeout(to); if(j && j.ok===1) fin("http://127.0.0.1:"+port); else tryNext(); })',
    '          .catch(function(){ clearTimeout(to); tryNext(); });',
    '      }catch(e){ clearTimeout(to); tryNext(); }',
    '    }',
    '    tryNext();',
    '  });',
    '  return PROXY_TRYING;',
    '}',
  ].join('\n');

  html = replaceExact(html, oldProxyProbe, newProxyProbe, 'proxyProbe opt-in guard');

  // Update offline error banner to Web-friendly copy (remove 127.0.0.1 desktop instruction).
  const oldOfflineMsg = [
    '        why="<br><b>真实原因：本地中转服务、腾讯(qt.gtimg.cn)、东财(push2.eastmoney.com)三条路一只都没返回。</b>"',
    '          + "本页飞龙潜渊 / 池② / 池③ / 池④ 全都依赖这份全市场涨幅来算「行业前三」，它取不到就无从构建。"',
    '          + "<br>彻底解法（通达信联动）：在本目录运行 <b>python longtou_server.py</b>（零依赖，读本机通达信日线兜底），"',
    '          + "然后用 <b>http://127.0.0.1:8787/龙头量化选股平台V1.html</b> 打开——通达信内嵌浏览器禁外网但放行本机回环，"',
    '          + "服务端还接不通外网时会自动改用通达信本地日线按「T-1 收盘定格」口径构建（本来就是设计口径）。"',
    '          + "<br>或改用<b>普通 Chrome / Edge（能联网）</b>直接双击打开本文件：能访问腾讯或东财任一即可。";',
  ].join('\r\n');

  const newOfflineMsg = [
    '        why="<br><b>真实原因：腾讯(qt.gtimg.cn)与东财(push2.eastmoney.com)公网行情接口均未返回数据。</b>"',
    '          + "本页飞龙潜渊 / 池② / 池③ / 池④ 全都依赖全市场实时行情来计算行业/细分前三，网络受限时无法构建。"',
    '          + "<br>排查建议：请检查当前网络或浏览器代理/广告拦截插件是否屏蔽了 qt.gtimg.cn / push2.eastmoney.com，"',
    '          + "恢复后点击「重试」即可自动拉取（如在本机运行了中转服务，可在地址后附加 <b>?localproxy=1</b> 启用）。";',
  ].join('\n');

  html = replaceExact(html, oldOfflineMsg, newOfflineMsg, 'offline diagnostic copy');

  // 5. Upgrade openTdx() to trigger Qimen diagnosis + add compact `池` action pill in all 6 stock code cells.
  const oldOpenTdx = [
    'function openTdx(c){',
    '  copy(c, true);',
    '  msg("已复制 "+c+"：在通达信里敲 6 再输代码回车即可");',
    '}',
  ].join('\r\n');

  const newOpenTdx = [
    'function openTdx(c){',
    '  if(window.__QM_BRIDGE){',
    '    window.__QM_BRIDGE.diagnose(c);',
    '    return;',
    '  }',
    '  copy(c, true);',
    '  msg("已复制 "+c+"，可粘贴至奇门个股诊断");',
    '}',
  ].join('\n');

  html = replaceExact(html, oldOpenTdx, newOpenTdx, 'openTdx -> Qimen diagnosis');

  // Add compact `池` button next to `复` in the 6 table cell templates.
  html = replaceExact(
    html,
    `<td class="ccell"><div class="cl"><a class="code" onclick="openTdx('\${r.code}')">\${r.code}</a><span class="copy" onclick="copy('\${r.code}')">复</span></div></td>`,
    `<td class="ccell"><div class="cl"><a class="code" title="点击发起奇门个股诊断" onclick="openTdx('\${r.code}')">\${r.code}</a><span class="copy" title="复制代码" onclick="copy('\${r.code}')">复</span><span class="qpool" title="加入奇门股票池" onclick="qmAddPool('\${r.code}')">池</span></div></td>`,
    'ccell fly template',
  );
  // Replace second identical template (panhou row).
  html = replaceExact(
    html,
    `<td class="ccell"><div class="cl"><a class="code" onclick="openTdx('\${r.code}')">\${r.code}</a><span class="copy" onclick="copy('\${r.code}')">复</span></div></td>`,
    `<td class="ccell"><div class="cl"><a class="code" title="点击发起奇门个股诊断" onclick="openTdx('\${r.code}')">\${r.code}</a><span class="copy" title="复制代码" onclick="copy('\${r.code}')">复</span><span class="qpool" title="加入奇门股票池" onclick="qmAddPool('\${r.code}')">池</span></div></td>`,
    'ccell panhou template',
  );
  html = replaceExact(
    html,
    `<td class="ccell"><div class="cl"><a class="code" onclick="openTdx('\${r.code}')">\${r.code}</a><span class="copy" onclick="copy('\${r.code}')">复</span></div><div class="cname" title="\${nm}">\${nm}</div></td>`,
    `<td class="ccell"><div class="cl"><a class="code" title="点击发起奇门个股诊断" onclick="openTdx('\${r.code}')">\${r.code}</a><span class="copy" title="复制代码" onclick="copy('\${r.code}')">复</span><span class="qpool" title="加入奇门股票池" onclick="qmAddPool('\${r.code}')">池</span></div><div class="cname" title="\${nm}">\${nm}</div></td>`,
    'ccell xincang template',
  );
  html = replaceExact(
    html,
    `<td class="ccell"><div class="cl"><a class="code" onclick="openTdx('\${p.code}')">\${p.code}</a><span class="copy" onclick="copy('\${p.code}')">复</span>\${ap}\${lhbTag}</div></td>`,
    `<td class="ccell"><div class="cl"><a class="code" title="点击发起奇门个股诊断" onclick="openTdx('\${p.code}')">\${p.code}</a><span class="copy" title="复制代码" onclick="copy('\${p.code}')">复</span><span class="qpool" title="加入奇门股票池" onclick="qmAddPool('\${p.code}')">池</span>\${ap}\${lhbTag}</div></td>`,
    'ccell panqian template',
  );
  html = replaceExact(
    html,
    `'<td class="ccell"><div class="cl"><a class="code" onclick="openTdx(\\''+r.code+'\\')">'+r.code+\r\n        '</a><span class="copy" onclick="copy(\\''+r.code+'\\')">复</span></div></td>'+`,
    `'<td class="ccell"><div class="cl"><a class="code" title="点击发起奇门个股诊断" onclick="openTdx(\\''+r.code+'\\')">'+r.code+\n        '</a><span class="copy" title="复制代码" onclick="copy(\\''+r.code+'\\')">复</span><span class="qpool" title="加入奇门股票池" onclick="qmAddPool(\\''+r.code+'\\')">池</span></div></td>'+`,
    'ccell feitian template',
  );
  html = replaceExact(
    html,
    `<td class="ccell"><div class="cl"><a class="code" onclick="openTdx('\${p.code}')">\${p.code}</a><span class="copy" onclick="copy('\${p.code}')">复</span>\${ap}</div></td>`,
    `<td class="ccell"><div class="cl"><a class="code" title="点击发起奇门个股诊断" onclick="openTdx('\${p.code}')">\${p.code}</a><span class="copy" title="复制代码" onclick="copy('\${p.code}')">复</span><span class="qpool" title="加入奇门股票池" onclick="qmAddPool('\${p.code}')">池</span>\${ap}</div></td>`,
    'ccell panzhong template',
  );

  // Trigger iframe height report on tab switch.
  html = replaceExact(
    html,
    '  updateBanner();\r\n}',
    '  updateBanner();\n  if(window.__QM_BRIDGE) window.__QM_BRIDGE.reportHeight();\n}',
    'switchTab height sync',
  );

  // 6. Fix #rt-js date rolling when PM.generated is empty, clean stale draft notices, and intercept treeid://
  const oldDaysRoll = [
    '  var raw=PM.generated||\'\', t=todayStr();',
    '  var topDate=raw;',
    '  var rollTo=\'\';',
    '  if(raw && raw<t){',
    '    /* 找出 <= 今天 的最近交易日 休市日跳过 */',
    '    var d=t,i;',
    '    for(i=0;i<20;i++){',
    '      if(isHolidayStr(d)){ d=shiftDay(d,-1); continue; }',
    '      rollTo=d; break;',
    '    }',
    '    if(rollTo && rollTo>raw) topDate=rollTo;',
    '  }',
  ].join('\r\n');

  const newDaysRoll = [
    '  var raw=PM.generated||\'\', t=todayStr();',
    '  var topDate=raw;',
    '  var rollTo=\'\';',
    '  if(!raw || raw<t){',
    '    /* 找出 <= 今天 的最近交易日 休市日跳过 */',
    '    var d=t,i;',
    '    for(i=0;i<20;i++){',
    '      if(isHolidayStr(d)){ d=shiftDay(d,-1); continue; }',
    '      rollTo=d; break;',
    '    }',
    '    if(rollTo && (!raw || rollTo>raw)) topDate=rollTo;',
    '  }',
    '  if(!topDate) topDate=t;',
  ].join('\n');

  html = replaceExact(html, oldDaysRoll, newDaysRoll, 'rt-js DAYS rolling when generated empty');

  const oldNoteBarWarn = [
    '    if(!(srcOk>=total && liveN>0)){',
    '      h+=\'<div class="bar-note warn">实时源 <b>\'+srcOk+\'</b>/\'+total+\' 在线 · 本轮入库 <b>\'+liveN',
    '        +\'</b> 条 —— 今日消息只能靠实时抓取；抓不到时可切上方日期回看本地快照 <b>\'',
    '        +esc(PM.generated||\'—\')+\'</b>（休市期间打包）。</div>\';',
    '    }',
  ].join('\r\n');

  const newNoteBarWarn = [
    '    if(!(srcOk>=total && liveN>0)){',
    '      h+=\'<div class="bar-note warn">实时源 <b>\'+srcOk+\'</b>/\'+total+\' 在线 · 本轮入库 <b>\'+liveN',
    '        +\'</b> 条 —— 实时数据加载中或部分快讯源受限，可点击「拉取多源消息并重算」刷新。</div>\';',
    '    }',
  ].join('\n');

  html = replaceExact(html, oldNoteBarWarn, newNoteBarWarn, 'rt-js neutral live noteBar');

  // Intercept TDX desktop pseudo-protocol (`http://www.treeid/...`) in #rt-js and route to Qimen bridge.
  const oldTdxSend = [
    'function tdxSend(url,ms){',
    '  if(TDX.mode===\'copy\') return 0;',
    '  var n=0; if(tdxCall(url,ms)) n++; if(TDX.top&&tdxTop(url)) n+=2; return n;',
    '}',
  ].join('\r\n');

  const newTdxSend = [
    'function tdxSend(url){',
    '  var mCode=String(url||\'\').match(/code_(\\d{6})/i);',
    '  if(mCode && window.__QM_BRIDGE){ return window.__QM_BRIDGE.diagnose(mCode[1]) ? 1 : 0; }',
    '  var mBlock=String(url||\'\').match(/AddToBlock_(.+)/i);',
    '  if(mBlock && window.__QM_BRIDGE){',
    '    var codes=(mBlock[1].match(/\\d{6}/g)||[]);',
    '    return window.__QM_BRIDGE.addBatchToPool(codes) ? 1 : 0;',
    '  }',
    '  return 0;',
    '}',
  ].join('\n');

  html = replaceExact(html, oldTdxSend, newTdxSend, 'intercept tdxSend');

  const oldTdxLink = [
    'function tdxLink(code,name){',
    '  var c6=tdx6(code); if(!c6) return;',
    '  ',
    '  var sent=TDX.mode===\'tree\'?tdxSend(\'http://www.treeid/code_\'+c6,1000):false;',
    '  var ok=TDX.copy?copyText(c6):false;',
    '  var tip = sent ? \'已送达通达信 <b>\'+c6+\'</b>\'+(TDX.top?\'（双通道）\':\'（静默）\')',
    '         : ok ? c6+\' 已复制 · 切到通达信 <b>Ctrl+V</b>\' : \'请手动输入 <b>\'+c6+\'</b>\';',
    '  toast((name?\'<b>\'+esc(name)+\'</b> \':\'\')+tip, sent||ok?\'ok\':\'warn\');',
    '}',
  ].join('\r\n');

  const newTdxLink = [
    'function tdxLink(code,name){',
    '  var c6=tdx6(code); if(!c6) return;',
    '  var ok=copyText(c6);',
    '  var sent=window.__QM_BRIDGE ? window.__QM_BRIDGE.diagnose(c6, name) : false;',
    '  var tip = sent ? \'已发起奇门个股诊断 <b>\'+c6+\'</b>\'+(ok?\'（已复制代码）\':\'\')',
    '         : ok ? c6+\' 已复制，可粘贴至奇门诊断\' : \'请手动输入 <b>\'+c6+\'</b>\';',
    '  toast((name?\'<b>\'+esc(name)+\'</b> \':\'\')+tip, sent||ok?\'ok\':\'warn\');',
    '}',
  ].join('\n');

  html = replaceExact(html, oldTdxLink, newTdxLink, 'intercept tdxLink');

  const oldTdxSendBlock = [
    'function tdxSendBlock(cs){',
    '  if(!cs||!cs.length){ toast(\'没有可发送的个股\',\'warn\'); return; }',
    '  if(TDX.mode===\'copy\'){',
    '    if(copyText(cs.map(tdx6).join(\'\\r\\n\'))) toast(\'已复制 <b>\'+cs.length+\'</b> 只代码\',\'ok\');',
    '    return;',
    '  }',
    '  var q=cs.map(function(c){ return tdxMkt(c)+\'#\'+tdx6(c); }).join(\'|\');',
    '  tdxSend(\'http://www.treeid/AddToBlock_\'+q,5000);',
    '  if(TDX.hash) tdxSend(\'http://www.treeid/AddToBlock_\'+q.replace(/#/g,\'%23\'),5000);',
    '  toast(\'已发送 <b>\'+cs.length+\'</b> 只，请到通达信确认\'+(TDX.hash?\'（#已编码）\':\'\'),\'ok\');',
    '}',
  ].join('\r\n');

  const newTdxSendBlock = [
    'function tdxSendBlock(cs){',
    '  if(!cs||!cs.length){ toast(\'没有可发送的个股\',\'warn\'); return; }',
    '  var cleaned=cs.map(tdx6).filter(Boolean);',
    '  if(cleaned.length) copyText(cleaned.join(\'\\r\\n\'));',
    '  var pushed=window.__QM_BRIDGE ? window.__QM_BRIDGE.addBatchToPool(cleaned) : false;',
    '  toast(pushed ? \'已推送 <b>\'+cleaned.length+\'</b> 只标的至奇门股票池（并已复制代码）\'',
    '               : \'已复制 <b>\'+cleaned.length+\'</b> 只代码\',\'ok\');',
    '}',
  ].join('\n');

  html = replaceExact(html, oldTdxSendBlock, newTdxSendBlock, 'intercept tdxSendBlock');

  const oldTTest = [
    '  if($(\'tTest\')) $(\'tTest\').addEventListener(\'click\',function(){',
    '    var sent=tdxSend(\'http://www.treeid/code_600519\',1200);',
    '    toast(sent?\'已用 600519 试发：看通达信是否跳到贵州茅台。<br>没反应就勾「顶层跳转」再试。\'',
    '              :\'当前是「仅复制」模式，不会发送。\', sent?\'ok\':\'warn\');',
    '  });',
  ].join('\r\n');

  const newTTest = [
    '  if($(\'tTest\')) $(\'tTest\').addEventListener(\'click\',function(){',
    '    var sent=window.__QM_BRIDGE ? window.__QM_BRIDGE.diagnose(\'600519\', \'贵州茅台\') : false;',
    '    toast(sent?\'已使用 600519 贵州茅台发起奇门个股诊断联调。\':\'未能触发奇门诊断联动。\', sent?\'ok\':\'warn\');',
    '  });',
  ].join('\n');

  html = replaceExact(html, oldTTest, newTTest, 'intercept tTest');

  // Remove remaining stale packaging date strings in #rt-js comments so output has zero misleading 2026-10-05/2026-09-30 references.
  html = html
    .replace(/2026-10-05/g, '历史打包日')
    .replace(/2026-09-30/g, '历史基准日')
    .replace(/2026-10-02/g, '历史美股基准日')
    .replace(/2026-10-08/g, '历史下一交易日');

  // Inject bridge script before </body>.
  html = replaceExact(html, '</body>', `${QIMEN_BRIDGE_SCRIPT}</body>`, 'inject bridge script');

  return html;
}

/**
 * Extract all executable JS <script> blocks (excluding type="application/json").
 */
export function extractExecutableScripts(html) {
  const scripts = [];
  const re = /<script([^>]*)>([\s\S]*?)<\/script>/gi;
  let match = re.exec(html);

  while (match !== null) {
    const attrs = match[1] || '';
    const body = match[2] || '';
    if (!/type\s*=\s*["']application\/json["']/i.test(attrs)) {
      scripts.push({ attrs: attrs.trim(), body });
    }
    match = re.exec(html);
  }

  return scripts;
}

/**
 * Run comprehensive automated integrity & hardening checks on a generated HTML string.
 */
export async function verifyDragonLabHtml(html) {
  const errors = [];

  // 1. No @scope left anywhere.
  if (/@scope/i.test(html)) {
    errors.push('Output HTML still contains @scope');
  }

  // Verify #rt-style contains transformed #rating rules and untouched @keyframes.
  const rtStyleMatch = html.match(/<style id="rt-style">([\s\S]*?)<\/style>/);
  if (!rtStyleMatch) {
    errors.push('Missing <style id="rt-style"> block');
  } else {
    const rtCss = rtStyleMatch[1];
    if (!rtCss.includes('#rating{') || !rtCss.includes('#rating .top{')) {
      errors.push('#rt-style does not contain expected #rating scoped selectors');
    }
    if (!rtCss.includes('@keyframes pulse{0%,100%{opacity:1}50%{opacity:.25}}')) {
      errors.push('@keyframes pulse was corrupted during CSS scope rewrite');
    }
    if (rtCss.includes('#rating 0%') || rtCss.includes('#rating from') || rtCss.includes('#rating to{')) {
      errors.push('@keyframes stops were incorrectly prefixed with #rating');
    }
    if (!rtCss.includes('@media(max-width:1200px){#rating .top{grid-template-columns:1fr}}')) {
      errors.push('@media inner selector was not properly scoped with #rating');
    }
  }

  // 2. No stale 2026-10-05 / 2026-09-30 packaging dates and 10 tracks preserved in #pm-data.
  if (html.includes('2026-10-05') || html.includes('2026-09-30')) {
    errors.push('Output HTML still contains stale 2026-10-05 / 2026-09-30 strings');
  }
  const pmMatch = html.match(
    /<script id="pm-data" type="application\/json">\/\*PM_DATA_START\*\/([\s\S]*?)\/\*PM_DATA_END\*\/<\/script>/,
  );
  if (!pmMatch) {
    errors.push('Missing #pm-data JSON block');
  } else {
    const pm = JSON.parse(pmMatch[1]);
    if (!Array.isArray(pm.dirs) || pm.dirs.length !== 10) {
      errors.push(`Expected 10 dirs in #pm-data, got ${pm.dirs?.length ?? 0}`);
    }
    if (pm.basis !== '实时数据加载中') {
      errors.push(`Expected neutral #pm-data basis, got ${pm.basis}`);
    }
    if (!Array.isArray(pm.news) || pm.news.length !== 0) {
      errors.push(`Expected empty stale #pm-data news array, got ${pm.news?.length ?? 'invalid'}`);
    }
  }

  // 3. No live http://www.treeid/ desktop pseudo-protocol calls left.
  if (/http:\/\/www\.treeid\//i.test(html)) {
    errors.push('Output HTML still contains http://www.treeid/ pseudo-protocol URLs');
  }

  // 4. All executable <script> blocks must parse with 0 syntax errors.
  const scripts = extractExecutableScripts(html);
  if (scripts.length < 5) {
    errors.push(`Expected at least 5 executable <script> blocks, found ${scripts.length}`);
  }
  scripts.forEach((script, idx) => {
    try {
      new vm.Script(script.body, { filename: `dragon-lab-script-${idx}.js` });
    } catch (err) {
      errors.push(`Syntax error in <script #${idx}> (${script.attrs}): ${err.message}`);
    }
  });

  // 5. Execute core.js block in an isolated sandbox and verify LT_CORE.audit() passes.
  const coreScript = scripts.find(
    (s) => s.body.includes('POLICY_HASH_LOCK') && s.body.includes('LT_CORE'),
  );
  let auditResult = null;
  if (!coreScript) {
    errors.push('Could not find inline core.js script block');
  } else {
    const sandbox = {
      console: { info() {}, log() {}, warn() {}, error() {} },
      MKT: { state: 'idle', date: '', temp: null, phase: '', promo: null },
    };
    sandbox.window = sandbox;
    sandbox.self = sandbox;
    const context = vm.createContext(sandbox);
    vm.runInContext(coreScript.body, context, { filename: 'inline-core.js' });
    if (!sandbox.LT_CORE || typeof sandbox.LT_CORE.audit !== 'function') {
      errors.push('LT_CORE.audit() missing after executing core.js');
    } else {
      auditResult = sandbox.LT_CORE.audit();
      if (!auditResult.ok) {
        errors.push(`LT_CORE.audit() failed: ${JSON.stringify(auditResult.issues)}`);
      }
      if (auditResult.hashDrift) {
        errors.push(`POLICY_HASH_LOCK drift detected: ${auditResult.policyHash}`);
      }
    }
  }

  // 6. Verify proxyProbe() makes ZERO requests to 127.0.0.1 by default, and respects ?localproxy=1 opt-in.
  const mainScript = scripts.find((s) => s.body.includes('function proxyProbe()'));
  if (!mainScript) {
    errors.push('Could not find proxyProbe() in main script');
  } else {
    const fnMatch = mainScript.body.match(
      /let PROXY=null, PROXY_TRYING=null, PROXY_DONE=false;\nfunction proxyProbe\(\)\{[\s\S]*?\n\}/,
    );
    if (!fnMatch) {
      errors.push('Could not extract hardened proxyProbe() implementation');
    } else {
      // Test default Web mode (empty search query) -> 0 calls to httpJSON.
      const defaultCalls = [];
      const defaultCtx = vm.createContext({
        URLSearchParams,
        location: { search: '' },
        setTimeout,
        clearTimeout,
        httpJSON(url) {
          defaultCalls.push(url);
          return Promise.reject(new Error('should not call 127.0.0.1 by default'));
        },
      });
      vm.runInContext(`${fnMatch[0]}\nthis.runProbe = proxyProbe;`, defaultCtx);
      const defaultRes = await defaultCtx.runProbe();
      if (defaultRes !== null || defaultCalls.length !== 0) {
        errors.push(
          `proxyProbe() probed local proxy by default: res=${defaultRes}, calls=${JSON.stringify(defaultCalls)}`,
        );
      }

      // Test explicit ?localproxy=1 opt-in -> probes 8787.
      const optInCalls = [];
      const optInCtx = vm.createContext({
        URLSearchParams,
        location: { search: '?localproxy=1' },
        setTimeout,
        clearTimeout,
        httpJSON(url) {
          optInCalls.push(url);
          return Promise.resolve({ ok: 1 });
        },
      });
      vm.runInContext(`${fnMatch[0]}\nthis.runProbe = proxyProbe;`, optInCtx);
      const optInRes = await optInCtx.runProbe();
      if (optInRes !== 'http://127.0.0.1:8787' || optInCalls.length !== 1) {
        errors.push(
          `proxyProbe() failed explicit ?localproxy=1 opt-in: res=${optInRes}, calls=${JSON.stringify(optInCalls)}`,
        );
      }
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    scriptCount: scripts.length,
    auditResult,
    bytes: Buffer.byteLength(html, 'utf8'),
  };
}

async function main() {
  const args = process.argv.slice(2);

  if (args[0] === '--verify') {
    const targetPath = resolve(args[1] || DEFAULT_OUTPUT_PATH);
    const html = readFileSync(targetPath, 'utf8');
    const report = await verifyDragonLabHtml(html);
    if (!report.ok) {
      console.error('Verification FAILED:\n- ' + report.errors.join('\n- '));
      process.exitCode = 1;
      return;
    }
    console.log(
      `Verification PASSED: ${targetPath} (${report.bytes} bytes, ${report.scriptCount} scripts parsed, LT_CORE.audit ok=${report.auditResult?.ok}, policyHash=${report.auditResult?.policyHash})`,
    );
    return;
  }

  const sourcePath = args[0];
  if (!sourcePath) {
    console.error(
      'Usage:\n  node scripts/build-dragon-lab-v1.mjs <sourceHtmlPath> [outputHtmlPath]\n  node scripts/build-dragon-lab-v1.mjs --verify [htmlPath]',
    );
    process.exitCode = 1;
    return;
  }

  const outputPath = resolve(args[1] || DEFAULT_OUTPUT_PATH);
  const rawHtml = readFileSync(resolve(sourcePath), 'utf8');
  const hardenedHtml = transformDragonLabHtml(rawHtml);
  const report = await verifyDragonLabHtml(hardenedHtml);

  if (!report.ok) {
    console.error('Post-transform verification FAILED:\n- ' + report.errors.join('\n- '));
    process.exitCode = 1;
    return;
  }

  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, hardenedHtml, 'utf8');
  console.log(
    `Generated & verified ${outputPath} (${report.bytes} bytes, ${report.scriptCount} scripts, LT_CORE.audit ok=${report.auditResult?.ok}, policyHash=${report.auditResult?.policyHash})`,
  );
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main();
}
