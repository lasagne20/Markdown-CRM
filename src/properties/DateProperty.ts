import flatpickr from "flatpickr";
import { French } from "flatpickr/dist/l10n/fr";
import { Property } from "./Property";
import { Vault } from "../vault/Vault";

const iconMap : {[key: string] : string}= {
    "yesterday" : "calendar-arrow-down",
    "today" : "calendar-check",
    "tomorrow" : "calendar-arrow-up",
    "next-week" : "calendar-clock",
    "2-week" : "calendar-clock",
    "1-month" : "calendar-days",
    "6-month" : "calendar-range",
    "delete" : "trash-2"
}

const labelMap : {[key: string] : string}= {
    "yesterday" : "Hier",
    "today" : "Aujourd'hui",
    "tomorrow" : "Demain",
    "next-week" : "Semaine suivante",
    "2-week" : "2 semaines",
    "1-month" : "1 mois",
    "6-month" : "6 mois",
    "delete" : "Supprimer"
}

export class DateProperty extends Property {

    private quickSelectIcons: string[];
    public override type : string = "date";

    constructor(name: string, vault: Vault, quickSelectIcons: string[] = [], args : {icon?: string, static?: boolean, aliases?: string[], tooltip?: string, default?: any} = {}) {
        super(name, vault, args);
        this.quickSelectIcons = quickSelectIcons
        
    }




    // Crée l'affichage du champ date
    override fillDisplay(value : any, update: (value: string) => Promise<void>, args? : {}) {
        // Normalize special date values like "today", "tomorrow", "yesterday"
        // Range values ("YYYY-MM-DD to YYYY-MM-DD") are already in storage format:
        // they must not go through getDateForOption (which would replace them
        // with the current date)
        if (value && typeof value === 'string' && !value.match(/^\d{4}-\d{2}-\d{2}$/) && !value.includes(' to ')) {
            // If value is not in YYYY-MM-DD format, try to convert it
            try {
                value = this.formatDateForStorage(this.getDateForOption(value));
            } catch (error) {
                console.warn(`Invalid date value: ${value}`, error);
                value = "";
            }
        }
        
        const fieldContainer = document.createElement("div");
        fieldContainer.classList.add("metadata-field");

        if (this.title) {
            const title = document.createElement("div");
            title.textContent = this.title;
            title.classList.add("metadata-title");
            fieldContainer.appendChild(title);
        }

        const contentRow = document.createElement("div");
        contentRow.style.display = "flex";
        contentRow.style.flexDirection = "row";
        contentRow.style.alignItems = "center";
        contentRow.style.gap = "4px";

        const iconContainer = this.createIconContainer(update);
        contentRow.appendChild(iconContainer);

        const dateContainer = this.createFieldContainerContent(update, value);
        contentRow.appendChild(dateContainer);

        fieldContainer.appendChild(contentRow);

        return fieldContainer;
    }


    // Crée un champ d'input pour la date
    createFieldDate(value: string, update: (value: string) => Promise<void>, link: HTMLDivElement) {
        const input = document.createElement("input");
        input.type = "text";
        input.value = value || "";  // Formaté en "YYYY-MM-DD" pour le stockage
        input.classList.add("field-input");

        // flatpickr déclenche onChange (sélection) PUIS onClose (fermeture).
        // Sans garde, chaque sélection produisait deux updates concurrents avec
        // la même valeur ; et onClose écrasait l'input avec "" avant d'updater,
        // vidant la date. La garde saute les updates redondants (même valeur) et
        // onClose relit la valeur réelle de l'input au lieu de la vider.
        let lastRequestedValue = value || "";
        const guardedUpdate = async (newValue: string): Promise<void> => {
            if (newValue === lastRequestedValue) {
                return;
            }
            lastRequestedValue = newValue;
            await update(newValue);
        };

        flatpickr(input, {
            dateFormat: "Y-m-d",  // Stocker en "YYYY-MM-DD"
            defaultDate: value || "",
            locale: French,
            onChange: async (selectedDates: Date[]) => {
                const selectedDate = selectedDates[0];
                if (selectedDate) {
                    // Met à jour la valeur de l'input avec le format "YYYY-MM-DD"
                    input.value = this.formatDateForStorage(selectedDate);
                    await this.updateField(guardedUpdate, input, link)
                }
            },
            onClose : async () => {
                await this.updateField(guardedUpdate, input, link)
            }
        });
        return input;
    }
    
    // Crée un lien qui affiche la date (au format "26 février 2025")
    override createFieldLink(value: string) {
        const link = document.createElement("div");
        link.textContent = value ? this.formatDateForDisplay(value) : "Aucune date sélectionnée";
        link.classList.add("date-field-link");
        link.classList.add("field-link");
        // Capture l'état au RENDU : une RangeDateProperty dérivée met
        // static = true seulement pendant getDisplay (restauré ensuite),
        // un garde au moment du clic serait donc contourné.
        const isStatic = this.static;
        if (isStatic) {
            link.style.cursor = "default";
        } else {
            link.style.cursor = "pointer";
            link.onclick = (event) => this.modifyField(event);
        }
        return link;
    }

    // Formate la date pour l'affichage : "Lundi 26 février 2025"
    formatDateForDisplay(date: string): string {
        const parsedDate = new Date(date);
        return parsedDate.toLocaleDateString("fr-FR", { 
            weekday: "long",
            day: "numeric", 
            month: "long", 
            year: "numeric" 
        });
    }

    override getPretty(value: string): string {
        return this.formatDateForDisplay(value);
    }

    // Formate la date pour le stockage : "YYYY-MM-DD"
    formatDateForStorage(date: Date): string {
        // Format en local pour éviter le décalage de fuseau horaire
        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const day = String(date.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    }
    
    // Ajoute les options "Aujourd'hui", "Demain", "Semaine prochaine"...
    createQuickSelect(value: string, update: (value: string) => Promise<void>, link: HTMLElement, input: HTMLInputElement) {
        const quickSelectContainer = document.createElement("div");
        quickSelectContainer.classList.add("quick-select-container");

        this.quickSelectIcons.forEach(option => {
            const button = document.createElement("button");
            if (iconMap[option]) {
                this.vault.app.setIcon(button, iconMap[option]);
            }
            const label = labelMap[option] ?? option;
            button.title = label;
            // setIcon remplace le contenu du bouton : le libellé est
            // ajouté APRÈS l'icône
            button.appendChild(document.createTextNode(label));

            button.addEventListener("click", async () => {
                // Supprimer : vide la date et montre le champ de saisie
                if (option === "delete") {
                    input.value = "";
                    await update("");
                    link.textContent = "Aucune date sélectionnée";
                    link.style.display = "none";
                    input.style.display = "block";
                    return;
                }
                const date = this.getDateForOption(option);  // Obtenir la date pour l'option choisie
                await update(this.formatDateForStorage(date));
                link.textContent = this.formatDateForDisplay(this.formatDateForStorage(date));
                link.style.display = "";
                input.style.display = "none";
            });

            quickSelectContainer.appendChild(button);
        });

        return quickSelectContainer;
    }

    override getDefaultValue() {
        // Une date explicite (YYYY-MM-DD) est déjà au format de stockage :
        // getDateForOption remplacerait toute valeur non spéciale par la
        // date du jour, détruisant un défaut configuré explicitement
        if (this.default && /^\d{4}-\d{2}-\d{2}$/.test(String(this.default))) {
            return String(this.default);
        }
        return this.formatDateForStorage(this.getDateForOption(this.default))
    }

    getDateForOption(option: string): Date {
        const today = new Date();
        switch(option) {
            case "yesterday": {
                const yesterday = new Date(today);
                yesterday.setDate(today.getDate() - 1);
                return yesterday;
            }
            case "today": return new Date(today);
            case "tomorrow": {
                const tomorrow = new Date(today);
                tomorrow.setDate(today.getDate() + 1);
                return tomorrow;
            }
            case "next-week": {
                const nextWeek = new Date(today);
                nextWeek.setDate(today.getDate() + 7);
                return nextWeek;
            }
            case "2-week": {
                const twoWeeks = new Date(today);
                twoWeeks.setDate(today.getDate() + 14);
                return twoWeeks;
            }
            case "1-month": return this.addMonths(today, 1);
            case "6-month": return this.addMonths(today, 6);
            default: return new Date(today);
        }
    }

    // Ajoute des mois en bornant le jour au dernier jour du mois cible
    // (31 janvier + 1 mois = 28/29 février, pas 3 mars)
    private addMonths(date: Date, months: number): Date {
        const result = new Date(date);
        const day = result.getDate();
        result.setDate(1);
        result.setMonth(result.getMonth() + months);
        const daysInMonth = new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate();
        result.setDate(Math.min(day, daysInMonth));
        return result;
    }

    // Crée un conteneur pour afficher la date et la sélection rapide
    override createFieldContainerContent(update: (value: string) => Promise<void>, value: string): HTMLDivElement {
        const fieldContainer = document.createElement("div");
        fieldContainer.classList.add("field-container");
        fieldContainer.classList.add("metadata-field");

        const currentField = value;
        const link = this.createFieldLink(currentField);
        const input = this.createFieldDate(currentField, update, link);
        

        // Read-only mode: only the link is shown, no quick-select buttons.
        // (Captured at render time: a derived RangeDateProperty only sets
        // static during getDisplay.)
        if (this.static) {
            link.style.display = "";
            input.style.display = "none";
            fieldContainer.appendChild(link);
            fieldContainer.appendChild(input);
            return fieldContainer;
        }

        // Affichage initial : Si la date existe, afficher le lien
        if (currentField && this.validate(value)) {
            link.style.display = "";
            input.style.display = "none";
        } else {
            input.style.display = "block";
            link.style.display = "none";
        }

        // Créer un conteneur avec les boutons de sélection rapide
        const quickSelectContainer = this.createQuickSelect(currentField, update, link, input);

        fieldContainer.appendChild(link);
        fieldContainer.appendChild(input);
        fieldContainer.appendChild(quickSelectContainer);
        

        return fieldContainer;
    }

    // Met à jour la valeur de la date et bascule l'affichage entre le lien et l'input
    override async updateField(update: (value: string) => Promise<void>, input: HTMLInputElement, link: HTMLElement) {
        let value = this.validate(input.value);
        if (value) {
            await update(value);  // Met à jour avec la date au format "YYYY-MM-DD"
            input.style.display = "none";
            link.textContent = this.formatDateForDisplay(value);  // Affichage avec le mois en lettres
            link.style.display = "";
        } else {
            await update(input.value);
        }
    }


}
