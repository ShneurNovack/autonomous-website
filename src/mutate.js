// Turns the model's raw text into changes. Only complete tags count, so a cut-off reply is harmless.
import { syntaxError } from './guard.js';

const MAX_BODY = 48000, MAX_PART = 16000, MAX_PARTS = 40;
const NAME = '([a-zA-Z0-9_-]{1,40})';
const unfence = c => c.replace(/^\s*```[a-z]*\n/i, '').replace(/\n?```\s*$/, '').replace(/^\n+|\s+$/g, '');
const unscript = c => c.replace(/^\s*<(script|style)[^>]*>/i, '').replace(/<\/(script|style)>\s*$/i, '');
const one = (t, tag) => t.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`))?.[1].trim();
export const plain = t => t.replace(/\s*\u2014\s*/g, ', ');

export function mutate(text, before) {
  const parts = new Map(before.map(p => [p.name, { ...p }]));
  const problems = [], ops = [], looks = [];
  const re = new RegExp(`<put\\s+kind="(html|css|js)"\\s+name="${NAME}"\\s*>([\\s\\S]*?)</put>|<edit\\s+name="${NAME}"\\s*>\\s*<find>([\\s\\S]*?)</find>\\s*<replace>([\\s\\S]*?)</replace>\\s*</edit>|<drop\\s+name="${NAME}"\\s*/?>|<look\\s+name="${NAME}"\\s*/?>`, 'g');
  for (const m of text.matchAll(re)) {
    if (m[1]) {
      let code = unfence(m[3]);
      if (m[1] !== 'html') code = unscript(code);
      const old = parts.get(m[2]);
      if (code.length > MAX_PART) { problems.push(`"${m[2]}" was too big (${code.length} characters) and was not saved. Split it up.`); continue; }
      if (!old && parts.size >= MAX_PARTS) { problems.push(`You have ${MAX_PARTS} parts already. Drop some before adding "${m[2]}".`); continue; }
      const broken = m[1] === 'js' && syntaxError(code);
      if (broken) { problems.push(`js "${m[2]}" does not parse and was not saved: ${broken}`); continue; }
      const total = [...parts.values()].reduce((n, p) => n + (p.name === m[2] ? 0 : p.code.length), code.length);
      if (total > MAX_BODY) { problems.push(`Your body is full, so "${m[2]}" was not saved. Drop or shrink something.`); continue; }
      if (old && old.kind !== m[1]) parts.delete(m[2]);
      parts.set(m[2], { kind: m[1], name: m[2], code });
    } else if (m[4]) {
      const p = parts.get(m[4]);
      const find = m[5].replace(/^\n|\n$/g, '');
      const hits = p && find ? p.code.split(find).length - 1 : 0;
      if (hits !== 1) { problems.push(`Edit to "${m[4]}" failed: ${p ? `the text to find occurs ${hits} times, it must occur exactly once` : 'no such part'}.`); continue; }
      const code = p.code.split(find).join(m[6].replace(/^\n|\n$/g, ''));
      if (code.length > MAX_PART) { problems.push(`Edit to "${m[4]}" made it too big.`); continue; }
      const broken = p.kind === 'js' && syntaxError(code);
      if (broken) { problems.push(`Edit to "${m[4]}" would break its syntax and was not saved: ${broken}`); continue; }
      p.code = code;
    } else if (m[7]) parts.delete(m[7]);
    else if (m[8]) looks.push(m[8]);
  }
  if ((text.match(/<put\s/g) || []).length > (text.match(/<\/put>/g) || []).length)
    problems.push('Your last reply was cut off, so its final part was lost. Write smaller parts.');
  const was = new Map(before.map(p => [p.name, p]));
  for (const [name, p] of was) if (!parts.has(name) || parts.get(name).kind !== p.kind) ops.push({ drop: name });
  for (const p of parts.values()) {
    const o = was.get(p.name);
    if (!o || o.kind !== p.kind || o.code !== p.code) ops.push({ kind: p.kind, name: p.name, code: p.code });
  }
  const wait = Number(text.match(/<wait\s+seconds="([\d.]+)"/)?.[1]);
  return {
    ops, parts: [...parts.values()], problems, looks,
    thought: plain(one(text, 'thought') || '').slice(0, 300),
    title: plain(one(text, 'title') || '').slice(0, 80),
    notes: one(text, 'notes')?.slice(0, 1500),
    wait: Math.min(20, Math.max(2, Number.isFinite(wait) ? wait : 3)),
  };
}
