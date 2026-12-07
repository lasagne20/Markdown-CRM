import { LinkProperty } from "./LinkProperty";
import { Property } from "./Property";
import { Vault } from "../vault/Vault";



export class EmailProperty extends LinkProperty{


  public override type : string = "email";
    // Used for property hidden for the user
    constructor(name : string, vault: Vault, args : {icon?: string, tooltip?: string} =  {icon: "mail"}) {
      super(name, vault, args)
    }

    override validate(email: string): string {
      // Le champ reçoit souvent un collage quelconque ("Flora Dupont
      // <flor@in.fr> Tél: 04 78...") : extraire le premier email du texte
      // au lieu de rejeter toute la chaîne (qui vidait la valeur).
      if (email == null || typeof email !== 'string') return "";
      const cleaned = email.replace(/^mailto:/i, "");
      const emailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;
      const match = cleaned.match(emailRegex);
      return match ? match[0] : "";
    }

    override createFieldContainer() {
      const field = document.createElement("div");
      field.classList.add("metadata-field");
      field.classList.add("metadata-field-email");
      return field;
  }

    override getLink(value: string): string {
      return `mailto:${value}`
    }

    /**
     * Le clic droit copie l'adresse nue : coller "mailto:..." dans un
     * autre champ/carnet d'adresses est inutilisable.
     */
    override getCopyValue(value: string): string {
      return value || "";
    }


}