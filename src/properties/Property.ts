import { File } from "../vault/File";
import { IApp } from "../interfaces/IApp";
import { Vault } from "../vault/Vault";
import { resolveNamedDefaultValue } from "../utils/Utils";

/**
 * Base class for all properties in the dynamic field system.
 * Represents an editable property with a dynamic user interface.
 * 
 * This class provides the base behavior for:
 * - Displaying metadata fields
 * - Inline editing of values
 * - User input validation
 * - Vault interaction
 */
export class Property {
    public name: string;
    public icon: string;
    public vault: Vault;
    public static: boolean;
    public title: string = "";
    public tooltip: string = "";
    public flexSpan = 0;
    public default: any;
    public aliases?: string[]; // Old property names for automatic migration

    public type : string = "text";

    /**
     * Validate and update file links within this property's value
     * Override in properties that contain file references
     * @param currentValue Current property value from metadata
     * @returns Updated value with validated file links, or null if no changes
     */
    async validateFileLinks(currentValue: any): Promise<any> {
        // Base implementation - no file validation needed
        return null;
    }

    /**
     * Property constructor.
     * Initializes a property with its name, vault, and configuration options.
     * 
     * @param name - Unique property name (used to identify the property in metadata)
     * @param vault - Vault instance for data operations
     * @param options - Optional property configuration
     * @param options.icon - Lucide icon to display next to the property (default: "align-left")
     * @param options.staticProperty - If true, the property is static and doesn't change (default: false)
     * @param options.flexSpan - Relative width of the property in the display (default: 1)
     * @param options.defaultValue - Default value of the property (default: "")
     * @param options.aliases - Array of old property names for automatic migration
     * @param options.tooltip - Tooltip text to display on icon hover
     */
    constructor(name: string, vault: Vault, options: { 
        icon?: string, 
        staticProperty?: boolean, 
        flexSpan?: number, 
        defaultValue?: any,
        aliases?: string[],
        tooltip?: string,
        [key: string]: any 
    } = {}) {
        const { icon = "align-left", staticProperty = false, flexSpan = 1, defaultValue = "", aliases, tooltip = "", ...additionalOptions } = options;
        this.flexSpan = flexSpan;
        this.name = name;
        this.vault = vault;
        this.icon = icon;
        this.default = defaultValue;
        this.aliases = aliases;
        this.tooltip = tooltip;
        this.static = staticProperty;

        // Assign additional options to the instance
        Object.assign(this, additionalOptions);
    }

    /**
     * Gets the default value of the property.
     * Handles special default values like "personalName" that require
     * dynamic resolution via the vault.
     * 
     * @returns The resolved default value of the property
     */
    getDefaultValue(){
        // Dictionnaire des valeurs par défaut nommées (personalName,
        // defaultCommercial, defaultAnimateur...) - cf resolveNamedDefaultValue.
        // Une valeur nommée non configurée donne '' (pas le nom en littéral).
        const resolved = resolveNamedDefaultValue(this.vault, this.default);
        return resolved === undefined ? '' : resolved;
    }

    /**
     * Reads the property value from the classe's metadata.
     * 
     * @param classe - Classe from which to read the property
     * @returns The property value or undefined if it doesn't exist
     */
    async read(classe: any): Promise<any> {
        return await classe.getPropertyValue(this.name);
    }

    /**
     * Validates and normalizes an input value for this property.
     * The base method returns the value unchanged, but can be 
     * overridden by derived classes to perform transformations.
     * 
     * @param value - Value to validate and normalize
     * @returns The validated and normalized value
     */
    validate(value: string) {
        return value;
    }

    /**
     * Generates a link for the property value.
     * Used to create clickable links in the user interface.
     * 
     * @param value - Value for which to generate a link
     * @returns The link representation of the value
     */
    getLink(value: string) {
        return value;
    }

    /**
     * Formats a value for "pretty" display in the interface.
     * Can be overridden for property type-specific formatting.
     * 
     * @param value - Value to format for display
     * @returns The formatted value for display
     */
    getPretty(value: string) {
        return value;  
    }

    /**
     * Migrate property aliases in metadata.
     * Copies value from first found alias to the new property name.
     * 
     * @param metadata - Current metadata object
     * @param deleteAfterMigration - Whether to delete old alias properties after migration
     * @returns Object with hasChanges flag and updated metadata
     */
    migrateAliases(metadata: Record<string, any>, deleteAfterMigration: boolean): { hasChanges: boolean; updates: Record<string, any> } {
        if (!this.aliases || this.aliases.length === 0) {
            return { hasChanges: false, updates: metadata };
        }

        const updates = { ...metadata };
        let hasChanges = false;

        // Find first alias that exists in metadata (for migration)
        let foundInAlias: string | undefined;
        for (const oldName of this.aliases) {
            if (oldName in metadata) {
                foundInAlias = oldName;
                break;
            }
        }

        // Check if new property needs migration (doesn't exist or is empty)
        const needsMigration = !(this.name in metadata) || metadata[this.name] === undefined || metadata[this.name] === '';

        // If an alias is found and migration is needed, migrate its value
        if (foundInAlias && needsMigration) {
            updates[this.name] = metadata[foundInAlias];
            hasChanges = true;
        }

        // Delete ALL aliases if setting is enabled (regardless of migration)
        if (deleteAfterMigration) {
            for (const oldName of this.aliases) {
                if (oldName in updates) {
                    delete updates[oldName];
                    hasChanges = true;
                }
            }
        }

        return { hasChanges, updates };
    }

    /**
     * Generates the complete display of the property for a given classe.
     * Configures the display mode (static or editable) and title,
     * then delegates DOM creation to fillDisplay.
     * 
     * @param classe - Classe for which to generate the display
     * @param args - Display options
     * @param args.staticMode - If true, displays the property in read-only mode
     * @param args.title - Custom title for the property
     * @returns The DOM element representing the property
     */
    async getDisplay(classe: any, args : {staticMode? : boolean, title?: string, displayMode?: string} = {staticMode : false, title:""}) {
        this.static = args.staticMode ? true : this.static;
        // Le title de l'item display prime ; sans lui, on garde le
        // title déclaré dans la config de la propriété (au lieu de
        // l'écraser : les propriétés sans title d'item n'affichaient
        // jamais leur titre de config)
        this.title = args.title ? args.title : (this.title ?? "");
        
        // Apply display mode if provided (for ObjectProperty)
        if (args.displayMode && 'display' in this) {
            (this as any).display = args.displayMode;
        }
        
        let value = await this.read(classe);
        
        return this.fillDisplay(value, async (value: any) => await classe.updatePropertyValue(this.name, value), { ...args, classe });
    }

    /**
     * Fills and builds the complete DOM display of the property.
     * Creates the HTML structure with optional title, icon and editable content.
     * For normal properties: displays title on first line, then icon and content on second line (both centered).
     * 
     * @param value - Current property value to display
     * @param update - Update function called during changes
     * @param args - Additional arguments for configuration
     * @returns The complete DOM element of the property
     */
    fillDisplay(value: any, update: (value: any) => Promise<void>, args? : { classe?: any }) {
        const field = this.createFieldContainer();

        // First line: title (if present)
        if (this.title) {
            const title = document.createElement("div");
            title.textContent = this.title;
            title.classList.add("metadata-title");
            field.appendChild(title);
        }

        // Second line: icon and content container (centered)
        const contentLine = document.createElement("div");
        contentLine.classList.add("metadata-content-line");
        
        const iconContainer = this.createIconContainer(update, args?.classe);
        const fieldContainer = this.createFieldContainerContent(update, value);

        contentLine.appendChild(iconContainer);
        contentLine.appendChild(fieldContainer);
        field.appendChild(contentLine);

        return field;
    }

    /**
     * Creates the main container for the property display.
     * Defines the basic HTML structure with appropriate CSS classes.
     * 
     * @returns The main container div element of the property
     */
    createFieldContainer() {
        const field = document.createElement("div");
        field.classList.add("metadata-field");
        return field;
    }

    /**
     * Creates the icon container for the property.
     * Adds a click handler to toggle to edit mode if the property is not static.
     * 
     * @param update - Update function to persist changes
     * @returns The icon container element with its events
     */
    createIconContainer(update: (value: string) => Promise<void>, classe?: any) {
        const iconContainer = document.createElement("div");
        iconContainer.classList.add("icon-container");
        if (this.icon) {
            const icon = document.createElement("div");
            this.vault.app.setIcon(icon, this.icon);
            
            // Add tooltip if configured
            if (this.tooltip) {
                const settings = this.vault.app.getSettings();
                const tooltipType = settings.tooltipType || 'title'; // Default to 'title'
                
                if (tooltipType === 'title' || tooltipType === 'both') {
                    icon.setAttribute("title", this.tooltip);
                }
                if (tooltipType === 'aria-label' || tooltipType === 'both') {
                    icon.setAttribute("aria-label", this.tooltip);
                }
            }
            
            iconContainer.appendChild(icon);
            if (!this.static) {
                icon.style.cursor = "pointer";
                icon.addEventListener("click", (event) => {
                    this.modifyField(event)});
            }
        }
        return iconContainer;
    }

    /**
     * Handles switching to edit mode when the user clicks on the icon.
     * Hides the read-only display and shows the input field with focus.
     * 
     * @param event - Click event on the icon
     */
    modifyField(event: Event) {
        // Read-only properties never enter edit mode
        if (this.static) {
            return;
        }
        const link = (event.target as HTMLElement).closest('.metadata-field')?.querySelector('.field-link') as HTMLElement;
        const input = (event.target as HTMLElement).closest('.metadata-field')?.querySelector('.field-input') as HTMLInputElement;
        if (link && input) {
            link.style.display = "none";
            input.style.display = "block";
            input.focus(); 
        }
    }

    /**
     * Creates the field container content with input and link elements.
     * Manages the visibility of edit and display modes based on property state.
     * 
     * @param update - Update function to persist changes
     * @param value - Current value to display
     * @returns The field container div with input and link elements
     */
    createFieldContainerContent(update: (value: string) => Promise<void>, value: string): HTMLDivElement {
        const fieldContainer = document.createElement("div");
        fieldContainer.classList.add("field-container");

        const currentField = value;
        const input = this.createFieldInput(currentField);
        const link = this.createFieldLink(currentField);

        if (this.static) {
            link.style.display = "";
            input.style.display = "none";
        } else {
            if (currentField) {
                link.style.display = "";
                input.style.display = "none";
            } else {
                input.style.display = "block";
                link.style.display = "none";
            }
        }

        fieldContainer.appendChild(link);
        fieldContainer.appendChild(input);

        if (!this.static) {
            this.handleFieldInput(update, input, link);
        }

        return fieldContainer;
    }

    /**
     * Creates a clickable link element for displaying the property value.
     * Configures cursor style and click behavior based on static property.
     * 
     * @param value - Value to display in the link
     * @returns The configured link div element
     */
    createFieldLink(value: string) {
        const link = document.createElement("div");
        const pretty = this.getPretty(value) || "";
        link.textContent = pretty;
        // Nom complet au survol : dans les cellules de tableaux le lien est
        // tronqué avec "…" (le début du nom reste visible)
        link.title = pretty;
        link.classList.add("field-link");
        link.style.cursor = this.static ? "default" : "text";
        if (!this.static) {
            link.addEventListener("click", (event) => this.modifyField(event));
        }
        return link;
    }

    /**
     * Handles input field events for editing functionality.
     * Sets up blur and keyboard event listeners to save changes.
     * 
     * @param update - Update function to persist changes
     * @param input - Input element to handle
     * @param link - Link element to show after editing
     */
    handleFieldInput(update: (value: string) => Promise<void>, input: HTMLInputElement | HTMLTextAreaElement, link: HTMLElement) {
        input.addEventListener("blur", async () => {
            await this.updateField(update, input, link);
        });

        input.addEventListener("keydown", async (event) => {
            if ((event as KeyboardEvent).key === "Enter" || (event as KeyboardEvent).key === "Escape") {
                    event.preventDefault();
                    await this.updateField(update, input, link);
            }
        });
    }

    /**
     * Creates an input field for editing the property value.
     * Base implementation creates a text input, can be overridden for specific input types.
     * 
     * @param value - Initial value for the input field
     * @returns The configured input element (input or textarea)
     */
    createFieldInput(value: string) : HTMLInputElement | HTMLTextAreaElement {
        const input = document.createElement("input");
        input.type = "text";
        input.value = value || "";
        input.classList.add("field-input");
        return input;
    }

    /**
     * Updates the field value and switches back to display mode.
     * Validates the input, updates the backend, and refreshes the UI.
     * 
     * @param update - Update function to persist the changes
     * @param input - Input element containing the new value
     * @param link - Link element to update and show
     */
    async updateField(update: (value: string) => Promise<void>, input: HTMLInputElement | HTMLTextAreaElement, link: HTMLElement) {
        const raw = input.value;
        const validated = this.validate(raw);
        // validate() renvoie '' dans deux cas : champ vidé (légitime) ou
        // valeur INVALIDE. On distingue sur la valeur brute : une saisie
        // non vide dont la validation échoue est REJETÉE — on ne persiste
        // pas la valeur brute non validée, le champ revient à l'affichage
        // précédent.
        if (raw !== '' && (validated === '' || validated === null || validated === undefined)) {
            try {
                this.vault.app.sendNotice?.(`Valeur invalide pour "${this.name}" : modification refusée`);
            } catch { /* notice indisponible (tests) : ignorer */ }
            input.style.display = "none";
            link.style.display = "";
            return;
        }
        const toSave = raw === '' ? '' : validated;
        await update(toSave);
        // Always exit edit mode — never leave the input stuck open
        input.style.display = "none";
        this.refreshFieldLinkDisplay(link, toSave);
        link.style.display = "";
    }

    /**
     * Refreshes the read-only display (link) after an edit or a reload.
     * Base implementation shows the pretty value; subclasses with a
     * specific display (ex: TextProperty excerpt) can override.
     */
    protected refreshFieldLinkDisplay(link: HTMLElement, value: any) {
        link.textContent = this.getPretty(value) || value;
        if ((link as HTMLAnchorElement).href) {
            (link as HTMLAnchorElement).href = this.getLink(value);
        }
    }

    /**
     * Reloads the dynamic content of the property field from the classe.
     * Updates both the display link and input field with the current classe value.
     * 
     * @param classe - Classe from which to reload the property value
     */
    async reloadDynamicContent(classe: any) {
        const field = document.querySelector('.metadata-field');
        if (field) {
            const newValue = await this.read(classe);
            const link = field.querySelector('.field-link') as HTMLElement;
            const input = field.querySelector('.field-input') as HTMLInputElement;
            if (link && input) {
                link.textContent = newValue;
                input.value = newValue;
            }
        }
    }
}

