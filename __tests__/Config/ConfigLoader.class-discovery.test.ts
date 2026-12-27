/**
 * ConfigLoader.getAllClassNames : seuls les YAML de premier niveau du
 * dossier de config sont des classes. Les sous-dossiers (Integrations/,
 * Templates devis/, data/...) contiennent des fichiers de configuration
 * d'autres natures : ils ne doivent PAS être chargés comme des classes.
 */

import { ConfigLoader } from '../../src/Config/ConfigLoader';

describe('ConfigLoader - getAllClassNames (sous-dossiers exclus)', () => {
    const buildVault = (files: any[]) => ({
        app: {
            listFiles: jest.fn().mockResolvedValue(files)
        }
    });

    it('retourne les YAML de premier niveau comme classes', async () => {
        const vault = buildVault([
            { path: 'config/Personne.yaml', basename: 'Personne', extension: 'yaml' },
            { path: 'config/Action.yaml', basename: 'Action', extension: 'yaml' },
            { path: 'config/data/elus.json', basename: 'elus', extension: 'json' }
        ]);
        const loader = new ConfigLoader('config', vault as any);

        const names = await loader.getAllClassNames();

        expect(names).toEqual(['Personne', 'Action']);
    });

    it('exclut les YAML des sous-dossiers (Integrations, Templates devis)', async () => {
        const vault = buildVault([
            { path: 'config/Personne.yaml', basename: 'Personne', extension: 'yaml' },
            { path: 'config/Integrations/IpaidThat.yaml', basename: 'IpaidThat', extension: 'yaml' },
            { path: 'config/Integrations/Ollama.yaml', basename: 'Ollama', extension: 'yaml' },
            { path: 'config/Templates devis/Animation scolaire.yaml', basename: 'Animation scolaire', extension: 'yaml' },
            { path: 'config/data/elus.json', basename: 'elus', extension: 'json' }
        ]);
        const loader = new ConfigLoader('config', vault as any);

        const names = await loader.getAllClassNames();

        expect(names).toEqual(['Personne']);
    });
});
