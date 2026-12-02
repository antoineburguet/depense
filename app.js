import { decodeBuffer, detectSeparator, parseRows, detectStructure, rowsToTransactions, assignIds } from './csv.js';
import { CATEGORIES, categoryInfo, categorize, merchantKey } from './categories.js';
import * as db from './db.js';

// ---------- État ----------
const state = {
  tx: [],            // toutes les opérations
  learned: {},       // commerçant → catégorie choisie par toi
  month: null,       // "2026-11"
  tab: 'summary',
  filterCat: '',
  search: '',
  allMonths: false,
  pendingImport: null,
};

// ---------- Utilitaires ----------
const $ = sel => document.querySelector(sel);
const euro = n => n.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });
const euro0 = n => n.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const monthOf = d => d.slice(0, 7);
const monthLabel = m => {
  const [y, mo] = m.split('-').map(Number);
  const s = new Date(y, mo - 1, 1).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const shiftMonth = (m, delta) => {
  const [y, mo] = m.split('-').map(Number);
  const d = new Date(y, mo - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};
const dayLabel = d => new Date(d + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const isExpense = t => t.amount < 0 && t.category !== 'Virements';
const isIncome = t => t.amount > 0 && t.category !== 'Virements';

function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => el.classList.remove('show'), 2600);
}

// ---------- Chargement ----------
async function load() {
  state.tx = await db.getAllTransactions();
  state.learned = await db.getSetting('learned', {});
  if (!state.month) state.month = latestMonth();
  render();
}
const latestMonth = () => state.tx.length
  ? state.tx.reduce((m, t) => (monthOf(t.date) > m ? monthOf(t.date) : m), '0000-00')
  : new Date().toISOString().slice(0, 7);

// ---------- Navigation ----------
function setTab(tab) {
  state.tab = tab;
  document.querySelectorAll('.tabbar button').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  render();
  window.scrollTo(0, 0);
}

function render() {
  const views = { summary: renderSummary, list: renderList, import: renderImport, settings: renderSettings };
  $('#view').innerHTML = views[state.tab]();
  bindView();
}

// ---------- Vue : Résumé ----------
function renderSummary() {
  if (!state.tx.length) return emptyState();
  const inMonth = state.tx.filter(t => monthOf(t.date) === state.month);
  const spent = -inMonth.filter(isExpense).reduce((s, t) => s + t.amount, 0);
  const earned = inMonth.filter(isIncome).reduce((s, t) => s + t.amount, 0);

  const byCat = {};
  inMonth.filter(isExpense).forEach(t => { byCat[t.category] = (byCat[t.category] || 0) - t.amount; });
  const cats = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
  const max = cats[0]?.[1] || 1;

  // Tendance sur 6 mois
  const months = Array.from({ length: 6 }, (_, i) => shiftMonth(state.month, i - 5));
  const totals = months.map(m => -state.tx.filter(t => monthOf(t.date) === m && isExpense(t)).reduce((s, t) => s + t.amount, 0));
  const tmax = Math.max(...totals, 1);

  return `
    ${monthNav()}
    <section class="cards">
      <div class="card"><span>Dépenses</span><strong class="neg">${euro0(spent)}</strong></div>
      <div class="card"><span>Revenus</span><strong class="pos">${euro0(earned)}</strong></div>
      <div class="card"><span>Solde</span><strong class="${earned - spent >= 0 ? 'pos' : 'neg'}">${euro0(earned - spent)}</strong></div>
    </section>

    <section class="panel">
      <h2>Par catégorie</h2>
      ${cats.length ? cats.map(([name, total]) => {
        const c = categoryInfo(name);
        return `<button class="catrow" data-cat="${esc(name)}">
          <span class="caticon" style="background:${c.color}22">${c.icon}</span>
          <span class="catmain">
            <span class="catline"><span>${esc(name)}</span><span>${euro(total)}</span></span>
            <span class="bar"><span style="width:${(total / max) * 100}%;background:${c.color}"></span></span>
          </span>
          <span class="pct">${Math.round((total / spent) * 100)} %</span>
        </button>`;
      }).join('') : '<p class="muted">Aucune dépense ce mois-ci.</p>'}
    </section>

    <section class="panel">
      <h2>Dépenses sur 6 mois</h2>
      <div class="trend">
        ${months.map((m, i) => `
          <button class="tcol ${m === state.month ? 'current' : ''}" data-month="${m}">
            <span class="tval">${totals[i] ? euro0(totals[i]) : ''}</span>
            <span class="tbar" style="height:${Math.max(2, (totals[i] / tmax) * 100)}%"></span>
            <span class="tlab">${new Date(m + '-15').toLocaleDateString('fr-FR', { month: 'short' })}</span>
          </button>`).join('')}
      </div>
    </section>`;
}

function monthNav() {
  return `<div class="monthnav">
    <button data-shift="-1" aria-label="Mois précédent">‹</button>
    <h1>${monthLabel(state.month)}</h1>
    <button data-shift="1" aria-label="Mois suivant">›</button>
  </div>`;
}

function emptyState() {
  return `<div class="empty">
    <div class="big">📊</div>
    <h1>Bienvenue</h1>
    <p>Importe l'export CSV de ta banque pour voir où part ton argent. Tout reste sur ton téléphone.</p>
    <button class="primary" data-go="import">Importer un CSV</button>
    <button class="link" id="demo">Essayer avec des données d'exemple</button>
  </div>`;
}

// ---------- Vue : Opérations ----------
function renderList() {
  if (!state.tx.length) return emptyState();
  const q = state.search.toLowerCase();
  const list = state.tx
    .filter(t => state.allMonths || monthOf(t.date) === state.month)
    .filter(t => !state.filterCat || t.category === state.filterCat)
    .filter(t => !q || t.label.toLowerCase().includes(q))
    .sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
  const total = list.reduce((s, t) => s + t.amount, 0);

  const groups = {};
  list.forEach(t => (groups[t.date] ||= []).push(t));

  return `
    ${state.allMonths ? '<div class="monthnav"><h1>Tous les mois</h1></div>' : monthNav()}
    <div class="filters">
      <input type="search" id="search" placeholder="Rechercher…" value="${esc(state.search)}">
      <select id="filterCat">
        <option value="">Toutes catégories</option>
        ${CATEGORIES.map(c => `<option ${c.name === state.filterCat ? 'selected' : ''}>${c.name}</option>`).join('')}
      </select>
      <label class="check"><input type="checkbox" id="allMonths" ${state.allMonths ? 'checked' : ''}> Tous les mois</label>
    </div>
    <p class="muted small">${list.length} opération${list.length > 1 ? 's' : ''} · total ${euro(total)}</p>
    ${Object.entries(groups).map(([date, items]) => `
      <h3 class="day">${dayLabel(date)}</h3>
      <ul class="txlist">
        ${items.map(t => {
          const c = categoryInfo(t.category);
          return `<li>
            <span class="caticon" style="background:${c.color}22">${c.icon}</span>
            <span class="txmain">
              <span class="txlabel">${esc(t.label)}</span>
              <select class="catselect" data-id="${esc(t.id)}">
                ${CATEGORIES.map(k => `<option ${k.name === t.category ? 'selected' : ''}>${k.name}</option>`).join('')}
              </select>
            </span>
            <span class="amount ${t.amount < 0 ? '' : 'pos'}">${euro(t.amount)}</span>
          </li>`;
        }).join('')}
      </ul>`).join('') || '<p class="muted">Aucune opération.</p>'}`;
}

/** Changer la catégorie d'une opération l'applique à tout ce commerçant, et le retient pour les prochains imports. */
async function changeCategory(id, category) {
  const tx = state.tx.find(t => t.id === id);
  if (!tx) return;
  const key = merchantKey(tx.label);
  const changed = [];
  for (const t of state.tx) {
    if (t.id === id || (key && merchantKey(t.label) === key)) {
      if (t.category !== category) { t.category = category; changed.push(t); }
    }
  }
  if (key) {
    state.learned[key] = category;
    await db.setSetting('learned', state.learned);
  }
  await db.putTransactions(changed);
  toast(changed.length > 1 ? `${changed.length} opérations « ${key} » → ${category}` : `Catégorie : ${category}`);
  render();
}

// ---------- Vue : Import ----------
function renderImport() {
  const p = state.pendingImport;
  if (!p) {
    return `
      <div class="monthnav"><h1>Importer</h1></div>
      <section class="panel">
        <p>Depuis l'appli ou le site de ta banque, exporte tes opérations au format <b>CSV</b>, puis choisis le fichier ici.</p>
        <label class="primary filebtn">Choisir un fichier CSV
          <input type="file" id="file" accept=".csv,.txt,text/csv,text/plain" hidden>
        </label>
        <p class="muted small">Tu peux réimporter un fichier qui chevauche le précédent : les opérations déjà présentes sont ignorées.</p>
      </section>`;
  }
  const { headers, mapping, fileName } = p;
  const preview = buildPending().transactions.slice(0, 6);
  const sel = (field, label, optional) => `
    <label class="field"><span>${label}</span>
      <select data-map="${field}">
        ${optional ? '<option value="-1">—</option>' : ''}
        ${headers.map((h, i) => `<option value="${i}" ${mapping[field] === i ? 'selected' : ''}>${esc(h || `Colonne ${i + 1}`)}</option>`).join('')}
      </select>
    </label>`;
  const result = buildPending();
  return `
    <div class="monthnav"><h1>Importer</h1></div>
    <section class="panel">
      <p class="small muted">${esc(fileName)}</p>
      <h2>Colonnes détectées</h2>
      <p class="small muted">Vérifie que c'est correct, sinon corrige :</p>
      ${sel('date', 'Date')}
      ${sel('label', 'Libellé')}
      <div class="seg">
        <button data-mode="amount" class="${p.mode === 'amount' ? 'on' : ''}">Une colonne Montant</button>
        <button data-mode="split" class="${p.mode === 'split' ? 'on' : ''}">Débit + Crédit</button>
      </div>
      ${p.mode === 'amount' ? sel('amount', 'Montant') : sel('debit', 'Débit', true) + sel('credit', 'Crédit', true)}
      <label class="check"><input type="checkbox" id="invert" ${p.invert ? 'checked' : ''}> Inverser les signes (si tes dépenses apparaissent en positif)</label>
    </section>
    <section class="panel">
      <h2>Aperçu</h2>
      <ul class="txlist">
        ${preview.map(t => `<li>
          <span class="txmain"><span class="txlabel">${esc(t.label)}</span><span class="small muted">${dayLabel(t.date)} · ${t.category}</span></span>
          <span class="amount ${t.amount < 0 ? '' : 'pos'}">${euro(t.amount)}</span></li>`).join('') || '<li class="muted">Rien de lisible avec ces colonnes.</li>'}
      </ul>
      <p class="small muted">${result.transactions.length} opérations lisibles${result.skipped ? ` · ${result.skipped} lignes ignorées` : ''}</p>
      <button class="primary" id="doImport" ${result.transactions.length ? '' : 'disabled'}>Importer ${result.transactions.length} opérations</button>
      <button class="link" id="cancelImport">Annuler</button>
    </section>`;
}

async function handleFile(file) {
  const text = decodeBuffer(await file.arrayBuffer());
  const sep = detectSeparator(text);
  const rows = parseRows(text, sep);
  const s = detectStructure(rows);
  state.pendingImport = {
    fileName: file.name, rows, ...s,
    mode: s.mapping.amount >= 0 ? 'amount' : 'split',
    invert: false,
  };
  render();
}

function buildPending() {
  const p = state.pendingImport;
  const m = { ...p.mapping };
  if (p.mode === 'amount') { m.debit = -1; m.credit = -1; } else { m.amount = -1; }
  const r = rowsToTransactions(p.rows, p.firstData, m);
  r.transactions = assignIds(r.transactions.map(t => p.invert ? { ...t, amount: -t.amount } : t))
    .map(t => ({ ...t, category: categorize(t, state.learned) }));
  return r;
}

async function doImport() {
  const { transactions } = buildPending();
  const added = await db.addTransactions(transactions);
  await db.requestPersistence();
  state.pendingImport = null;
  state.tx = await db.getAllTransactions();
  state.month = latestMonth();
  toast(`${added} nouvelle${added > 1 ? 's' : ''} opération${added > 1 ? 's' : ''} · ${transactions.length - added} déjà présente${transactions.length - added > 1 ? 's' : ''}`);
  setTab('summary');
}

// ---------- Vue : Réglages ----------
function renderSettings() {
  const first = state.tx.reduce((m, t) => (!m || t.date < m ? t.date : m), null);
  const last = state.tx.reduce((m, t) => (!m || t.date > m ? t.date : m), null);
  return `
    <div class="monthnav"><h1>Réglages</h1></div>
    <section class="panel">
      <h2>Tes données</h2>
      <p>${state.tx.length} opérations${first ? ` du ${dayLabel(first)} ${first.slice(0, 4)} au ${dayLabel(last)} ${last.slice(0, 4)}` : ''}.<br>
      ${Object.keys(state.learned).length} commerçants classés par toi.</p>
      <p class="small muted">Les données sont stockées uniquement sur cet appareil. Si tu supprimes l'appli de l'écran d'accueil, elles sont effacées : fais une sauvegarde de temps en temps (dans iCloud Drive par exemple).</p>
      <button class="primary" id="export">Exporter une sauvegarde</button>
      <label class="secondary filebtn">Restaurer une sauvegarde
        <input type="file" id="restore" accept=".json,application/json" hidden>
      </label>
    </section>
    <section class="panel">
      <h2>Zone dangereuse</h2>
      <button class="danger" id="wipe">Tout effacer</button>
    </section>`;
}

function exportBackup() {
  const data = { app: 'mes-depenses', version: 1, exportedAt: new Date().toISOString(), transactions: state.tx, learned: state.learned };
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `depenses-sauvegarde-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

async function restoreBackup(file) {
  try {
    const data = JSON.parse(await file.text());
    if (data.app !== 'mes-depenses' || !Array.isArray(data.transactions)) throw new Error();
    const added = await db.addTransactions(data.transactions);
    state.learned = { ...state.learned, ...(data.learned || {}) };
    await db.setSetting('learned', state.learned);
    state.tx = await db.getAllTransactions();
    state.month = latestMonth();
    toast(`Sauvegarde restaurée : ${added} opérations ajoutées`);
    render();
  } catch {
    toast("Ce fichier n'est pas une sauvegarde valide");
  }
}

// ---------- Données d'exemple ----------
async function loadDemo() {
  const today = new Date();
  const items = [];
  const add = (monthsAgo, day, label, amount) => {
    const d = new Date(today.getFullYear(), today.getMonth() - monthsAgo, day);
    if (d > today) return;
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    items.push({ date: iso, label, amount });
  };
  for (let m = 0; m < 6; m++) {
    const r = (a, b) => Math.round((a + Math.random() * (b - a)) * 100) / 100;
    add(m, 1, 'VIR SEPA SALAIRE ACME SAS', 2150);
    add(m, 3, 'PRLV SEPA LOYER AGENCE DUPONT', -720);
    add(m, 5, 'PRLV SEPA EDF CLIENTS PARTICULIERS', -r(48, 70));
    add(m, 6, 'PRLV SEPA FREE MOBILE', -15.99);
    add(m, 8, 'CB NETFLIX.COM 08/' , -13.49);
    add(m, 12, 'CB SPOTIFY P1A2B3', -11.12);
    add(m, 15, 'PRLV SEPA BASIC FIT', -29.99);
    [4, 11, 18, 25].forEach(d => add(m, d, `CB CARREFOUR MARKET ${d}/`, -r(35, 95)));
    [7, 21].forEach(d => add(m, d, 'CB LIDL 0423', -r(20, 45)));
    [9, 16, 23].forEach(d => add(m, d, 'CB UBER EATS HELP.UBER', -r(18, 32)));
    add(m, 13, 'CB SNCF INTERNET', -r(25, 90));
    add(m, 14, 'CB TOTAL ACCESS STATION', -r(40, 65));
    add(m, 17, 'CB AMAZON PAYMENTS', -r(15, 80));
    add(m, 19, 'CB PHARMACIE DU CENTRE', -r(6, 25));
    add(m, 22, 'RETRAIT DAB BNP 22/', -40);
    add(m, 26, 'CB UGC CINE CITE', -r(11, 24));
    add(m, 27, 'CB BOULANGERIE PAUL', -r(4, 9));
  }
  const tx = assignIds(items.map(t => ({ ...t, amount: Math.round(t.amount * 100) / 100 })))
    .map(t => ({ ...t, category: categorize(t, state.learned) }));
  await db.addTransactions(tx);
  state.tx = await db.getAllTransactions();
  state.month = shiftMonth(latestMonth(), -1); // le dernier mois complet
  toast("Données d'exemple chargées");
  render();
}

// ---------- Événements ----------
function bindView() {
  document.querySelectorAll('[data-shift]').forEach(b => b.onclick = () => {
    state.month = shiftMonth(state.month, +b.dataset.shift); render();
  });
  document.querySelectorAll('[data-go]').forEach(b => b.onclick = () => setTab(b.dataset.go));
  document.querySelectorAll('.catrow').forEach(b => b.onclick = () => {
    state.filterCat = b.dataset.cat; state.allMonths = false; setTab('list');
  });
  document.querySelectorAll('.tcol').forEach(b => b.onclick = () => { state.month = b.dataset.month; render(); });
  $('#demo')?.addEventListener('click', loadDemo);

  // Opérations
  const search = $('#search');
  if (search) search.oninput = () => {
    state.search = search.value;
    const pos = search.selectionStart;
    render();
    const s = $('#search'); s.focus(); s.setSelectionRange(pos, pos);
  };
  $('#filterCat')?.addEventListener('change', e => { state.filterCat = e.target.value; render(); });
  $('#allMonths')?.addEventListener('change', e => { state.allMonths = e.target.checked; render(); });
  document.querySelectorAll('.catselect').forEach(s => s.onchange = () => changeCategory(s.dataset.id, s.value));

  // Import
  $('#file')?.addEventListener('change', e => e.target.files[0] && handleFile(e.target.files[0]));
  document.querySelectorAll('[data-map]').forEach(s => s.onchange = () => {
    state.pendingImport.mapping[s.dataset.map] = +s.value; render();
  });
  document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { state.pendingImport.mode = b.dataset.mode; render(); });
  $('#invert')?.addEventListener('change', e => { state.pendingImport.invert = e.target.checked; render(); });
  $('#doImport')?.addEventListener('click', doImport);
  $('#cancelImport')?.addEventListener('click', () => { state.pendingImport = null; render(); });

  // Réglages
  $('#export')?.addEventListener('click', exportBackup);
  $('#restore')?.addEventListener('change', e => e.target.files[0] && restoreBackup(e.target.files[0]));
  $('#wipe')?.addEventListener('click', async () => {
    if (!confirm('Effacer toutes les opérations et les catégories apprises ?')) return;
    await db.clearAll();
    state.tx = []; state.learned = {}; state.month = latestMonth();
    toast('Tout a été effacé');
    setTab('summary');
  });
}

document.querySelectorAll('.tabbar button').forEach(b => b.onclick = () => setTab(b.dataset.tab));

// Mode hors ligne : le service worker garde l'appli en cache.
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}

load();
