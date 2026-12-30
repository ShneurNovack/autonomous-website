import { DurableObject } from 'cloudflare:workers';
import SHELL from './shell.html';
import WORLD from './world.html';
import { SYSTEM, buildPrompt } from './prompt.js';
import { mutate } from './mutate.js';
import { SEEDS } from './seeds.js';
import { wire } from './guard.js';

const FRESH = 20000; // a tab counts as watching if it was visible and responding this recently
const today = () => new Date().toISOString().slice(0, 10);
const clip = (v, n) => String(v ?? '').replace(/\s+/g, ' ').slice(0, n);
const age = ms => { const m = Math.floor(ms / 60000); return m < 60 ? `${m} minutes` : m < 2880 ? `${Math.floor(m / 60)} hours` : `${Math.floor(m / 1440)} days`; };

export class Being extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.events = []; this.whispers = []; this.problems = []; this.looks = [];
    this.layout = ''; this.thinking = false; this.status = 'awake';
    ctx.blockConcurrencyWhile(async () => {
      this.sql.exec(`CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS memory (k TEXT PRIMARY KEY, v TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS revs (rev INTEGER PRIMARY KEY, ts INTEGER NOT NULL, thought TEXT NOT NULL, title TEXT NOT NULL, undo INTEGER NOT NULL DEFAULT 0, parts TEXT);`);
      if (!this.get('born')) {
        const s = SEEDS[Math.floor(Math.random() * SEEDS.length)];
        this.set('born', Date.now());
        this.save([{ kind: 'css', name: 'template-style', code: s.css, rev: 0 }, { kind: 'html', name: 'template', code: s.html, rev: 0 }], 'I was born as a template.', s.title);
        this.set('ok', 0);
      }
    });
  }
  get(k) { const r = this.sql.exec('SELECT v FROM kv WHERE k=?', k).toArray()[0]; return r ? JSON.parse(r.v) : undefined; }
  set(k, v) { this.sql.exec('INSERT INTO kv VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v', k, JSON.stringify(v)); }
  current() { const r = this.sql.exec('SELECT * FROM revs ORDER BY rev DESC LIMIT 1').toArray()[0]; return { ...r, parts: JSON.parse(r.parts) }; }

  save(parts, thought, title, undo = 0) {
    const last = this.sql.exec('SELECT MAX(rev) r FROM revs').one().r;
    const rev = last === null ? 0 : last + 1;
    this.sql.exec('INSERT INTO revs VALUES (?,?,?,?,?,?)', rev, Date.now(), thought, title, undo, JSON.stringify(parts));
    // Keep every recent self, then every tenth one.
    this.sql.exec('UPDATE revs SET parts=NULL WHERE rev<? AND rev%10!=0 AND parts IS NOT NULL', rev - 60);
    return rev;
  }

  spent() { const s = this.get('spend'); return s?.day === today() ? s.usd : 0; }
  budget() { return Number(this.env.DAILY_BUDGET_USD) || 0; }
  seen(ws) { return ws.deserializeAttachment() || {}; }
  watchers() { const now = Date.now(); return this.ctx.getWebSockets().filter(w => { const a = this.seen(w); return a.visible && now - a.at < FRESH; }).length; }
  send(ws, m) { try { ws.send(JSON.stringify(m)); } catch {} }
  cast(m) { const t = JSON.stringify(m); for (const w of this.ctx.getWebSockets()) try { w.send(t); } catch {} }
  setStatus(s) { if (s !== this.status) { this.status = s; this.cast({ t: 'status', status: s }); } }

  async wake() {
    if (this.thinking || await this.ctx.storage.getAlarm() !== null) return;
    if (this.spent() >= this.budget()) return this.setStatus('asleep');
    await this.ctx.storage.setAlarm(Date.now() + 800);
  }

  // A change nobody's browser survived gets taken back.
  undoIfFrozen(reported) {
    const cur = this.current();
    if (cur.undo || cur.rev === 0) return;
    const old = Date.now() - cur.ts;
    const neverRan = (this.get('ok') ?? 0) < cur.rev && old > 15000;
    if (!neverRan && !(reported === cur.rev && old < 180000)) return;
    const prev = this.sql.exec('SELECT * FROM revs WHERE rev<? AND parts IS NOT NULL ORDER BY rev DESC LIMIT 1', cur.rev).toArray()[0];
    if (!prev) return;
    this.save(JSON.parse(prev.parts), 'That last change froze me. I took it back.', prev.title, 1);
    this.problems.push('Your last change made the page freeze, so it was undone. Probably an endless loop or too much work per frame.');
    this.cast(this.hello());
  }

  hello() {
    const c = this.current();
    return {
      t: 'world', rev: c.rev, title: c.title, thought: c.thought, parts: wire(c.parts), status: this.status, viewers: Math.max(1, this.ctx.getWebSockets().length),
      memory: Object.fromEntries(this.sql.exec('SELECT k,v FROM memory').toArray().map(r => [r.k, JSON.parse(r.v)])),
    };
  }

  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === '/live') {
      if (this.ctx.getWebSockets().length >= 300) return new Response('Full', { status: 503 });
      const froze = url.searchParams.get('froze');
      this.undoIfFrozen(froze ? Number(froze) : undefined);
      const { 0: client, 1: server } = new WebSocketPair();
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment({ at: Date.now(), visible: true });
      if (this.spent() >= this.budget()) this.status = 'asleep'; else if (this.status === 'asleep') this.status = 'awake';
      this.send(server, this.hello());
      this.cast({ t: 'viewers', n: this.ctx.getWebSockets().length });
      if (!froze) this.event("Someone opened you.");
      await this.wake();
      return new Response(null, { status: 101, webSocket: client });
    }
    if (url.pathname === '/past') {
      return Response.json(this.sql.exec('SELECT rev, ts, thought, title, parts IS NOT NULL AS viewable FROM revs ORDER BY rev DESC LIMIT 400').toArray());
    }
    const m = url.pathname.match(/^\/past\/(\d{1,9})$/);
    if (m) {
      const r = this.sql.exec('SELECT * FROM revs WHERE rev=? AND parts IS NOT NULL', Number(m[1])).toArray()[0];
      return r ? Response.json({ ...r, parts: wire(JSON.parse(r.parts)) }) : new Response('Not found', { status: 404 });
    }
    return new Response('Not found', { status: 404 });
  }

  event(e) { if (this.events.length < 25 && !this.events.includes(e)) this.events.push(e); }

  async webSocketMessage(ws, raw) {
    if (typeof raw !== 'string' || raw.length > 6000) return;
    let m; try { m = JSON.parse(raw); } catch { return; }
    const a = this.seen(ws), now = Date.now();
    // Simple per-tab allowance: 40 messages every 10 seconds.
    if (now - (a.win || 0) > 10000) { a.win = now; a.n = 0; }
    if (++a.n > 40) { ws.serializeAttachment(a); return; }
    if (m.t === 'alive') {
      a.at = now; a.visible = !!m.visible;
      ws.serializeAttachment(a);
      const rev = this.current().rev;
      if (m.rev === rev && (this.get('ok') ?? 0) < rev) this.set('ok', rev);
      if (m.layout) this.layout = clip(m.layout, 1200);
      if (Array.isArray(m.events)) for (const e of m.events.slice(0, 6)) this.event(clip(e, 160));
      if (a.visible) await this.wake();
      return;
    }
    if (m.t === 'whisper' && now - (a.whispered || 0) > 3000) {
      const text = clip(m.text, 240).trim();
      a.whispered = now;
      if (text && this.whispers.length < 12) { this.whispers.push(text); this.send(ws, { t: 'heard' }); }
    } else if (m.t === 'error') {
      const e = clip(m.text, 300);
      if (this.problems.length < 8 && !this.problems.includes(e)) this.problems.push(e);
    } else if (m.t === 'remember') {
      const k = clip(m.key, 60), v = JSON.stringify(m.value ?? null);
      const known = this.sql.exec('SELECT 1 FROM memory WHERE k=?', k).toArray().length;
      if (k && v.length <= 3000 && (known || this.sql.exec('SELECT COUNT(*) c FROM memory').one().c < 100)) {
        this.sql.exec('INSERT INTO memory VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v', k, v);
        for (const w of this.ctx.getWebSockets()) if (w !== ws) this.send(w, { t: 'memory', key: k, value: m.value ?? null });
      }
    }
    ws.serializeAttachment(a);
  }
  async webSocketClose(ws) { try { ws.close(); } catch {} this.cast({ t: 'viewers', n: this.ctx.getWebSockets().filter(w => w !== ws).length }); }
  async webSocketError() {}

  async alarm() {
    if (this.thinking || !this.watchers()) return; // nobody is here, so nothing happens
    // Never build on a change until somebody's page has survived it.
    const cur = this.current();
    if ((this.get('ok') ?? 0) < cur.rev) {
      if (Date.now() - cur.ts > 15000) this.undoIfFrozen();
      if (Date.now() - cur.ts < 60000) return this.ctx.storage.setAlarm(Date.now() + 1500);
    }
    if (this.spent() >= this.budget()) return this.setStatus('asleep');
    this.thinking = true;
    let wait = 3;
    try { wait = await this.think(); this.fails = 0; }
    catch (e) {
      console.error('think failed', e?.stack || e);
      this.fails = (this.fails || 0) + 1;
      wait = Math.min(300, 8 * 2 ** this.fails);
      this.setStatus('dazed');
    } finally { this.thinking = false; }
    if (this.spent() >= this.budget()) return this.setStatus('asleep');
    if (this.watchers()) await this.ctx.storage.setAlarm(Date.now() + wait * 1000);
  }

  async think() {
    this.setStatus('thinking');
    const cur = this.current();
    const take = k => { const v = this[k]; this[k] = []; return v; };
    // Count wakings spent blank, so it knows when patching is not working.
    const blank = this.layout.includes('ALMOST EVERYTHING IS THE SAME SHADE') ? (this.get('blank') ?? 0) + 1 : 0;
    this.set('blank', blank);
    const input = { events: take('events'), whispers: take('whispers'), problems: take('problems'), looks: take('looks') };
    const prompt = buildPrompt({
      ...input, blank, rev: cur.rev, now: Date.now(), age: age(Date.now() - this.get('born')), viewers: this.watchers(), notes: this.get('notes'),
      thoughts: this.sql.exec('SELECT rev, thought FROM revs ORDER BY rev DESC LIMIT 12').toArray().reverse(),
      parts: cur.parts, layout: this.layout, memory: this.sql.exec('SELECT k FROM memory').toArray().map(r => r.k),
    });
    let text;
    try { text = await this.ask(prompt); }
    catch (e) { for (const k in input) this[k] = [...input[k], ...this[k]].slice(0, 12); throw e; }
    const r = mutate(text, cur.parts);
    this.problems.push(...r.problems);
    this.looks = r.looks;
    if (r.notes) this.set('notes', r.notes);
    // The world may have been undone while thinking. If so, drop this change rather than build on a dead body.
    if (this.current().rev === cur.rev && (r.thought || r.ops.length)) {
      const changed = new Set(r.ops.map(o => o.name).filter(Boolean));
      const rev = cur.rev + 1;
      const parts = r.parts.map(p => ({ ...p, rev: changed.has(p.name) ? rev : p.rev ?? 0 }));
      const thought = r.thought || 'I changed something.', title = r.title || cur.title;
      this.save(parts, thought, title);
      this.cast({ t: 'patch', rev, ops: wire(r.ops), thought, title });
    }
    this.setStatus('awake');
    return r.wait;
  }

  async ask(prompt) {
    const stream = await this.env.AI.run(this.env.MODEL, {
      messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: prompt }],
      stream: true, stream_options: { include_usage: true }, max_tokens: 6000, temperature: 1, ...MODEL_OPTIONS,
    }, { signal: AbortSignal.timeout(120000) });
    let text = '', buf = '', usage, reasoned = 0, shown = 0;
    const charge = () => {
      const tin = usage?.prompt_tokens ?? Math.ceil((SYSTEM.length + prompt.length) / 3.5);
      const tout = usage?.completion_tokens ?? Math.ceil((text.length + reasoned) / 3.5);
      // Cloudflare reports the exact cost in neurons ($0.011 per 1,000). Token prices are the fallback.
      const usd = usage?.neurons && usage.completion_tokens > 20 && usage.neurons > tout / 100 ? usage.neurons * 0.000011 : (tin * Number(this.env.PRICE_IN) + tout * Number(this.env.PRICE_OUT)) / 1e6;
      this.set('spend', { day: today(), usd: this.spent() + usd });
      console.log(JSON.stringify({ tin, tout, usd, spentToday: this.spent() }));
    };
    try {
      for await (const chunk of stream.pipeThrough(new TextDecoderStream())) {
        buf += chunk;
        const lines = buf.split('\n'); buf = lines.pop();
        for (const l of lines) {
          if (!l.startsWith('data:') || l.includes('[DONE]')) continue;
          let d; try { d = JSON.parse(l.slice(5)); } catch { continue; }
          if (d.usage && (d.usage.completion_tokens || 0) >= (usage?.completion_tokens || 0)) usage = d.usage;
          const c = d.choices?.[0]?.delta;
          reasoned += (c?.reasoning_content || c?.reasoning || '').length;
          text += c?.content ?? (d.choices ? '' : d.response ?? '');
        }
        // Let people watch it write itself.
        if (text.length - shown > 60) { this.cast({ t: 'typing', text: text.slice(shown).slice(-400) }); shown = text.length; }
      }
    } finally { charge(); }
    if (!text.trim()) throw new Error('empty reply');
    return text;
  }
}
// Instinct only. With reasoning on, the model can spend its whole reply deliberating and never act.
const MODEL_OPTIONS = { reasoning_effort: 'none', chat_template_kwargs: { enable_thinking: false, thinking: false } };

const page = (body, csp) => new Response(body, { headers: { 'content-type': 'text/html;charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff', 'content-security-policy': csp } });

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const being = () => env.BEING.getByName(env.WORLD);
    if (url.pathname === '/') return page(SHELL, "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
    // The AI's code only ever runs here: no origin, no network, no way out of the frame.
    if (url.pathname === '/world') return page(WORLD, "sandbox allow-scripts allow-pointer-lock; default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; worker-src blob:; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com data:; img-src data: blob:; media-src data: blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'");
    if (url.pathname === '/live') {
      if (req.headers.get('upgrade') !== 'websocket') return new Response('Expected websocket', { status: 426 });
      const o = req.headers.get('origin');
      if (!o || new URL(o).host !== url.host) return new Response('No', { status: 403 });
      return being().fetch(req);
    }
    if (/^\/past(\/\d+)?$/.test(url.pathname) && req.method === 'GET') return being().fetch(req);
    return new Response('Not found', { status: 404 });
  },
};
