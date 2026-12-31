/**
 * Paramètres des flows et écritures différées (write-back).
 * L'orchestration vit dans IntegrationManager, le déclenchement via
 * IntegrationAction dans ProcessManager.
 */

/**
 * Écriture différée à la validation d'un devis : montant calculé
 * depuis la réponse de l'outil (placeholders {quote.*}, arithmétique
 * inline "{a - b}") vers une entrée d'une ObjectProperty de la fiche.
 */
export interface WriteBackRule {
    /** ObjectProperty cible (ex: financeurs, partenariats) */
    property: string;
    /**
     * Champ de l'entrée comparé au lien client (ex: financeur) ou
     * "firstEmpty" : première entrée dont amountField est vide.
     */
    entryMatch?: string;
    /** Champ de l'entrée recevant le montant (ex: montant) */
    amountField: string;
    /** Montant : template de placeholders (ex: "{quote.subtotal}") */
    amount: string;
}

/**
 * Variante scalaire : écrit une valeur simple (avec placeholders)
 * dans une propriété de la fiche (ex: etat = "Devis envoyé").
 */
export interface WriteBackScalarRule {
    /** Propriété cible (ex: etat) */
    property: string;
    /** Valeur : template de placeholders (ex: "Devis {quote.invoice_number}") */
    value: string;
}

/** Paramètres passés à un flow (depuis IntegrationAction ou le plugin) */
export interface FlowParams {
    instance?: any;
    with?: Record<string, any>;
    /** Lien client explicite (sélection dans le modal) : prime sur with.customer */
    customerLink?: string;
    /** Données client enrichies (siret, adresse...) : priment sur la note liée */
    customerData?: Record<string, any>;
    /** Écritures à la validation du devis (config du process CRM) */
    writeBack?: Array<WriteBackRule | WriteBackScalarRule>;
    lines?: Array<{
        name: string;
        unitPrice: string;
        quantity?: string;
        unit?: string;
        taxPercent?: string;
        /** Sous-description affichée sous la ligne (ex: additional_info) */
        description?: string;
    }>;
    /**
     * Remise globale du devis : passe telle quelle dans le contexte des
     * placeholders ({discount.label}, {discount.percent}...) ; les champs
     * non résolus sont omis du body. Ex: { label, percent, type, taxType }
     */
    discount?: Record<string, string>;
    quote?: any;
    customer?: any;
    options?: Record<string, any>;
    prompt?: string;
    [key: string]: any;
}
