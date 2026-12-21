import { LinkProperty } from "./LinkProperty";
import { Property } from "./Property";
import { Vault } from "../vault/Vault";



export class AdressProperty extends LinkProperty{

  public override type : string = "adress";

    // Used for property hidden for the user
    constructor(name : string, vault: Vault, args : {icon?: string, tooltip?: string}= {icon: "map-pinned"}) {
      super(name, vault, args)
    }

    
    override validate(value: string) {
      return value;
   }

    override getLink(value: string): string {
      return `https://www.google.com/maps/search/${encodeURIComponent(value)}`;
    }

    /**
     * Valeur copiée par le clic droit sur le lien : l'adresse brute.
     * Coller l'URL Google Maps générée est inutilisable (cf. EmailProperty,
     * qui copie aussi la valeur nue plutôt que le mailto).
     */
    override getCopyValue(value: string): string {
      return value;
    }
}