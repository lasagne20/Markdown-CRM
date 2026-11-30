import { PopulateManager } from '../../src/Config/PopulateManager';
import { ConfigLoader } from '../../src/Config/ConfigLoader';

describe('PopulateManager.mergeWithDefaults - resolution des defaultValue DateProperty', () => {
    let mockVault: any;
    let populateManager: PopulateManager;

    const localDate = (offsetDays = 0): string => {
        const d = new Date();
        d.setDate(d.getDate() + offsetDays);
        const year = d.getFullYear();
        const month = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    };

    beforeEach(() => {
        mockVault = {
            app: {},
            settings: { personalName: 'Test' },
            getPersonalName: () => 'Test',
            getDynamicClassFactory: () => ({
                getClassConfig: jest.fn().mockResolvedValue(null),
                getConfigManager: () => ({
                    configLoader: new ConfigLoader('./config', mockVault)
                })
            })
        };
        populateManager = new PopulateManager(mockVault);
    });

    it('resout defaultValue "today" en date reelle au lieu du litteral', async () => {
        const classConfig: any = {
            className: 'Note',
            properties: {
                date: {
                    name: 'date',
                    type: 'DateProperty',
                    defaultValue: 'today'
                }
            }
        };

        const merged = await populateManager.mergeWithDefaults(classConfig, {});
        expect(merged.date).toBe(localDate());
    });

    it('resout "tomorrow" et "yesterday" en dates reelles', async () => {
        const classConfig: any = {
            className: 'Note',
            properties: {
                demain: {
                    name: 'demain',
                    type: 'DateProperty',
                    defaultValue: 'tomorrow'
                },
                hier: {
                    name: 'hier',
                    type: 'DateProperty',
                    defaultValue: 'yesterday'
                }
            }
        };

        const merged = await populateManager.mergeWithDefaults(classConfig, {});
        expect(merged.demain).toBe(localDate(1));
        expect(merged.hier).toBe(localDate(-1));
    });

    it('conserve une date explicite telle quelle', async () => {
        const classConfig: any = {
            className: 'Note',
            properties: {
                date: {
                    name: 'date',
                    type: 'DateProperty',
                    defaultValue: '2025-01-15'
                }
            }
        };

        const merged = await populateManager.mergeWithDefaults(classConfig, {});
        expect(merged.date).toBe('2025-01-15');
    });

    it('retombe sur la valeur brute si la factory n est pas disponible', async () => {
        mockVault.getDynamicClassFactory = () => null;
        populateManager = new PopulateManager(mockVault);

        const classConfig: any = {
            className: 'Note',
            properties: {
                date: {
                    name: 'date',
                    type: 'DateProperty',
                    defaultValue: 'today'
                }
            }
        };

        const merged = await populateManager.mergeWithDefaults(classConfig, {});
        expect(merged.date).toBe('today');
    });
});
