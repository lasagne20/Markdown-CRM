import { TextProperty } from '../../src/properties/TextProperty';
import { Property } from '../../src/properties/Property';

/**
 * Extrait d'affichage du TextProperty : un texte long (JSON multi-lignes
 * collé dans une description, par ex.) ne doit pas remplir la cellule —
 * seule la première phrase est affichée, le reste accessible au survol
 * (title) et à l'édition (clic → textarea avec le texte complet).
 */
describe('TextProperty - extrait première phrase', () => {
    let property: TextProperty;
    let mockVault: any;

    const LONG_JSON = `{
    "date": "Octobre 2026",
    "title": "Salon des métiers de Grenoble",
    "icon": "/elements/icons/verts/evenement.svg",
    "text": "Deux jours d'animations financés par la métropole de Grenoble et TE38 pour faire découvrir les métiers de l'énergie aux collégiens et lycéens.",
    "imageSide": "/elements/images/animations/2026-10-15 - Forum des métiers Grenoble.jpg",
    "imageAltSide": "Forum des métiers"
}`;

    beforeEach(() => {
        mockVault = {
            app: {
                sendNotice: jest.fn()
            },
            getFromLink: jest.fn().mockResolvedValue(null)
        };
        property = new TextProperty('description', mockVault, {});
    });

    describe('createFieldLink', () => {
        it('affiche un texte court tel quel', () => {
            const link = property.createFieldLink('Rendez-vous annulé');
            expect(link.textContent).toBe('Rendez-vous annulé');
        });

        it('n affiche que la premiere phrase d un texte long', () => {
            const link = property.createFieldLink(LONG_JSON);
            const text = link.textContent || '';
            // Le JSON complet ne doit pas être déversé dans la cellule
            expect(text).not.toContain('imageSide');
            expect(text.length).toBeLessThan(200);
            // Un extrait au début du contenu
            expect(text).toMatch(/date.*Octobre 2026/);
        });

        it('signale la suite par des points de suspension', () => {
            const link = property.createFieldLink(LONG_JSON);
            expect((link.textContent || '')).toMatch(/…$/);
        });

        it('expose le texte complet au survol (title)', () => {
            const link = property.createFieldLink(LONG_JSON);
            expect(link.getAttribute('title')).toContain('imageSide');
        });

        it('premiere phrase complete puis ellipsis si le texte continue', () => {
            const value = 'Rendez-vous annulé. Il faudra reprendre contact au mois de janvier pour proposer une nouvelle date et reconfirmer le déplacement.';
            const link = property.createFieldLink(value);
            expect(link.textContent).toBe('Rendez-vous annulé. …');
        });

        it('conservation des liens wiki dans l extrait', () => {
            const link = property.createFieldLink('Voir [[Institution/Empire|Empire]] pour le détail du salon des métiers de Grenoble cette année.');
            expect(link.querySelector('a')).not.toBeNull();
            expect(link.textContent).toContain('Empire');
        });
    });

    describe('edition', () => {
        it('le clic affiche le textarea avec le texte complet', () => {
            const container = document.createElement('div');
            container.className = 'metadata-textfield';
            const link = property.createFieldLink(LONG_JSON);
            const input = property.createFieldInput(LONG_JSON) as HTMLTextAreaElement;
            link.style.display = 'none';
            input.style.display = 'none';
            container.appendChild(link);
            container.appendChild(input);
            document.body.appendChild(container);

            // Simuler modifyField via un clic sur le lien
            link.click();

            expect(link.style.display).toBe('none');
            expect(input.style.display).toBe('block');
            expect(input.value).toBe(LONG_JSON);
        });

        it('le textarea est agrandi pour un texte long', () => {
            const input = property.createFieldInput(LONG_JSON) as HTMLTextAreaElement;
            expect(input.rows).toBeGreaterThan(4);
        });

        it('apres edition, le lien reaffiche l extrait et pas le texte brut', async () => {
            const container = document.createElement('div');
            container.className = 'metadata-textfield';
            const link = property.createFieldLink('court');
            const input = property.createFieldInput(LONG_JSON) as HTMLTextAreaElement;
            container.appendChild(link);
            container.appendChild(input);
            document.body.appendChild(container);

            const update = jest.fn().mockResolvedValue(undefined);
            property.handleFieldInput(update, input, link);

            input.dispatchEvent(new Event('blur'));
            await Promise.resolve();
            await Promise.resolve();

            expect(update).toHaveBeenCalledWith(LONG_JSON);
            expect(link.style.display).not.toBe('none');
            expect(link.textContent).not.toContain('imageSide');
            expect(link.getAttribute('title')).toContain('imageSide');
        });
    });
});
