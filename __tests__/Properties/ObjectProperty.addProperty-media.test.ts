/**
 * @jest-environment jsdom
 *
 * Bug : ObjectProperty.addProperty appelle handleIconClick de la première
 * FileProperty avec un `new MouseEvent("click")` synthétique dont `target`
 * est null. MediaProperty (qui hérite de FileProperty) lisait
 * `event.target.closest(...)` sans garde : TypeError "Cannot read
 * properties of null (reading 'closest')" dès qu'un média était choisi.
 *
 * De plus, l'override MediaProperty ne retournait PAS la sélection : même
 * sans crash, addProperty l'aurait traitée comme une annulation.
 *
 * Scénario reproduit (Action.yaml, objet `presse`) :
 *   presse:
 *     type: "ObjectProperty"
 *     properties:
 *       media:  (MediaProperty - première propriété)
 *       link:   (LinkProperty)
 *       description: (TextProperty)
 */

import { ObjectProperty } from '../../src/properties/ObjectProperty';
import { MediaProperty } from '../../src/properties/MediaProperty';
import { LinkProperty } from '../../src/properties/LinkProperty';
import { TextProperty } from '../../src/properties/TextProperty';
import { FileProperty } from '../../src/properties/FileProperty';

describe('ObjectProperty.addProperty - première propriété MediaProperty', () => {
    const MEDIA_FILE = { path: 'Outils/Obsidian/Presse/Article1.png', name: 'Article1.png' };

    const makeVault = (selectMediaResult: any) => ({
        app: {
            selectMedia: jest.fn().mockResolvedValue(selectMediaResult),
            selectFile: jest.fn(),
            sendNotice: jest.fn(),
            getSettings: jest.fn().mockReturnValue({}),
            setIcon: jest.fn(),
            getUrl: jest.fn().mockImplementation((p: string) => `obsidian://open/${p}`),
        },
        getExtendedClasses: jest.fn().mockResolvedValue([]),
        readLinkFile: jest.fn().mockImplementation((link: string) => link),
        getFromLink: jest.fn().mockResolvedValue(null),
        moveCachedClasse: jest.fn(),
    } as any);

    const makePresseObject = (vault: any) => new ObjectProperty(
        'presse', vault,
        {
            media: new MediaProperty('media', vault, {}),
            link: new LinkProperty('link', vault, {}),
            description: new TextProperty('description', vault, {}),
        },
        {}
    );

    it('sélection d\'un média : pas de crash, la ligne est ajoutée avec le lien du média', async () => {
        const vault = makeVault(MEDIA_FILE);
        const obj = makePresseObject(vault);

        const container = document.createElement('div');
        const liveValues: any[] = [];
        const update = jest.fn().mockResolvedValue(undefined);

        // Avant le fix : TypeError "Cannot read properties of null
        // (reading 'closest')" - event.target est null sur le MouseEvent
        // synthétique qu'utilise addProperty.
        await expect(obj.addProperty(liveValues, update, container)).resolves.toBeUndefined();

        expect(vault.app.selectMedia).toHaveBeenCalled();
        expect(update).toHaveBeenCalledTimes(1);
        const saved = update.mock.calls[0][0];
        expect(saved).toHaveLength(1);
        expect(saved[0].media).toBe('[[Outils/Obsidian/Presse/Article1.png|Article1.png]]');
        expect(liveValues).toEqual([]); // le tableau vivant n'est pas muté
    });

    it('annulation (selectMedia → null) : addProperty se termine, rien n\'est ajouté', async () => {
        const vault = makeVault(null);
        const obj = makePresseObject(vault);

        const container = document.createElement('div');
        const liveValues: any[] = [];
        const update = jest.fn().mockResolvedValue(undefined);

        await obj.addProperty(liveValues, update, container);

        expect(update).not.toHaveBeenCalled();
        expect(liveValues).toEqual([]);
    });

    it('handleIconClick supporte un event sans target (MouseEvent synthétique) et retourne la sélection', async () => {
        const vault = makeVault(MEDIA_FILE);
        const mediaProp = new MediaProperty('media', vault, {});
        mediaProp.vault = vault;

        const update = jest.fn().mockResolvedValue(undefined);
        // MouseEvent créé sans initialisation : target === null, comme
        // celui que ObjectProperty.addProperty transmet.
        const selected = await mediaProp.handleIconClick(update, new MouseEvent('click'));

        expect(update).toHaveBeenCalledWith('[[Outils/Obsidian/Presse/Article1.png|Article1.png]]');
        expect(selected).not.toBeNull();
        expect((selected as any).getLink()).toBe('[[Outils/Obsidian/Presse/Article1.png|Article1.png]]');
    });

    it('handleIconClick retourne null en cas d\'annulation (contrat de FileProperty)', async () => {
        const vault = makeVault(null);
        const mediaProp = new MediaProperty('media', vault, {});
        mediaProp.vault = vault;

        const update = jest.fn().mockResolvedValue(undefined);
        const selected = await mediaProp.handleIconClick(update, new MouseEvent('click'));

        expect(selected).toBeNull();
        expect(update).not.toHaveBeenCalled();
    });

    it('MediaProperty hérite bien de FileProperty (branche sélecteur de addProperty)', () => {
        const vault = makeVault(null);
        const mediaProp = new MediaProperty('media', vault, {});
        expect(mediaProp).toBeInstanceOf(FileProperty);
    });
});
