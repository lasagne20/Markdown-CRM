# Filing System (Parents, Folders, and Automatic Sorting)

## Overview

Markdown CRM organizes records into a **folder-note hierarchy**: each record lives in a folder named after it, and its children live in that folder (optionally in a dedicated subfolder). The hierarchy is driven by parent properties in the YAML configuration, and the library keeps files physically sorted under their parent automatically — at creation, on property change, and on demand.

## Configuring parents

### Single parent

```yaml
className: "Institution"

parent:
  property: "lieu"    # the FileProperty linking to the parent record
  folder: "Instits"   # subfolder of the parent where children are filed
```

### Multiple parents (fallback list)

```yaml
className: "Personne"

parents:
  - property: postes   # ObjectProperty: first entry's institution wins
    folder: "Pers"
  - property: lieu     # fallback when postes is empty
    folder: "Pers"
```

The first property that resolves to an existing parent record drives the placement. For an `ObjectProperty`, the first file-type sub-property of the **first entry** is used (e.g. `postes[0].institution`).

### Inheritance

`parent`/`parents` are inherited through `extend` unless the child class defines its own.

## Folder-note layout

A record placed under a parent is filed like this:

```
France/AURA/38 - Isère/
  38150 - Anjou/                 ← parent record folder (folder-note)
    38150 - Anjou.md              ← parent note
    Instits/
      Accueil de loisirs.md       ← Institution children (folder: "Instits")
    Pers/
      Rémy Lepissier.md           ← Personne children (folder: "Pers")
```

- A record with children gets its own dedicated folder (named after it).
- The optional `folder` setting groups all children of a given class inside one subfolder.
- Records are scanned as children if they live in the parent's dedicated folder **or** carry a parent property pointing to it — so manually filed files are detected too.

## When sorting happens

| Trigger | Behaviour |
|---|---|
| Record creation (`onCreate`) | The new file is sorted under its parent immediately |
| Parent property change | Editing the parent property moves the record (and its own folder) to the new parent |
| `update()` / plugin command | Re-sorts the record against its current properties |

If a parent property is filled but resolves to **no existing file**, the library now tries to **materialize the parent from class data** before giving up (see below).

## Materializing a missing parent from data

When the parent pointed to does not exist as a file — e.g. a delegate whose commune exists only as a JSON entry — the sorting step searches the class data of the property's allowed classes (and their subclasses):

```yaml
# Personne
postes:
  type: "ObjectProperty"
  properties:
    institution:
      type: "FileProperty"
      classes: ["Institution", "Lieu"]   # searched classes (+ subclasses)
```

1. The link target name (`[[38140 - Rives]]` → `38140 - Rives`) is looked up in the `data` entries of each allowed class and subclass.
2. If an entry matches, it is materialized **like a normal creation** (`createInstanceFromDataObject`): the parent's own parents are resolved recursively, `onCreate` processes run, class data is merged.
3. The link is re-resolved and the child is filed under the freshly created parent.

This is generic: any parent class with a `data` section works. If no data entry matches, the file simply stays where it is.

## Refreshing a misfiled record

Files imported or moved manually can end up in the wrong folder. The plugin exposes a *refresh* action that calls `update()`:

- re-validates all properties,
- re-sorts the file under its current parent (moving its dedicated folder if needed).

`hasUnresolvedParent()` reports whether a parent property is configured but cannot be resolved — used by the plugin to tell "nothing to do" from "cannot be filed".

## Notes

- Moving a parent moves its whole folder-note (children follow).
- Empty leftover folders from previous placements are not cleaned automatically.
- The `populate` feature prompts for parent properties at creation time (see [Populate-Feature](./Populate-Feature.md)).
