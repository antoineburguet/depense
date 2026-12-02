// Catégories et classement automatique des opérations.

export const CATEGORIES = [
  { name: 'Courses',       color: '#3b82f6', icon: '🛒' },
  { name: 'Restaurants',   color: '#f97316', icon: '🍽️' },
  { name: 'Transport',     color: '#8b5cf6', icon: '🚆' },
  { name: 'Logement',      color: '#0ea5e9', icon: '🏠' },
  { name: 'Abonnements',   color: '#ec4899', icon: '🔁' },
  { name: 'Santé',         color: '#10b981', icon: '💊' },
  { name: 'Shopping',      color: '#eab308', icon: '🛍️' },
  { name: 'Loisirs',       color: '#14b8a6', icon: '🎮' },
  { name: 'Retraits',      color: '#64748b', icon: '🏧' },
  { name: 'Virements',     color: '#94a3b8', icon: '↔️' },
  { name: 'Frais bancaires', color: '#ef4444', icon: '🏦' },
  { name: 'Revenus',       color: '#22c55e', icon: '💶' },
  { name: 'Autre',         color: '#a1a1aa', icon: '❔' },
];
export const categoryInfo = name => CATEGORIES.find(c => c.name === name) || CATEGORIES.at(-1);

// Mots-clés par catégorie. L'ordre compte : la première règle trouvée gagne
// (ex. "amazon prime" doit passer avant "amazon").
const RULES = [
  ['Abonnements', ['netflix', 'spotify', 'deezer', 'disney', 'amazon prime', 'prime video', 'canal+', 'canal plus',
    'free mobile', 'freebox', 'orange', 'sosh', 'sfr', 'red by sfr', 'bouygues', 'b&you', 'apple.com', 'icloud',
    'google one', 'youtube', 'chatgpt', 'openai', 'anthropic', 'claude.ai', 'basic fit', 'basic-fit', 'fitness park', 'salle de sport']],
  ['Courses', ['carrefour', 'leclerc', 'auchan', 'lidl', 'intermarche', 'monoprix', 'franprix', 'super u', 'hyper u',
    'u express', 'casino', 'aldi', 'picard', 'netto', 'grand frais', 'biocoop', 'naturalia', 'la vie claire', 'cora', 'match ']],
  ['Frais bancaires', ['frais', 'commission', 'cotisation carte', 'cotis', 'agios', 'interets debiteurs']],
  ['Retraits', ['retrait', 'dab ', 'distributeur']],
  ['Restaurants', ['restaurant', 'resto', 'mcdo', 'mc donald', 'mcdonald', 'burger king', 'kfc', 'quick', 'subway',
    'uber eats', 'ubereats', 'deliveroo', 'just eat', 'starbucks', 'boulangerie', 'brasserie', 'pizza', 'sushi', 'cafe ', 'bar ']],
  ['Transport', ['sncf', 'ouigo', 'ratp', 'navigo', 'tisseo', 'tcl', 'uber', 'bolt', 'blablacar', 'total', 'esso',
    'bp ', 'shell', 'avia', 'peage', 'autoroute', 'aprr', 'vinci', 'sanef', 'parking', 'indigo', 'lime', 'velib', 'air france', 'easyjet', 'ryanair', 'transavia']],
  ['Logement', ['loyer', 'edf', 'engie', 'totalenergies', 'veolia', 'suez', 'eau ', 'assurance habitation', 'syndic', 'taxe fonciere', 'taxe habitation', 'leroy merlin', 'castorama']],
  ['Santé', ['pharmacie', 'pharma', 'docteur', 'dr ', 'medecin', 'dentiste', 'kine', 'mutuelle', 'opticien', 'doctolib', 'laboratoire']],
  ['Shopping', ['amazon', 'amzn', 'fnac', 'darty', 'boulanger', 'decathlon', 'zara', 'h&m', 'h & m', 'uniqlo', 'kiabi',
    'primark', 'ikea', 'action ', 'cdiscount', 'zalando', 'vinted', 'sephora', 'leboncoin', 'aliexpress', 'shein', 'temu']],
  ['Loisirs', ['cinema', 'ugc', 'pathe', 'gaumont', 'mk2', 'steam', 'playstation', 'nintendo', 'xbox', 'fnac spectacles',
    'ticketmaster', 'musee', 'bowling', 'airbnb', 'booking', 'hotel']],
  ['Virements', ['vir ', 'virement', 'vir sepa', 'lydia', 'paypal', 'wero', 'paylib']],
];

// Chaque mot-clé doit commencer un mot ("orange" ne doit pas trouver "lorange").
const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const COMPILED = RULES.map(([cat, words]) => [cat, words.map(w => new RegExp('(^|[^a-z])' + escapeRe(w)))]);

/** Nettoie un libellé bancaire pour en extraire le "commerçant" (sert de clé d'apprentissage). */
export function merchantKey(label) {
  return (label || '')
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/\b(cb|carte|paiement|prlv|prelevement|sepa|achat|facture|x\d{4}|vir|virement|de|du|par|en|votre|faveur|recu|emis|inst|instantane|web|www|com|fr)\b/g, ' ')
    .replace(/\d{1,2}[\/.]\d{1,2}([\/.]\d{2,4})?/g, ' ')   // dates dans le libellé
    .replace(/[^a-z& ]+/g, ' ')                            // chiffres, ponctuation, n° de carte
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ').slice(0, 3).join(' ');                     // les 3 premiers mots suffisent
}

/**
 * Catégorie d'une opération :
 * 1) ce que tu as déjà choisi pour ce commerçant (règles apprises),
 * 2) les mots-clés par défaut,
 * 3) "Revenus" pour une entrée d'argent, sinon "Autre".
 */
export function categorize(tx, learned = {}) {
  const key = merchantKey(tx.label);
  if (key && learned[key]) return learned[key];
  const text = ' ' + (tx.label || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '') + ' ';
  for (const [cat, words] of COMPILED) {
    if (words.some(re => re.test(text))) {
      // Un virement reçu reste un revenu
      if (cat === 'Virements' && tx.amount > 0) return 'Revenus';
      return cat;
    }
  }
  return tx.amount > 0 ? 'Revenus' : 'Autre';
}
