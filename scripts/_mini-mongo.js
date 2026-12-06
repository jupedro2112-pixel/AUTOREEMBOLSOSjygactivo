/**
 * Mini "Mongo" en memoria para los tests en frío (este repo no tiene node_modules: no hay mongod ni mongoose al correr los tests).
 * Implementa SOLO lo que usan `src/services/fraudRadar.js` y `src/services/datosIaService.js`: find / findOne / distinct /
 * countDocuments / aggregate con $match, $sort, $group, $project, $unwind, $limit y las expresiones que aparecen en esos archivos.
 * Si un servicio empieza a usar un operador que acá no está, TIRA (no devuelve un resultado inventado).
 * Cada consulta anota si se le puso tope de tiempo (`maxTimeMS` / `option({maxTimeMS})`) en `log`.
 * No es un test: lo cargan test-fraud-radar.js y test-datos-ia.js.
 */
'use strict';
const val = (v) => (v instanceof Date ? v.getTime() : v);
const get = (doc, path) => { let cur = doc; for (const k of String(path).split('.')) { if (cur == null) return undefined; if (Array.isArray(cur) && !/^\d+$/.test(k)) { cur = cur.map((x) => (x == null ? undefined : x[k])).filter((x) => x !== undefined); continue; } cur = cur[k]; } return cur; };
const eq = (a, b) => (a == null && b == null) || val(a) === val(b);
function test(fieldVal, cond) {
  const many = Array.isArray(fieldVal) ? fieldVal : [fieldVal];
  if (cond instanceof RegExp) return many.some((x) => typeof x === 'string' && cond.test(x));
  if (cond === null || typeof cond !== 'object' || cond instanceof Date) return many.some((x) => eq(x, cond)) || (cond == null && (fieldVal == null || (Array.isArray(fieldVal) && !fieldVal.length)));
  return Object.keys(cond).every((op) => {
    const c = cond[op];
    if (op === '$in') return c.some((w) => (w == null ? fieldVal == null : many.some((x) => eq(x, w))));
    if (op === '$nin') return !c.some((w) => (w == null ? fieldVal == null : many.some((x) => eq(x, w))));
    if (op === '$ne') return !(c == null ? fieldVal == null : many.some((x) => eq(x, c)));
    if (op === '$gte') return many.some((x) => x != null && val(x) >= val(c));
    if (op === '$gt') return many.some((x) => x != null && val(x) > val(c));
    if (op === '$lte') return many.some((x) => x != null && val(x) <= val(c));
    if (op === '$lt') return many.some((x) => x != null && val(x) < val(c));
    if (op === '$exists') return (fieldVal !== undefined) === !!c;
    if (op === '$not') return !test(fieldVal, c);
    throw new Error('mini-mongo: operador de consulta no soportado ' + op);
  });
}
function matches(doc, q) {
  return Object.keys(q || {}).every((k) => {
    if (k === '$or') return q[k].some((s) => matches(doc, s));
    if (k === '$and') return q[k].every((s) => matches(doc, s));
    if (k[0] === '$') throw new Error('mini-mongo: operador no soportado ' + k);
    return test(get(doc, k), q[k]);
  });
}
const REMOVE = Symbol('REMOVE');
const tzMs = (tz) => { const m = /^([+-])(\d{2}):(\d{2})$/.exec(tz || '+00:00'); if (!m) throw new Error('mini-mongo: timezone ' + tz); return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) * 60000; };
function ev(e, doc) {
  if (typeof e === 'string') { if (e === '$$REMOVE') return REMOVE; return e[0] === '$' ? get(doc, e.slice(1)) : e; }
  if (e === null || typeof e !== 'object' || e instanceof Date) return e;
  if (Array.isArray(e)) return e.map((x) => ev(x, doc));
  const ks = Object.keys(e);
  if (ks.length === 1 && ks[0][0] === '$') {
    const op = ks[0], a = e[op];
    if (op === '$literal') return a;
    if (op === '$dateToString') { const d = ev(a.date, doc); if (d == null) return null; const t = new Date(new Date(d).getTime() + tzMs(a.timezone)).toISOString(); if (a.format === '%Y-%m-%d') return t.slice(0, 10); if (a.format === '%Y-%m') return t.slice(0, 7); throw new Error('mini-mongo: formato ' + a.format); }
    if (op === '$dateTrunc') { if (a.unit !== 'week' || a.startOfWeek !== 'monday') throw new Error('mini-mongo: $dateTrunc'); const off = tzMs(a.timezone); const d = new Date(new Date(ev(a.date, doc)).getTime() + off); d.setUTCHours(0, 0, 0, 0); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return new Date(d.getTime() - off); }
    if (op === '$cond') { const [c, t, f] = Array.isArray(a) ? a : [a.if, a.then, a.else]; return ev(c, doc) ? ev(t, doc) : ev(f, doc); }
    if (op === '$and') return a.every((x) => !!ev(x, doc));
    if (op === '$gte') { const [x, y] = ev(a, doc); return val(x) >= val(y); }
    if (op === '$lte') { const [x, y] = ev(a, doc); return val(x) <= val(y); }
    if (op === '$lt') { const [x, y] = ev(a, doc); return val(x) < val(y); }
    if (op === '$ifNull') { const [x, y] = a; const v = ev(x, doc); return v == null ? ev(y, doc) : v; }
    if (op === '$subtract') { const [x, y] = ev(a, doc); return val(x) - val(y); }
    if (op === '$divide') { const [x, y] = ev(a, doc); return x / y; }
    if (op === '$max') return Math.max(...ev(a, doc).map(Number));
    if (op === '$concatArrays') return [].concat(...ev(a, doc).map((x) => x || []));
    if (op === '$map') { const arr = ev(a.input, doc) || []; return arr.map((it) => ev(a.in, Object.assign({}, doc, { ['$' + a.as]: it }))); }
    throw new Error('mini-mongo: expresión no soportada ' + op);
  }
  const o = {}; for (const k of ks) o[k] = ev(e[k], doc); return o;
}
function runPipeline(rows, pipeline) {
  let out = rows.slice();
  for (const st of pipeline) {
    const op = Object.keys(st)[0], a = st[op];
    if (op === '$match') out = out.filter((d) => matches(d, a));
    else if (op === '$sort') { const ks = Object.keys(a); out = out.slice().sort((x, y) => { for (const k of ks) { const p = val(get(x, k)), q = val(get(y, k)); if (p < q) return -a[k]; if (p > q) return a[k]; } return 0; }); }
    else if (op === '$limit') out = out.slice(0, a);
    else if (op === '$unwind') { const f = String(a).slice(1); out = out.flatMap((d) => { const v = get(d, f); return Array.isArray(v) ? v.map((x) => Object.assign({}, d, { [f]: x })) : (v == null ? [] : [d]); }); }
    else if (op === '$group') {
      const groups = new Map();
      for (const d of out) {
        const id = ev(a._id, d); const key = JSON.stringify(id === undefined ? null : id);
        let g = groups.get(key); if (!g) { g = { _id: id === undefined ? null : id, _n: 0 }; groups.set(key, g); }
        for (const f of Object.keys(a)) {
          if (f === '_id') continue;
          const acc = Object.keys(a[f])[0], v = ev(a[f][acc], d);
          if (acc === '$sum') g[f] = (g[f] || 0) + (typeof v === 'number' ? v : 0);
          else if (acc === '$min') { if (v != null && (g[f] == null || val(v) < val(g[f]))) g[f] = v; }
          else if (acc === '$max') { if (v != null && (g[f] == null || val(v) > val(g[f]))) g[f] = v; }
          else if (acc === '$first') { if (!g._n) g[f] = v === undefined ? null : v; }
          else if (acc === '$push') (g[f] = g[f] || []).push(v);
          else if (acc === '$addToSet') { g[f] = g[f] || []; if (v !== undefined && !g[f].some((x) => JSON.stringify(x) === JSON.stringify(v))) g[f].push(v); }
          else throw new Error('mini-mongo: acumulador no soportado ' + acc);
        }
        g._n++;
      }
      out = [...groups.values()].map((g) => { const o = Object.assign({}, g); delete o._n; return o; });
    } else if (op === '$project') {
      out = out.map((d) => { const o = { _id: d._id }; for (const f of Object.keys(a)) { if (a[f] === 1) { if (d[f] !== undefined) o[f] = d[f]; } else { const v = ev(a[f], d); if (v !== REMOVE && v !== undefined) o[f] = v; } } return o; });
    } else throw new Error('mini-mongo: etapa no soportada ' + op);
  }
  return out;
}
function collection(name, rows, log) {
  const data = rows || [];
  const query = (kind, run, detail) => {
    const entry = { coll: name, kind, maxTimeMS: null, detail }; if (log) log.push(entry);
    const q = { select() { return q; }, sort(s) { q._sort = s; return q; }, limit(n) { q._limit = n; return q; }, lean() { return q; }, allowDiskUse() { return q; },
      maxTimeMS(ms) { entry.maxTimeMS = ms; return q; }, option(o) { if (o && o.maxTimeMS) entry.maxTimeMS = o.maxTimeMS; return q; },
      then(res, rej) { return new Promise((r) => r(run(q))).then(res, rej); }, catch(rej) { return q.then(undefined, rej); } };
    return q;
  };
  const sorted = (arr, q) => { let o = arr; if (q._sort) o = runPipeline(o, [{ $sort: q._sort }]); if (q._limit) o = o.slice(0, q._limit); return o; };
  return {
    _rows: data,
    find: (f) => query('find', (q) => sorted(data.filter((d) => matches(d, f || {})), q), f),
    findOne: (f) => query('findOne', (q) => sorted(data.filter((d) => matches(d, f || {})), q)[0] || null, f),
    distinct: (field, f) => query('distinct', () => { const s = []; for (const d of data.filter((x) => matches(x, f || {}))) { const v = get(d, field); for (const x of (Array.isArray(v) ? v : [v])) if (x !== undefined && !s.some((y) => eq(y, x))) s.push(x); } return s; }, f),
    countDocuments: (f) => query('countDocuments', () => data.filter((d) => matches(d, f || {})).length, f),
    aggregate: (pipeline) => query('aggregate', () => runPipeline(data, pipeline), pipeline)
  };
}
module.exports = { collection, matches, runPipeline };
