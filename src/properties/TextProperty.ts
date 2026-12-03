import { LinkProperty } from "./LinkProperty";
import { Property } from "./Property";
import { IFile } from "../interfaces/IApp";
import { Vault } from "../vault/Vault";

export class TextProperty extends Property {
  override type: string = "text";

  // Longueur au-delà de laquelle le texte est affiché en extrait
  // (première phrase) au lieu d'être déversé entier dans la cellule
  private static readonly SHORT_TEXT_MAX = 100;
  private static readonly EXCERPT_MAX = 140;

  constructor(name: string, vault: Vault, args: {icon?: string, aliases?: string[], tooltip?: string} = {}) {
    super(name, vault, args);
  }

  /**
   * Extrait d'affichage d'un texte long : première phrase (ou premiers
   * caractères si la phrase est interminable), espaces et retours à la
   * ligne repliés, suite signalée par une ellipse.
   */
  private getExcerpt(value: string): string {
    const collapsed = value.replace(/\s+/g, " ").trim();
    if (collapsed.length <= TextProperty.SHORT_TEXT_MAX) {
      return collapsed;
    }
    const sentence = collapsed.match(/^[^.!?]+[.!?]/);
    let excerpt = sentence
      ? sentence[0]
      : collapsed.slice(0, TextProperty.SHORT_TEXT_MAX).trimEnd();
    if (excerpt.length > TextProperty.EXCERPT_MAX) {
      excerpt = excerpt.slice(0, TextProperty.EXCERPT_MAX).trimEnd() + "…";
    } else if (excerpt.length < collapsed.length) {
      excerpt += " …";
    }
    return excerpt;
  }

  /**
   * Remplit le lien d'affichage : extrait (première phrase) pour un texte
   * long, texte complet sinon, liens wiki préservés. Le texte complet reste
   * accessible au survol (title) et à l'édition (clic → textarea).
   */
  private applyTextToLink(link: HTMLElement, value: any) {
    const stringValue = typeof value === 'string' ? value :
                       (Array.isArray(value) ? (value as any[]).join(', ') :
                       (value ? String(value) : ''));

    const excerpt = this.getExcerpt(stringValue);
    link.innerHTML = excerpt
      ? excerpt.replace(/\[\[(.*?)(?:\|(.*?))?\]\]/g, (_match: string, path: string, alias: string) => {
        const display = alias || path;
        return `<strong><a href="#" data-path="${path}">${display}</a></strong>`;
      })
      : "";

    // Texte complet au survol quand l'affichage est tronqué
    if (excerpt !== stringValue.trim()) {
      link.title = stringValue;
    } else {
      // ?. : tolère les faux liens des tests partiels
      (link as any).removeAttribute?.("title");
    }
  }

  /**
   * Après une édition : réafficher l'extrait, pas le texte brut entier.
   */
  protected override refreshFieldLinkDisplay(link: HTMLElement, value: any) {
    this.applyTextToLink(link, value);
  }

  override createFieldInput(value: string) {
    const textarea = document.createElement("textarea");
    textarea.value = value || "";
    textarea.classList.add("field-textarea");
    // Agrandir le textarea pour les textes longs : édition confortable
    const lines = (value || "").split("\n").length;
    textarea.rows = Math.min(15, Math.max(4, lines + 1));
    textarea.style.resize = "vertical"; // Allow vertical resizing

    // Add autocomplete functionality
    textarea.setAttribute("data-keydown-listener", "false")
    textarea.oninput = async () => await this.handleAutocomplete(textarea);

    return textarea;
  }

  override createFieldContainer() {
    const field = document.createElement("div");
    field.classList.add("metadata-textfield");
    return field;
  }

  override createFieldLink(value: string) {
    const link = document.createElement("div");
    this.applyTextToLink(link, value);
    link.classList.add("field-textlink");
    link.style.cursor = this.static ? "default" : "text";
    if (!this.static) {
      link.onclick = (event) => this.modifyField(event);
    }

    // Add click event for links
    link.querySelectorAll("a").forEach(anchor => {
      anchor.onclick = async (event) => {
        event.preventDefault();
        const target = anchor.getAttribute('data-path') || (event.target as HTMLElement).textContent;
        if (target) {
          const classe = await this.vault.getFromLink(target);
          if (classe) {
              let path = classe.getPath();
              if (path){
                 await this.vault.app.open(path);
              }
              
          } else {
            this.vault.app.sendNotice(`Le fichier ${target}.md n'existe pas`);
          }
        }
      };
    });

    return link;
  }

  override modifyField(event: Event) {
    const link = (event.target as HTMLElement).closest('.metadata-textfield')?.querySelector('.field-textlink') as HTMLElement;
    const input = (event.target as HTMLElement).closest('.metadata-textfield')?.querySelector('.field-textarea') as HTMLInputElement;
    if (link && input) {
      link.style.display = "none";
      input.style.display = "block";
      input.focus();
    }
  }

  override handleFieldInput(update: (value: string) => Promise<void>, input: HTMLInputElement | HTMLTextAreaElement, link: HTMLElement) {
    input.onblur = async () => {
      if (!input.parentElement?.querySelector(".autocomplete-dropdown")) {
        await this.updateField(update, input, link);
        return;
      }
    };

    input.onkeydown = async (event: KeyboardEvent) => {
        if (event.key === "Escape") {
                event.preventDefault();
                await this.updateField(update, input, link);
        }
    };
  }


  async handleAutocomplete(textarea: HTMLTextAreaElement) {
    let dropdown = textarea.parentElement?.querySelector(".autocomplete-dropdown") as HTMLElement;

    // Remove existing dropdown if present
    if (dropdown) {
      dropdown.remove();
    }

    dropdown = document.createElement("div");
    dropdown.classList.add("autocomplete-dropdown");
    dropdown.style.position = "absolute";

    const cursorPosition = textarea.selectionStart || 0;
    const textBeforeCursor = textarea.value.substring(0, cursorPosition);
    const lastWordMatch = textBeforeCursor.match(/(\S+)$/);
    const query = lastWordMatch ? lastWordMatch[0].toLowerCase() : "";

    if (!query) {
      return; // No query, don't show the dropdown
    }

    /* TODO
    const files = (await this.vault.app.listFiles());
    const suggestions = files.filter((file: File) =>
      file.getName().toLowerCase().includes(query)
    );*/
    const files = await this.vault.app.listFiles();
    const suggestions = files.filter((file: IFile) =>
      file.name.toLowerCase().includes(query)
    );  

    if (suggestions.length === 0) {
      return; // No suggestions, don't show the dropdown
    }

    // Calculate the position of the word being edited
    const textBeforeWord = textBeforeCursor.substring(0, lastWordMatch?.index || 0);
    const tempSpan = document.createElement("span");
    tempSpan.style.visibility = "hidden";
    tempSpan.style.whiteSpace = "pre-wrap";
    tempSpan.style.position = "absolute";
    tempSpan.style.font = window.getComputedStyle(textarea).font;
    tempSpan.textContent = textBeforeWord;

    document.body.appendChild(tempSpan);
    const rect = tempSpan.getBoundingClientRect();
    const textareaRect = textarea.getBoundingClientRect();
    dropdown.style.top = `${textareaRect.top + rect.height + window.scrollY}px`;
    dropdown.style.left = `${textareaRect.left + rect.width + window.scrollX}px`;
    dropdown.style.width = `${textareaRect.width}px`;
    document.body.removeChild(tempSpan);

    suggestions.forEach((file: IFile, index: number) => {
      const item = document.createElement("div");
      item.classList.add("autocomplete-item");
      item.textContent = file.name;
      item.tabIndex = 0; // Make it focusable
      item.dataset.index = index.toString();

      item.onclick = () => {
        this.insertSuggestion(textarea, `[[${file.path}|${file.name}]]`, lastWordMatch?.index || 0, query.length);
        dropdown.remove();
      };

      dropdown.appendChild(item);
    });

    textarea.parentElement?.appendChild(dropdown);

    let selectedIndex = -1;

    const updateSelection = (newIndex: number) => {
      const items = dropdown.querySelectorAll(".autocomplete-item");
      if (selectedIndex >= 0) {
        items[selectedIndex].classList.remove("selected");
      }
      selectedIndex = newIndex;
      if (selectedIndex >= 0 && selectedIndex < items.length) {
        items[selectedIndex].classList.add("selected");
        items[selectedIndex].scrollIntoView({ block: "nearest" });
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      const items = dropdown.querySelectorAll(".autocomplete-item");
      if (event.key === "ArrowDown") {
        event.preventDefault();
        updateSelection((selectedIndex + 1) % items.length);
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        updateSelection((selectedIndex - 1 + items.length) % items.length);
      } else if (event.key === "Escape") {
        dropdown.remove();
        textarea.removeEventListener("keydown", handleKeyDown); // Clean up event listener
        textarea.removeEventListener("keydown", handleEnter)
      }
    };
    let isEnterHandled = false;
    const handleEnter = (event: KeyboardEvent) => {
      const items = dropdown.querySelectorAll(".autocomplete-item");
      if (event.key === "Enter") {
        if (isEnterHandled) return; // Empêche l'exécution multiple
        isEnterHandled = true;
        textarea.removeEventListener("keydown", handleKeyDown)
        textarea.removeEventListener("keydown", handleEnter)
        dropdown.remove();
        event.preventDefault();
        const items = dropdown.querySelectorAll(".autocomplete-item");
        if (selectedIndex >= 0 && selectedIndex < items.length) {
          const selectedItem = items[selectedIndex];
          const suggestion = selectedItem.textContent || "";
          this.insertSuggestion(textarea, `[[${suggestion}]]`, lastWordMatch?.index || 0, query.length);
        }
        
      }
    }
    
    if (!textarea.hasAttribute("data-keydown-listener")) {
      textarea.addEventListener("keydown", handleKeyDown);
      textarea.addEventListener("keydown", handleEnter);
      textarea.setAttribute("data-keydown-listener", "true");
    }

    const removeDropdown = () => {
      dropdown.remove();
      textarea.removeEventListener("keydown", handleKeyDown);
    };

    document.addEventListener("click", (event) => {
      if (!dropdown.contains(event.target as Node) && event.target !== textarea) {
        removeDropdown();
      }
    }, { once: true });
  }

  insertSuggestion(textarea: HTMLTextAreaElement, suggestion: string, startIndex: number, queryLength: number) {
    const before = textarea.value.substring(0, startIndex);
    const after = textarea.value.substring(startIndex + queryLength);
    textarea.value = `${before}${suggestion}${after}`;
    textarea.setSelectionRange(before.length + suggestion.length, before.length + suggestion.length);
    textarea.focus();
  }
}
