/**
 * @jest-environment jsdom
 *
 * Repro minimaliste mais FIDÈLE du picker $entry.financeur avec les
 * données réelles du vault (formats de liens identiques aux fichiers
 * réels : Julien Deniaud.md, action "2025-11-14 - Lycée vizille
 * seconde générales", config Personne.yaml/Action.yaml).
 */
import { Vault } from '../src/vault/Vault';
import { Classe } from '../src/vault/Classe';
import { ObjectProperty } from '../src/properties/ObjectProperty';
import { FileProperty } from '../src/properties/FileProperty';
import { Property } from '../src/properties/Property';
import { ConditionManager } from '../src/Config/ConditionManager';
import { mockApp } from '../utils/mocks';

describe('Repro - $entry.financeur sur données réelles', () => {
    test('postes.institution contains $entry.financeur doit matcher', async () => {
        const app = mockApp();
        // Frontmatter réel de Julien Deniaud.md
        app.getMetadata.mockResolvedValue({
            classe: 'Personne',
            postes: [{ institution: '[[Lycée de Vizille]]', poste: 'Prof de SI' }]
        });
        const vault = new Vault(app, { vaultPath: './test-vault' } as any);

        // Propriétés définies comme dans Personne.yaml
        const institution = new FileProperty('institution', vault, ['Institution', 'Lieu'], { aliases: ['Institution'] });
        const poste = new Property('poste', vault, { aliases: ['Poste'] });
        const postes = new ObjectProperty('postes', vault, { institution, poste }, { aliases: ['Postes'] });

        // Candidat : Classe Personne réelle (mêmes mécanismes de lecture)
        const person = new Classe(vault, { path: 'Pers/Julien Deniaud.md', name: 'Julien Deniaud.md', basename: 'Julien Deniaud' } as any);
        (person as any).properties = [postes];

        // Valeur vue par ConditionManager.getPropertyValue
        const cm: any = new ConditionManager(vault as any);
        const propertyValue = await cm.getPropertyValue(person, 'postes.institution');
        console.log('getPropertyValue(postes.institution) =', JSON.stringify(propertyValue));

        // Entrée réelle du financeurs de l'action (frontmatter du fichier)
        const entry = {
            financeur: '[[Lycée de Vizille]]',
            contacts: ['[[Patrick Manuelli]]', '[[Julien Deniaud]]'],
            montant: '400'
        };
        // Conditions réelles de Action.yaml (financeurs.contacts)
        const conditions = [
            { property: 'postes.institution', type: 'contains', value: '$entry.financeur' }
        ];

        const validation = cm.createValidationFunction(conditions, undefined, entry);
        const result = await validation(person);
        console.log('validation(Julien) =', result);

        expect(result).toBe(true);
    });

    test('postes.institution (lien court) doit matcher un $entry.financeur en lien chemin complet', async () => {
        const app = mockApp();
        // Personne avec un lien COURT, comme dans le vrai vault
        app.getMetadata.mockResolvedValue({
            classe: 'Personne',
            postes: [{ institution: '[[Lycée de Vizille]]', poste: 'Prof de SI' }]
        });
        const vault = new Vault(app, { vaultPath: './test-vault' } as any);

        const institution = new FileProperty('institution', vault, ['Institution', 'Lieu'], { aliases: ['Institution'] });
        const poste = new Property('poste', vault, { aliases: ['Poste'] });
        const postes = new ObjectProperty('postes', vault, { institution, poste }, { aliases: ['Postes'] });

        const person = new Classe(vault, { path: 'Pers/Julien Deniaud.md', name: 'Julien Deniaud.md', basename: 'Julien Deniaud' } as any);
        (person as any).properties = [postes];

        // Entrée telle que stockée par le picker : lien CHEMIN COMPLET
        // avec alias (cas réel observé dans le vault)
        const entry = {
            financeur: '[[France/AURA/38 - Isère/Grenoble-Alpes-Métropole/38220 - Vizille/Instits/Lycée de Vizille/Lycée de Vizille.md|Lycée de Vizille]]',
            contacts: '',
            montant: ''
        };
        const conditions = [
            { property: 'postes.institution', type: 'contains', value: '$entry.financeur' }
        ];

        const cm: any = new ConditionManager(vault as any);
        const validation = cm.createValidationFunction(conditions, undefined, entry);
        expect(await validation(person)).toBe(true);
    });

    test('lien chemin complet côté candidat doit matcher un $entry lien court (réciproque)', async () => {
        const app = mockApp();
        // Personne dont postes stocke le lien CHEMIN COMPLET
        app.getMetadata.mockResolvedValue({
            classe: 'Personne',
            postes: [{ institution: '[[France/AURA/Lycée de Vizille.md|Lycée de Vizille]]', poste: 'Prof de SI' }]
        });
        const vault = new Vault(app, { vaultPath: './test-vault' } as any);

        const institution = new FileProperty('institution', vault, ['Institution', 'Lieu'], { aliases: ['Institution'] });
        const poste = new Property('poste', vault, { aliases: ['Poste'] });
        const postes = new ObjectProperty('postes', vault, { institution, poste }, { aliases: ['Postes'] });

        const person = new Classe(vault, { path: 'Pers/Julien Deniaud.md', name: 'Julien Deniaud.md', basename: 'Julien Deniaud' } as any);
        (person as any).properties = [postes];

        const entry = { financeur: '[[Lycée de Vizille]]' };
        const conditions = [
            { property: 'postes.institution', type: 'contains', value: '$entry.financeur' }
        ];

        const cm: any = new ConditionManager(vault as any);
        const validation = cm.createValidationFunction(conditions, undefined, entry);
        expect(await validation(person)).toBe(true);
    });

    test('deux institutions différentes ne matchent pas malgré le fix liens', async () => {
        const app = mockApp();
        app.getMetadata.mockResolvedValue({
            classe: 'Personne',
            postes: [{ institution: '[[Collège ailleurs]]', poste: 'Prof' }]
        });
        const vault = new Vault(app, { vaultPath: './test-vault' } as any);

        const institution = new FileProperty('institution', vault, ['Institution', 'Lieu'], { aliases: ['Institution'] });
        const poste = new Property('poste', vault, { aliases: ['Poste'] });
        const postes = new ObjectProperty('postes', vault, { institution, poste }, { aliases: ['Postes'] });

        const person = new Classe(vault, { path: 'Pers/Quelquun.md', name: 'Quelquun.md', basename: 'Quelquun' } as any);
        (person as any).properties = [postes];

        const entry = { financeur: '[[France/AURA/38 - Isère/Lycée de Vizille/Lycée de Vizille.md|Lycée de Vizille]]' };
        const conditions = [
            { property: 'postes.institution', type: 'contains', value: '$entry.financeur' }
        ];

        const cm: any = new ConditionManager(vault as any);
        const validation = cm.createValidationFunction(conditions, undefined, entry);
        expect(await validation(person)).toBe(false);
    });
});
