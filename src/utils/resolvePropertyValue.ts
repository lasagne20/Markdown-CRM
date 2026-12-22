/**
 * Résolution partagée d'une valeur de propriété sur une fiche.
 *
 * Ordre de résolution :
 * 1. Métadonnée via fiche.getPropertyValue(name) — la valeur stockée.
 * 2. Si elle est vide (null, undefined, chaîne vide ou tableau vide) :
 *    repli sur property.read(fiche), pour les propriétés calculées
 *    (FormulaProperty, RangeDateProperty derivedFrom...) qui ne
 *    vivent jamais dans les métadonnées.
 * 3. Sinon : la valeur d'origine (éventuellement vide).
 *
 * Duck-typing : fonctionne sur toute fiche-like (Classe réelle comme
 * les fiches synthétiques des tests), sans dépendance au Vault —
 * contrairement à PropertyNavigator (paths complexes entre classes
 * liées) dont ce n'est pas le rôle ici.
 *
 * Une erreur de read() est avalée (warning console) : l'affichage ne
 * doit jamais planter sur une formule cassée.
 *
 * Utilisé par AgendaDisplay (titre, couleur parent.), DynamicTable
 * (colonnes) et NumberDisplay (valeurs agrégées) — le motif y était
 * dupliqué.
 */

/** Valeur considérée comme absente : null, undefined, '', [] */
function isEmpty(value: any): boolean {
    return value === null
        || value === undefined
        || value === ''
        || (Array.isArray(value) && value.length === 0);
}

export async function resolvePropertyValue(fiche: any, propertyName: string): Promise<any> {
    const value = await fiche?.getPropertyValue?.(propertyName);
    if (!isEmpty(value)) {
        return value;
    }
    const property = typeof fiche?.getProperty === 'function'
        ? fiche.getProperty(propertyName)
        : null;
    if (property && typeof property.read === 'function') {
        try {
            const derived = await property.read(fiche);
            if (!isEmpty(derived)) {
                return derived;
            }
        } catch (error) {
            console.warn('[CRM] resolvePropertyValue: failed to read property "' + propertyName + '"', error);
        }
    }
    return value ?? null;
}
