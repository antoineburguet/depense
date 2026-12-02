// Lecture et analyse des exports CSV bancaires.
// Gère : séparateur ; , ou tabulation, guillemets, encodage UTF-8 ou Windows-1252,
// lignes d'en-tête parasites (n° de compte, solde…), virgule décimale,
// colonne "Montant" unique OU colonnes "Débit" / "Crédit" séparées.

/** Décode le fichier : essaie UTF-8, sinon Windows-1252 (fréquent dans les banques françaises). */
export function decodeBuffer(buffer) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer).replace(/^﻿/, '');
  } catch {
    return new TextDecoder('windows-1252').decode(buffer);
  }
}

/** Devine le séparateur en regardant quel caractère revient le plus régulièrement. */
export function detectSeparator(text) {
  const lines = text.split(/\r?\n/).filter(l => l.trim()).slice(0, 30);
  let best = ';', bestScore = -1;
  for (const sep of [';', ',', '\t']) {
    const counts = lines.map(l => splitLine(l, sep).length);
    // On retient le nombre de colonnes le plus fréquent (≥ 3) et combien de lignes l'ont.
    const freq = {};
    counts.forEach(c => { if (c >= 3) freq[c] = (freq[c] || 0) + 1; });
    const score = Math.max(0, ...Object.values(freq));
    if (score > bestScore) { bestScore = score; best = sep; }
  }
  return best;
}

/** Découpe une ligne en respectant les guillemets ("a;b" reste une seule cellule). */
function splitLine(line, sep) {
  const out = [];
  let cur = '', inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') inQuotes = false;
      else cur += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === sep) { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out.map(c => c.trim());
}

/** Analyse tout le texte en tableau de lignes (gère aussi les retours à la ligne entre guillemets). */
export function parseRows(text, sep) {
  const rows = [];
  let buf = '';
  for (const line of text.split(/\r?\n/)) {
    buf = buf ? buf + '\n' + line : line;
    const quotes = (buf.match(/"/g) || []).length;
    if (quotes % 2 === 1) continue; // cellule entre guillemets pas encore fermée
    if (buf.trim()) rows.push(splitLine(buf, sep));
    buf = '';
  }
  return rows;
}

/** "12/03/2025", "12/03/25", "12-03-2025", "12.03.2025", "2025-03-12" → "2025-03-12" (ou null). */
export function parseDate(s) {
  if (!s) return null;
  s = s.trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return fmt(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})$/);
  if (m) {
    let y = +m[3];
    if (y < 100) y += 2000;
    return fmt(y, +m[2], +m[1]);
  }
  return null;
}
function fmt(y, mo, d) {
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** "1 234,56 €", "-12,50", "+1.234,56", "1,234.56", "12.5" → nombre (ou null). */
export function parseAmount(s) {
  if (s == null) return null;
  s = String(s).replace(/[\s  €]|EUR/gi, '').replace(/^\+/, '');
  if (!s) return null;
  // Signe moins parfois en fin : "12,50-"
  let neg = false;
  if (/-$/.test(s)) { neg = true; s = s.slice(0, -1); }
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  const lastComma = s.lastIndexOf(','), lastDot = s.lastIndexOf('.');
  if (lastComma > -1 && lastDot > -1) {
    // Le dernier des deux est le séparateur décimal
    s = lastComma > lastDot ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else if (lastComma > -1) {
    s = s.replace(',', '.');
  }
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  const n = parseFloat(s);
  return neg ? -n : n;
}

const norm = s => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/**
 * Trouve la ligne d'en-tête et devine quelle colonne contient quoi.
 * Renvoie { headerIndex, headers, mapping: { date, label, amount, debit, credit } } (indices ou -1).
 */
export function detectStructure(rows) {
  // 1) Première ligne de données = première ligne qui contient une date ET un montant.
  const isData = r => r.some(c => parseDate(c)) && r.some(c => !parseDate(c) && parseAmount(c) !== null);
  let firstData = rows.findIndex(isData);
  if (firstData === -1) firstData = 0;
  const headerIndex = firstData > 0 && !isData(rows[firstData - 1]) ? firstData - 1 : -1;
  const width = rows[firstData]?.length || 0;
  const headers = headerIndex >= 0
    ? rows[headerIndex].slice(0, width)
    : Array.from({ length: width }, (_, i) => `Colonne ${i + 1}`);
  while (headers.length < width) headers.push(`Colonne ${headers.length + 1}`);

  const h = headers.map(norm);
  // Essaie chaque motif dans l'ordre de préférence : le premier qui correspond à une colonne gagne.
  const find = (patterns, avoid) => {
    for (const re of patterns) {
      const i = h.findIndex(x => re.test(x) && !(avoid && avoid.test(x)));
      if (i !== -1) return i;
    }
    return -1;
  };
  const mapping = {
    date: find([/date.*op/, /^date$/, /date/], /valeur/),
    label: find([/libelle/, /description/, /label/, /intitule/, /detail/, /beneficiaire|tiers/, /nature|operation/], /date|type/),
    amount: find([/montant/, /amount/, /somme/], /date/),
    debit: find([/debit/]),
    credit: find([/credit/]),
  };
  if (mapping.date === -1) mapping.date = find([/date/]);

  // 2) Si les en-têtes ne suffisent pas, on devine d'après le contenu.
  const sample = rows.slice(firstData, firstData + 30);
  const colScore = (i, test) => sample.filter(r => test(r[i] ?? '')).length;
  if (mapping.date === -1) {
    mapping.date = bestCol(width, i => colScore(i, c => !!parseDate(c)));
  }
  if (mapping.amount === -1 && (mapping.debit === -1 || mapping.credit === -1)) {
    mapping.debit = mapping.credit = -1;
    mapping.amount = bestCol(width, i => i === mapping.date ? -1 : colScore(i, c => parseAmount(c) !== null));
  }
  if (mapping.label === -1) {
    // La colonne avec le texte le plus long en moyenne
    const used = [mapping.date, mapping.amount, mapping.debit, mapping.credit];
    mapping.label = bestCol(width, i => used.includes(i) ? -1
      : sample.reduce((s, r) => s + (parseAmount(r[i]) === null ? (r[i] || '').length : 0), 0));
  }
  if (mapping.amount !== -1) { mapping.debit = -1; mapping.credit = -1; }
  return { headerIndex, firstData, headers, mapping };
}

function bestCol(width, score) {
  let best = -1, bestS = 0;
  for (let i = 0; i < width; i++) { const s = score(i); if (s > bestS) { bestS = s; best = i; } }
  return best;
}

/** Transforme les lignes en opérations { date, label, amount } selon le mapping choisi. */
export function rowsToTransactions(rows, firstData, mapping) {
  const out = [];
  let skipped = 0;
  for (const r of rows.slice(firstData)) {
    const date = parseDate(r[mapping.date]);
    let amount = null;
    if (mapping.amount >= 0) {
      amount = parseAmount(r[mapping.amount]);
    } else if (mapping.debit >= 0 || mapping.credit >= 0) {
      const d = parseAmount(r[mapping.debit]), c = parseAmount(r[mapping.credit]);
      if (d !== null || c !== null) amount = (c ? Math.abs(c) : 0) - (d ? Math.abs(d) : 0);
    }
    const label = (r[mapping.label] || '').replace(/\s+/g, ' ').trim();
    if (!date || amount === null || amount === 0) { skipped++; continue; }
    out.push({ date, label, amount: Math.round(amount * 100) / 100 });
  }
  return { transactions: out, skipped };
}

/**
 * Identifiant stable d'une opération : date + montant + libellé + n° d'occurrence.
 * Deux cafés identiques le même jour donnent #1 et #2 ; réimporter le même
 * fichier (ou un fichier qui chevauche) redonne exactement les mêmes identifiants.
 */
export function assignIds(transactions) {
  const seen = {};
  return transactions.map(t => {
    const key = `${t.date}|${t.amount.toFixed(2)}|${norm(t.label).replace(/\s+/g, ' ')}`;
    seen[key] = (seen[key] || 0) + 1;
    return { ...t, id: `${key}#${seen[key]}` };
  });
}
