# Mes dépenses (PWA)

Appli de suivi des dépenses à partir de l'export CSV de ta banque.
HTML + CSS + JavaScript pur : aucune installation, aucune étape de build.
Les données restent sur ton téléphone (IndexedDB).

## Structure

```
index.html            la page
styles.css            le style (clair / sombre automatique)
manifest.webmanifest  nom, icône : rend l'appli installable
sw.js                 service worker : fonctionne hors ligne
js/app.js             l'interface (résumé, opérations, import, réglages)
js/csv.js             lecture des CSV bancaires (détection des colonnes, montants, dates)
js/categories.js      catégories + mots-clés de classement automatique
js/db.js              stockage local IndexedDB
exemple.csv           un fichier de test
```

## Tester sur ton ordinateur

Les modules JS ne marchent pas en ouvrant le fichier directement (`file://`), il faut un petit serveur :

```bash
cd depenses
python3 -m http.server 8000
# puis ouvre http://localhost:8000
```

## Mettre en ligne gratuitement (GitHub Pages)

1. Crée un dépôt sur GitHub et mets-y le contenu de ce dossier.
2. Settings → Pages → Source : « Deploy from a branch », branche `main`, dossier `/ (root)`.
3. Ton appli est disponible sur `https://<ton-pseudo>.github.io/<nom-du-depot>/`.

Tes données bancaires ne passent **pas** par GitHub : seul le code y est hébergé.

## Installer sur l'iPhone

Ouvre l'adresse dans **Safari** → bouton Partager → **Sur l'écran d'accueil**.

## Mettre à jour l'appli

Après une modification, change `VERSION` dans `sw.js` (`'v1'` → `'v2'`) avant de mettre en ligne,
pour que le téléphone récupère bien la nouvelle version.

## Comment ça marche

- **Doublons** : chaque opération a un identifiant `date | montant | libellé | n° d'occurrence`.
  Réimporter un fichier qui chevauche le précédent n'ajoute que les nouvelles opérations.
- **Catégories** : d'abord ce que tu as choisi toi-même pour ce commerçant, sinon les mots-clés
  de `js/categories.js`. Quand tu changes la catégorie d'une opération, toutes celles du même
  commerçant suivent, et l'appli s'en souvient pour les prochains imports.
- **Virements** : exclus des totaux Dépenses / Revenus (pour ne pas compter un virement vers ton livret comme une dépense).

## Prochaines étapes

- [ ] Suivi des abonnements (détection des prélèvements récurrents + fichier `.ics` pour le Calendrier)
- [ ] Éditeur de règles de catégories
- [ ] Budgets par catégorie
