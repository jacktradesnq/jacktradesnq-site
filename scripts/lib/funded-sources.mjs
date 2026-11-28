/**
 * Couverture des phrases sources (28/11/2026) : chaque règle « funded » écrite à la main dans app/prop-firms/futures.ts
 * (FUNDED, les constantes qu'il utilise, NO_ACTIVATION_FEE) a son entrée dans content/prop-firms/funded-sources.json,
 * avec la page de la firme et la phrase exacte d'où elle vient. Le guet des firmes relit ces phrases chaque jour
 * (scripts/lib/guet-firmes.mjs) ; ce module vérifie seulement que le fichier suit futures.ts.
 *
 * futures.ts est lu comme du texte : on garde FUNDED, NO_ACTIVATION_FEE et les déclarations de haut niveau dont ils
 * dépendent (TL_PILLS, bluskyInstant…), sans les imports ni le reste du fichier, on retire les types (typescript, déjà
 * dans les devDependencies) et on évalue ce morceau.
 */
import ts from 'typescript';

const FICHIER_SOURCES = 'content/prop-firms/funded-sources.json';

/** Nom d'une déclaration de haut niveau -> l'instruction qui la porte (const, function). */
function declarations(sf) {
  const decl = new Map();
  for (const st of sf.statements) {
    if (ts.isVariableStatement(st)) {
      for (const d of st.declarationList.declarations) if (ts.isIdentifier(d.name)) decl.set(d.name.text, st);
    } else if (ts.isFunctionDeclaration(st) && st.name) decl.set(st.name.text, st);
  }
  return decl;
}

/** Un identifiant qui nomme une propriété (« label: … », « x.label ») n'est pas une référence. */
function nomDePropriete(n) {
  const p = n.parent;
  return Boolean(p && ((ts.isPropertyAssignment(p) && p.name === n) || (ts.isPropertyAccessExpression(p) && p.name === n)));
}

/** Texte de l'instruction sans « export » (le morceau est évalué comme un script). */
function sansExport(st, sf, src) {
  if (ts.isVariableStatement(st)) return `${src.slice(st.declarationList.getStart(sf), st.end)}`;
  return src.slice(st.getStart(sf), st.end).replace(/^export\s+(default\s+)?/, '');
}

/** { FUNDED, NO_ACTIVATION_FEE } tels que futures.ts les définit. */
export function valeursDeFutures(src) {
  const sf = ts.createSourceFile('futures.ts', src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const decl = declarations(sf);
  const voulus = new Set();
  const visiter = (nom) => {
    if (voulus.has(nom) || !decl.has(nom)) return;
    voulus.add(nom);
    const parcourir = (n) => {
      if (ts.isIdentifier(n) && decl.has(n.text) && !nomDePropriete(n)) visiter(n.text);
      ts.forEachChild(n, parcourir);
    };
    parcourir(decl.get(nom));
  };
  for (const nom of ['FUNDED', 'NO_ACTIVATION_FEE']) {
    if (!decl.has(nom)) throw new Error(`${nom} introuvable dans futures.ts`);
    visiter(nom);
  }
  const instructions = [...new Set([...voulus].map((n) => decl.get(n)))].sort((a, b) => a.pos - b.pos);
  const { outputText } = ts.transpileModule(instructions.map((st) => sansExport(st, sf, src)).join('\n'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, removeComments: true },
  });
  return new Function(`${outputText}\nreturn { FUNDED, NO_ACTIVATION_FEE };`)();
}

/**
 * Chaque texte que la page affiche : [{ firme, programme, libelle, taille?, texte }]. Une pastille sans valeur
 * (« No buffer required ») affiche son libellé ; NO_ACTIVATION_FEE affiche « No activation fee » pour toute la firme
 * (programme null).
 */
export function textesAffiches({ FUNDED, NO_ACTIVATION_FEE }) {
  const out = [];
  for (const [firme, programmes] of Object.entries(FUNDED)) {
    for (const [programme, f] of Object.entries(programmes)) {
      for (const p of f.pills || []) out.push({ firme, programme, libelle: p.label, texte: p.value ?? p.label });
      for (const r of f.rows || []) {
        for (const [t, v] of Object.entries(r.bySize || {})) out.push({ firme, programme, libelle: r.label, taille: Number(t), texte: v });
      }
    }
  }
  for (const firme of NO_ACTIVATION_FEE) out.push({ firme, programme: null, libelle: 'Activation fee', texte: 'No activation fee' });
  return out;
}

const k = (taille) => (taille == null ? '' : ` · ${taille / 1000}K`);
const ou = (firme, programmes, libelle, taille) => [firme, ...programmes.filter(Boolean).length ? [programmes.filter(Boolean).join(' / ')] : [], `${libelle}${k(taille)}`].join(' · ');
const cle = (firme, programme, libelle, taille) => JSON.stringify([firme, programme ?? null, libelle, taille ?? null]);

/**
 * Ce qui ne va pas entre les textes affichés et le fichier des sources, en phrases : [] = tout est couvert.
 *  - une entrée sans URL http(s) ou sans phrase (elle ou l'une de ses « autres ») ;
 *  - deux entrées pour le même texte affiché ;
 *  - un texte affiché sans entrée, ou dont l'entrée enregistre un autre texte (changé dans futures.ts) ;
 *  - une entrée qu'aucun texte affiché ne porte plus (retiré ou renommé).
 */
export function ecartsCouverture(affiches, sources) {
  const problemes = [];
  const entrees = [];
  for (const [firme, f] of Object.entries(sources?.firmes || {})) for (const t of f.textes || []) entrees.push({ ...t, firme });

  for (const e of entrees) {
    const d = `${ou(e.firme, e.programmes || [], e.libelle, e.taille)} : « ${e.texte} »`;
    const verifier = (s, suffixe) => {
      if (!/^https?:\/\/\S+$/.test(String(s?.url ?? ''))) problemes.push(`${d} : URL absente ou pas en http(s)${suffixe}`);
      if (!String(s?.phrase ?? '').trim()) problemes.push(`${d} : phrase vide${suffixe}`);
    };
    if (!Array.isArray(e.programmes)) problemes.push(`${d} : « programmes » doit être une liste`);
    verifier(e, '');
    (e.autres || []).forEach((a, i) => verifier(a, ` (autres[${i}])`));
  }

  const index = new Map();
  for (const e of entrees) {
    const progs = Array.isArray(e.programmes) && e.programmes.length ? e.programmes : [null];
    for (const p of progs) {
      const c = cle(e.firme, p, e.libelle, e.taille);
      if (index.has(c)) problemes.push(`${ou(e.firme, [p], e.libelle, e.taille)} : deux entrées pour le même texte affiché`);
      else index.set(c, { entree: e, programme: p, vu: false });
    }
  }

  for (const a of affiches) {
    const i = index.get(cle(a.firme, a.programme, a.libelle, a.taille));
    const d = `${ou(a.firme, [a.programme], a.libelle, a.taille)} : « ${a.texte} »`;
    if (!i) problemes.push(`${d} sans phrase source dans ${FICHIER_SOURCES}`);
    else if (i.entree.texte !== a.texte) problemes.push(`${d} a changé sans phrase source (enregistré : « ${i.entree.texte} »)`);
    else i.vu = true;
  }

  for (const e of entrees) {
    const progs = Array.isArray(e.programmes) && e.programmes.length ? e.programmes : [null];
    const perimes = progs.filter((p) => index.get(cle(e.firme, p, e.libelle, e.taille))?.entree === e && !index.get(cle(e.firme, p, e.libelle, e.taille)).vu);
    if (perimes.length) {
      problemes.push(`${ou(e.firme, perimes, e.libelle, e.taille)} : « ${e.texte} » : entrée sans texte affiché dans futures.ts (texte retiré ou renommé ?)`);
    }
  }
  return problemes;
}
