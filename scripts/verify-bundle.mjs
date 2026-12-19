// Offline, static contract for this packer's HTML. Do not import/execute the game,
// look in dist/, or follow URLs. version.json is only the co-shipped fingerprint.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { Script } from 'node:vm';
import path from 'node:path';

const digest = data => createHash('sha256').update(data).digest('hex');
const failures = [];
const checks = {};
const fail = (id, detail) => failures.push({ id, detail });

// Walk actual opening tags. Never count a tag printed by script/style, an HTML
// comment or an inert template as the entry or a controller's DOM target.
function scan(html) {
  const nodes = [];
  const tags = /<!--|<(\/?)([a-z][\w:-]*)(?=[\t\n\f\r />])(?:[^>"']|"[^"]*"|'[^']*')*>/gi;
  const unsupportedRaw = new Set(['iframe','xmp','noembed','noframes','plaintext']);
  const raw = new Set(['script','style','noscript','textarea','title']);
  let m, inHead = false, inTemplate = false;
  function rawClose(name, from) {
    // Recognize the first browser-significant end, not just the first valid
    // spelling; otherwise </script/> closes in the browser but not here.
    const end = name === 'script'
      ? /<!--|-->|<\/?script(?=[\t\n\f\r />])/ig
      : new RegExp('</' + name + '(?=[\\t\\n\\f\\r />])', 'ig');
    const canonical = new RegExp('^</' + name + '[\\t\\n\\f\\r ]*>','i');
    end.lastIndex = from;
    let hit, escaped = false;
    while ((hit = end.exec(html))) {
      const part = hit[0].toLowerCase();
      if (part === '<!--') { escaped = true; continue; }
      if (part === '-->') { escaped = false; continue; }
      if (!part.startsWith('</')) {
        if (escaped) throw new Error('unsupported HTML double-escaped script content at ' + hit.index);
        continue;
      }
      // Check just the suffix, not a 1.8 MB copy.
      const gt = html.indexOf('>',end.lastIndex);
      const close = gt === -1 ? '' : html.slice(hit.index,gt+1);
      if (!canonical.test(close)) throw new Error('unsupported </' + name + '> closing form at ' + hit.index);
      return { at:hit.index, after:gt+1 };
    }
    throw new Error('unclosed ' + name + ' at ' + from);
  }
  function openingAttributes(tag, name, offset) {
    // HTML space is TAB/LF/FF/CR/space. In particular NBSP belongs to a value
    // or an unsupported name, and must never create a second attribute.
    const space = /[\t\n\f\r ]*/y;
    const attrName = /[A-Za-z_:][-A-Za-z0-9_:.]*/y;
    const bareValue = /[^\t\n\f\r "'=<>\x60\x00]+/y;
    const attrs = Object.create(null);
    const end = tag.length-1; // the final '>'
    let at = 1+name.length;
    function skip(i) { space.lastIndex = i; return i+space.exec(tag)[0].length; }
    function invalid(reason) { throw new Error(reason + ' on <' + name + '> at ' + (offset+at)); }
    while (at < end) {
      const start = skip(at);
      if (start === end || (start === end-1 && tag[start] === '/')) return attrs;
      if (start === at) invalid('expected ASCII whitespace between HTML attributes');
      at = start;
      attrName.lastIndex = at;
      const match = attrName.exec(tag);
      if (!match) invalid('unsupported HTML attribute');
      const key = match[0].toLowerCase();
      at = attrName.lastIndex;
      const sep = skip(at);
      let value = '';
      if (tag[sep] === '=') {
        at = skip(sep+1);
        const quote = tag[at];
        if (quote === '"' || quote === "'") {
          const close = tag.indexOf(quote,at+1);
          if (close === -1 || close >= end) invalid('unclosed HTML attribute value');
          value = tag.slice(at+1,close);
          at = close+1;
        } else {
          bareValue.lastIndex = at;
          const bare = bareValue.exec(tag);
          if (!bare) invalid('invalid unquoted HTML attribute value');
          value = bare[0];
          at = bareValue.lastIndex;
        }
      }
      if (Object.hasOwn(attrs,key)) invalid('duplicate HTML attribute ' + key);
      attrs[key] = value;
    }
    return attrs;
  }
  function afterComment(from) {
    if (html[from] === '>' || html.startsWith('->',from))
      throw new Error('unsupported abrupt HTML comment start at ' + (from-4));
    // HTML recognizes --!> as an ending too. Reject it (and nested starts)
    // rather than consuming markup the browser would no longer hide.
    const edge = /-->|--!>|<!--/g;
    edge.lastIndex = from;
    const close = edge.exec(html);
    if (!close || close[0] !== '-->' || html.slice(close.index-3,close.index) === '<!-')
      throw new Error('unsupported HTML comment ending or nested start at ' + (from-4));
    return edge.lastIndex;
  }
  while ((m = tags.exec(html))) {
    if (m[0] === '<!--') { tags.lastIndex = afterComment(tags.lastIndex); continue; }
    const name = m[2].toLowerCase();
    if (unsupportedRaw.has(name)) throw new Error('unsupported raw-text container <' + name + '> at ' + m.index);
    const attrs = m[1] ? null : openingAttributes(m[0],name,m.index);
    if (name === 'template') {
      if (!m[1] && inTemplate) throw new Error('unsupported nested <template> at ' + m.index);
      if (m[1] && !inTemplate) throw new Error('unexpected </template> at ' + m.index);
      if (/\/\s*>$/.test(m[0])) throw new Error('unsupported self-closing template at ' + m.index);
      inTemplate = !m[1];
      continue;
    }
    if (name === 'head' && !inTemplate) inHead = !m[1];
    if (m[1]) {
      if (name === 'script') throw new Error('unexpected </script> at ' + m.index);
      continue;
    }
    const n = { name, open:m[0], at:m.index, bodyAt:tags.lastIndex, inHead };
    if (raw.has(name)) {
      if (/\/\s*>$/.test(m[0])) throw new Error('unsupported self-closing <' + name + '> at ' + m.index);
      const close = rawClose(name,tags.lastIndex);
      if (name === 'script' || name === 'style') n.body = html.slice(tags.lastIndex,close.at);
      tags.lastIndex = close.after;
    }
    // Tags and scripts inside one supported template are inert by design.
    if (inTemplate) continue;
    n.attrs = attrs;
    nodes.push(n);
  }
  if (inTemplate) throw new Error('unclosed <template>');
  return nodes;
}

// Lex the packed JS, not HTML or src. String tokens can match the *arguments*
// in a probe but their content is never re-scanned as code. Comments vanish;
// regular expressions and templates are opaque. Template substitutions are
// walked only to find the real closing backtick, not searched for probes.
// This is deliberately a lexical contract for pinned esbuild output: it does
// not claim control-flow reachability or recognize equivalent refactorings.
function tokens(src, classic = false, locations = null) {
  const word = /[$_\p{ID_Start}][$\u200c\u200d\p{ID_Continue}]*/uy;
  const number = /(?:0(?:[xX][\da-fA-F_]+|[bB][01_]+|[oO][0-7_]+)n?|(?:\d[\d_]*(?:\.[\d_]*)?|\.\d[\d_]*)(?:[eE][+-]?[\d_]+)?n?)/y;
  const punct = />>>=|===|!==|\*\*=|>>>|<<=|>>=|&&=|\|\|=|\?\?=|\.\.\.|=>|\?\.(?!\d)|\*\*|\+\+|--|<<|>>|&&|\|\||\?\?|[+*/%&|^<>=!\-]=|[{}()[\].,;:?~+*/%&|^<>=!\-#]/y;
  const space = /\s+/y;
  const lineEnd = /[\n\r\u2028\u2029]/g;
  const control = new Set(['if','while','for','with','switch','catch']);
  const beforeExpr = new Set(['return','throw','yield','await','case','delete','void','typeof','new','in','of','instanceof','else','do','extends']);
  let i = 0;
  function match(re) { re.lastIndex = i; return re.exec(src)?.[0]; }
  function line() { lineEnd.lastIndex = i; i = lineEnd.exec(src)?.index ?? src.length; }
  function quoted(q) {
    const from = ++i;
    while (i < src.length) {
      if (src[i] === q) return src.slice(from, i++);
      if (src[i++] === '\\') i++;
    }
    throw new Error('unterminated JS string');
  }
  function regexp() {
    let charClass = false;
    for (i++; i < src.length; i++) {
      const c = src[i];
      if (/[\r\n\u2028\u2029]/.test(c)) break;
      if (c === '\\') { i++; continue; }
      if (c === '[') charClass = true;
      if (c === ']') charClass = false;
      if (c === '/' && !charClass) { i++; i += (match(word) ?? '').length; return; }
    }
    throw new Error('unterminated or ambiguous JS regular expression');
  }
  function template() {
    const from = ++i;
    let substitution = false;
    while (i < src.length) {
      if (src[i] === '\x60') { const end = i++; return substitution ? null : src.slice(from,end); }
      if (src[i] === '\\') { i += 2; continue; }
      if (src[i] === '$' && src[i+1] === '{') { substitution = true; i += 2; code(null,true); continue; }
      i++;
    }
    throw new Error('unterminated JS template');
  }
  function code(out, substitution = false) {
    let prev = '', prev2 = '', canRegex = true, statement = !substitution, hasLine = !substitution, start;
    let functionHead, closedFunction, asyncStatement = false;
    const parens = [], braces = [];
    const emit = (kind, value, allowRegex = false, beginStatement = false) => {
      if (out) { out.push(kind + ':' + value); locations?.push(start); }
      prev2 = prev;
      prev = kind === 'code' ? value : '<literal>';
      canRegex = allowRegex;
      statement = beginStatement;
      hasLine = false;
    };
    while (i < src.length) {
      start = i;
      const c = src[i], d = src[i+1];
      const ws = match(space);
      if (ws) { hasLine ||= /[\r\n\u2028\u2029]/.test(ws); i += ws.length; continue; }
      if ((c === '/' && d === '/') || (classic && (src.startsWith('<!--',i) || (hasLine && src.startsWith('-->',i))))) {
        line(); continue;
      }
      if (c === '/' && d === '*') {
        const end = src.indexOf('*/',i+2);
        if (end === -1) throw new Error('unterminated JS comment');
        hasLine ||= /[\r\n\u2028\u2029]/.test(src.slice(i+2,end)); i = end+2; continue;
      }
      if (c === '"' || c === "'") { emit('str', quoted(c)); continue; }
      if (c === '\x60') {
        const literal = template();
        // Keep a no-substitution template as one literal for static property
        // keys. Never re-scan its text as JS or match it as an ordinary token.
        if (literal === null) emit('opaque','template'); else emit('template',literal);
        continue;
      }
      if (c === '/' && canRegex) { regexp(); emit('opaque', 'regexp'); continue; }
      const name = match(word);
      if (name) {
        i += name.length;
        if (name === 'function' && prev !== '.' && prev !== '?.')
          functionHead = statement || asyncStatement || (hasLine && !canRegex);
        asyncStatement = name === 'async' && statement;
        emit('code', name, prev !== '.' && prev !== '?.' && beforeExpr.has(name), name === 'else' || name === 'do' || name === 'try' || name === 'finally');
        continue;
      }
      const digits = match(number);
      if (digits) { i += digits.length; emit('code',digits); continue; }
      const p = match(punct);
      if (!p) throw new Error('unsupported JS token at offset ' + i);
      i += p.length;
      if (p === '(') {
        parens.push({
          control: (control.has(prev) && prev2 !== '.' && prev2 !== '?.') || (prev === 'await' && prev2 === 'for'),
          declaration: functionHead
        });
        functionHead = undefined;
        emit('code',p,true);
      } else if (p === ')') {
        const header = parens.pop();
        closedFunction = header?.declaration;
        emit('code',p,header?.control,header?.control);
      } else if (p === '{') {
        // A standalone/control block can be followed by a regex statement;
        // an object or arrow body in an expression can be followed by division.
        const block = statement || prev === ')' || prev === '=>';
        braces.push(statement || (prev === ')' && closedFunction));
        emit('code',p,true,block);
      } else if (p === '}') {
        if (substitution && !braces.length) return;
        const endsStatement = braces.pop();
        emit('code',p,endsStatement,endsStatement);
      } else {
        emit('code',p,!['.', '?.', ']', '++', '--'].includes(p),p === ';');
      }
    }
    if (substitution) throw new Error('unterminated JS template substitution');
  }
  const out = [];
  code(out);
  return out;
}

function probeSites(haystack, needles, locations, body, preceding) {
  if (!needles.length) throw new Error('empty JS probe');
  const sites = [];
  for (let i = haystack.indexOf(needles[0]); i !== -1; i = haystack.indexOf(needles[0], i+1)) {
    if (!needles.every((token,k) => haystack[i+k] === token)) continue;
    const before = haystack[i-1] ?? '<start>';
    if (preceding ? !preceding.has(before) : ['code:.','code:?.','code:#','code:new'].includes(before)) continue;
    // Pick an interior token boundary, not part of an escaped character.
    const offsets = locations.slice(i+1,i+needles.length);
    const pos = offsets.find(at => body[at-1] !== '\\' && body[at] !== '\\');
    if (pos !== undefined) sites.push(pos);
  }
  return sites;
}

// Validate selected token boundaries with V8 as well. Inserting a private-use
// character at such a boundary is a syntax error in executable source, but is
// legal text in a JS comment, string, regex or template body. This backstop
// handles slash ambiguity without requiring the lexical pass to mimic V8.
function syntaxSites(source, sites, compile) {
  compile(source);
  return sites.filter(pos => {
    try { compile(source.slice(0,pos) + '\ue000' + source.slice(pos)); return false; }
    catch (e) {
      if (!(e instanceof SyntaxError)) throw e;
      return true;
    }
  });
}
function verifiedSites(body, sites, type) {
  if (type === 'classic') return syntaxSites(body,sites,source => new Script(source));
  // SourceTextModule parses without linking, evaluating, or importing the
  // game's scripts. This subprocess enables Node's built-in VM module API.
  const child = spawnSync(process.execPath, ['--experimental-vm-modules','--disable-warning=ExperimentalWarning','--input-type=module','-e', `
    import {readFileSync} from 'node:fs';
    import {SourceTextModule} from 'node:vm';
    const {body,sites} = JSON.parse(readFileSync(0,'utf8'));
    try { console.log(JSON.stringify((${syntaxSites.toString()})(body,sites,source => new SourceTextModule(source)))); }
    catch (e) { console.error(e.name + ': ' + e.message); process.exitCode = 1; }
  `], {input:JSON.stringify({body,sites}),encoding:'utf8'});
  if (child.error) throw child.error;
  if (child.status !== 0) throw new Error(child.stderr.trim() || 'Node module parser exited ' + child.status);
  return JSON.parse(child.stdout);
}

// Distinguish common statically named writes to the global from reads. Don't
// pretend to resolve aliases, arbitrary computed keys, eval or nested scope.
function fingerprintWrites(seq, locations, source) {
  const global = new Set(['code:window','code:self','code:globalThis']);
  const assignment = new Set(['=','+=','-=','*=','/=','%=','**=','&=','|=','^=','<<=','>>=','>>>=','&&=','||=','??='].map(p=>'code:'+p));
  const postfix = new Set(['code:++','code:--']);
  const unaryWrite = new Set(['code:delete', ...postfix]);
  const key = '__STARFALL_BUILD__';
  const literalKey = token => /^(?:str|template):([\s\S]*)$/.exec(token ?? '')?.[1];
  function fixedAtom(from, accept) {
    let depth=0, at=from;
    while (seq[at] === 'code:(') { depth++; at++; }
    const value = accept(seq[at++]);
    if (value === undefined) return {};
    while (depth-- > 0) if (seq[at++] !== 'code:)') return {};
    return { value, end:at };
  }
  const member = i => {
    const dot = seq[i] === 'code:.' || seq[i] === 'code:?.';
    const at = dot ? i+1 : i;
    if (seq[at] === 'code:[') {
      const fixed = fixedAtom(at+1,literalKey);
      if (seq[fixed.end] === 'code:]') return { key:fixed.value, end:fixed.end+1 };
    }
    if (dot && seq[at]?.startsWith('code:')) return { key:seq[at].slice(5), end:at+1 };
    return {};
  };
  // Recognize only redundant grouping of this known direct receiver/member;
  // do not interpret call arguments or arbitrary computed targets as aliases.
  const groupBefore = new Set(['(','{','}',',',';','=',':','?','=>','delete','++','--'].map(p=>'code:'+p));
  function around(start,end) {
    while (seq[start-1] === 'code:(' && seq[end] === 'code:)' &&
        (start === 1 || groupBefore.has(seq[start-2]))) {
      start--;
      end++;
    }
    return { start,end };
  }
  const notReceiver = i => !['code:.','code:?.','code:#'].includes(seq[i-1]);
  const out = [];
  const emit = (i, kind) => out.push({ kind, at:locations[i], site:locations[i+1], first:i === 0 });
  for (let i=0; i<seq.length; i++) {
    if (global.has(seq[i]) && notReceiver(i)) {
      const receiver = around(i,i+1);
      const target = member(receiver.end);
      if (target.key === key) {
        const ref = around(receiver.start,target.end);
        // Line terminators (including in comments) forbid postfix ++/--.
        // They do not prevent a following assignment like "= 1".
        const mutates = assignment.has(seq[ref.end]) || unaryWrite.has(seq[ref.start-1]) ||
          (postfix.has(seq[ref.end]) && !/[\r\n\u2028\u2029]/.test(source.slice(locations[ref.end-1],locations[ref.end])));
        if (mutates) emit(i,'property mutation');
      }
    }
    if ((seq[i] === 'code:Object' || seq[i] === 'code:Reflect') && notReceiver(i)) {
      const api = member(i+1);
      const arg = api.end + (seq[api.end] === 'code:?.' ? 2 : 1);
      if (seq[arg-1] !== 'code:(') continue;
      const receiver = fixedAtom(arg,token=>global.has(token) ? token : undefined);
      if (seq[receiver.end] !== 'code:,') continue;
      const propertyArg = receiver.end+1;
      if (['defineProperty','deleteProperty','set'].includes(api.key)) {
        const property = fixedAtom(propertyArg,literalKey);
        if (property.value === key && ['code:,','code:)'].includes(seq[property.end])) emit(i,api.key);
      } else if (['defineProperties','assign'].includes(api.key) && seq[propertyArg] === 'code:{') {
        // Only literal keys of the immediate properties argument.
        const brackets = [];
        for (let j=propertyArg; j<seq.length; j++) {
          const t = seq[j];
          if (['code:{','code:[','code:('].includes(t)) brackets.push(t);
          else if (['code:}','code:]','code:)'].includes(t)) brackets.pop();
          if (!brackets.length) break;
          if (brackets.length === 1 && (seq[j-1] === 'code:{' || seq[j-1] === 'code:,') &&
              [ 'str:'+key,'code:'+key ].includes(t) && ['code::','code:}', 'code:,'].includes(seq[j+1])) {
            emit(i,api.key);
            break;
          }
        }
      }
    }
  }
  return out;
}

function getArgs() {
  let file, expectedCommit;
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--expected-commit' && !expectedCommit && argv[i+1]) expectedCommit = argv[++i];
    else if (!arg.startsWith('-') && !file) file = arg;
    else throw new Error('usage: node scripts/verify-bundle.mjs [index.html] [--expected-commit FULL_SHA]');
  }
  // The no-argument local path uses the repository of this verifier, NOT
  // the artifact directory (which is untrusted and can contain its own Git).
  expectedCommit ??= execFileSync('git', ['rev-parse', '--verify', 'HEAD'], {
    cwd: new URL('../', import.meta.url), encoding: 'utf8', stdio: ['ignore','pipe','pipe']
  }).trim();
  if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(expectedCommit))
    throw new Error('--expected-commit must be a full lowercase Git commit SHA');
  return { input: path.resolve(file ?? 'pages-dist/index.html'), expectedCommit };
}

function inspect(input, expectedCommit) {
  const bytes = readFileSync(input);
  const html = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  let nodes;
  try { nodes = scan(html); }
  catch (e) { fail('markup',e.message); return; }
  const scripts = nodes.filter(n => n.name === 'script' && !('src' in n.attrs) && !('nomodule' in n.attrs));
  const module = scripts.filter(n => n.attrs.type === 'module');
  const classic = scripts.filter(n => ['', 'text/javascript', 'application/javascript'].includes(n.attrs.type ?? ''));
  const manifests = JSON.parse(readFileSync(new URL('./bundle-manifest.json', import.meta.url), 'utf8'));
  const requiredGroups = ['loading-progress','hud-equipment','coop-frame-sync','dual-entry','dollar-dollar'];
  if (manifests.schemaVersion !== 1 || !Array.isArray(manifests.groups) ||
      requiredGroups.some(id => manifests.groups.filter(g => g.id === id).length !== 1))
    throw new Error('manifest missing or duplicates a mandatory group');
  const byScript = new Map();
  const writes = [];
  for (const [type,pool] of [['module',module],['classic',classic]]) {
    const probes = new Map();
    for (const p of manifests.groups.flatMap(g => g[type] ?? [])) {
      const text = typeof p === 'string' ? p : p.code;
      const before = p.before?.map(token => token === '<start>' ? token : 'code:'+token);
      if (probes.has(text)) throw new Error('duplicate JS probe: ' + text);
      probes.set(text,{ needle:tokens(text,type === 'classic'), before:before && new Set(before) });
    }
    for (const n of pool) {
      try {
        const locations = [];
        const haystack = tokens(n.body,type === 'classic',locations);
        const sites = [...probes].map(([text,{needle,before}]) => [text,probeSites(haystack,needle,locations,n.body,before)]);
        const foundWrites = fingerprintWrites(haystack,locations,n.body);
        const actual = new Set(verifiedSites(n.body,[...new Set([...sites.flatMap(([,p])=>p),...foundWrites.map(w=>w.site)])],type));
        byScript.set(n,new Set(sites.filter(([,p])=>p.some(at=>actual.has(at))).map(([name])=>name)));
        writes.push(...foundWrites.filter(w=>actual.has(w.site)).map(w=>({...w,node:n,type})));
      } catch (e) {
        fail('js-syntax-or-lex', { type, at:n.at, detail:e.message });
        byScript.set(n,new Set());
      }
    }
  }
  for (const g of manifests.groups) {
    const missing = [];
    const probes = [g.module, g.classic, g.elements].flatMap(list => list ?? []);
    if (!probes.length) throw new Error('empty manifest group: ' + g.id);
    for (const s of g.elements ?? []) {
      const matches = nodes.filter(n => n.name === s.tag &&
        Object.entries(s.attrs).every(([key,value]) => n.attrs[key] === value) &&
        (s.text === undefined || html.slice(n.bodyAt, html.indexOf('<', n.bodyAt)).trim() === s.text));
      const ids = s.attrs.id ? nodes.filter(n => n.attrs.id === s.attrs.id).length : 1;
      if (matches.length !== 1 || ids !== 1) missing.push({ element:s, found:matches.length, matchingIds:ids });
    }
    for (const [type, pool] of [['module',module],['classic',classic]]) {
      if (!g[type]) continue;
      const texts = g[type].map(p=>typeof p === 'string' ? p : p.code);
      const has = (n, text) => byScript.get(n).has(text);
      if (!pool.some(n => texts.every(text => has(n,text)))) {
        const absent = texts.filter(text => !pool.some(n => has(n,text)));
        missing.push({ script:type, missing: absent.length ? absent : ['required statements are not in the same inline script'] });
      }
    }
    checks[g.id] = !missing.length;
    if (missing.length) fail(g.id, missing);
  }

  const relative = [];
  // Build output is first-party generated UTF-8; these are static literal URL
  // references, not a claim to resolve arbitrary URLs assembled by executing JS.
  const record = (area, value) => relative.push({ area, value: value.slice(0, 110) });
  const css = (area, text) => {
    for (const m of text.matchAll(/(?:url\(\s*|@import\s+)["']?\s*\.\/[^)'";\s]*/gi)) record(area,m[0]);
  };
  for (const n of nodes) {
    for (const [k,v] of Object.entries(n.attrs)) {
      if (['href','src','xlink:href','action','formaction','poster','data','background'].includes(k) && /^\s*\.\//.test(v))
        record(n.name + ':' + k, v);
      if (['srcset','imagesrcset'].includes(k) && /(?:^|,)\s*\.\//.test(v)) record(n.name + ':' + k, v);
      if (k === 'style') css('inline style', v);
    }
    if (n.name === 'style') css('stylesheet', n.body);
    // Also catches side-effect, dynamic import and literal new URL/fetch.
    if (n.name === 'script') for (const m of n.body.matchAll(/["'\x60]\.\/[^"'\x60\s]{0,100}/g)) record('script relative literal',m[0]);
  }
  checks['no-relative-links'] = !relative.length;
  if (relative.length) fail('no-relative-links',relative);

  // Both slots must be real head nodes in their emitted form, not JS text, a
  // mutable property/assignment, a duplicate shadow ID, or an inert JSON script.
  const metas = nodes.filter(n => n.name === 'meta' && n.attrs.name?.toLowerCase() === 'starfall-build-id');
  const meta = metas[0];
  const metaMatch = meta?.open.match(/^<meta name="starfall-build-id" content="([^"]+)">$/);
  const official = /^Object\.defineProperty\(window,"__STARFALL_BUILD__",\{value:"([^"]+)",writable:false,configurable:false\}\);/;
  // Check real document order (not the module/classic scan order). The
  // generator emits the head stamp before any other script element; don't
  // try to infer MIME execution order or whether a preceding script runs.
  const firstScript = nodes.find(n=>n.name === 'script');
  const global = writes.find(w=>w.type === 'classic' && w.node.inHead && w.first &&
    official.test(w.node.body.slice(w.at)));
  const globalMatch = global?.node.body.slice(global.at).match(official);
  const stampFirst = global?.node === firstScript && (meta?.at ?? Infinity) < firstScript?.at;
  const slotsOK = metas.length === 1 && meta.inHead && metaMatch && writes.length === 1 && globalMatch;
  const before = failures.length;
  let sidecar;
  try { sidecar = JSON.parse(readFileSync(path.join(path.dirname(input),'version.json'),'utf8')); }
  catch (e) { fail('fingerprint','version.json: ' + e.message); }
  if (writes.length > 1)
    fail('fingerprint', {detail:'duplicate definition or mutation of window.__STARFALL_BUILD__',
      writes:writes.map(w=>({kind:w.kind,at:w.node.bodyAt+w.at})),
      stampOrder:global && !stampFirst ? 'official build stamp must be the first script, after the build meta' : undefined});
  else if (!slotsOK) fail('fingerprint','expected one canonical head meta and one read-only window property');
  else if (!stampFirst) fail('fingerprint','official build stamp must be the first script, after the build meta');
  if (slotsOK) {
    const id = metaMatch[1];
    const parsed = /^([a-f0-9]{12,64})-(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z)-([a-f0-9]{8})$/.exec(id);
    const validUTC = parsed && Number.isFinite(Date.parse(parsed[2])) && new Date(parsed[2]).toISOString() === parsed[2];
    if (!validUTC) fail('fingerprint','invalid git-UTC-hash8 format');
    if (parsed && !expectedCommit.startsWith(parsed[1]))
      fail('fingerprint', { detail:'BUILD_ID commit does not match trusted checkout', actualCommit:parsed[1], expectedCommit });
    if (id !== globalMatch[1] || id !== sidecar?.buildId) fail('fingerprint','meta, global and version.json do not agree');
    const edits = [[meta.at + meta.open.indexOf('content="') + 9, id.length],
      [global.node.bodyAt + global.at + globalMatch[0].indexOf('value:"') + 7, globalMatch[1].length]];
    let normalized = html;
    for (const [start,length] of edits.sort((a,b)=>b[0]-a[0])) normalized = normalized.slice(0,start) + normalized.slice(start+length);
    const sum = digest(normalized);
    if (sum !== sidecar?.normalizedSha256 || sum.slice(0,8) !== parsed?.[3]) fail('fingerprint','normalized SHA-256 or suffix mismatch');
    if (digest(bytes) !== sidecar?.sha256) fail('fingerprint','final index.html SHA-256 mismatch');
    checks.buildId = id;
  }
  checks.fingerprint = failures.length === before;
}
let file;
try {
  const { input, expectedCommit } = getArgs();
  file = path.basename(input);
  inspect(input, expectedCommit);
} catch (e) { fail('input-or-contract',e.message); }
console.log(JSON.stringify({ ok: failures.length === 0, file, checks, failures }, null, 2));
process.exitCode = failures.length ? 1 : 0;
