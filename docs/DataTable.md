# Data Tables (JSON Entries Without Files)

## Overview

A `dataTable` display item renders **data entries** — records that exist in a class's JSON `data` section but have **no markdown file yet**. It is the bridge between bulk-imported data (schools, organizations, contact lists...) and your real records: entries are listed with a visually distinct style and a **Create record** button that materializes them on demand.

```yaml
- type: dataTable
  title: "Schools"
  source:
    class: Ecole
  columns:
    - name: "Name"
      propertyName: nom
    - name: "Level"
      propertyName: niveau
    - name: "Address"
      propertyName: adresse
```

## How entries are selected

By default, a dataTable lists the entries of `source.class` whose `parent` field equals the name of the current record:

```json
[
  {
    "nom": "Groupe scolaire de Bocsozel",
    "parent": "38260 - Mottier",
    "niveau": "Maternelle et élémentaire"
  }
]
```

### Filtering with conditions

`source.conditions` **replaces** the parent filter. Conditions use the same syntax and engine as everywhere else (see [Condition-System](./Condition-System.md)) and are evaluated against **each entry**:

```yaml
source:
  class: Personne
  conditions:
    - property: postes.institution
      type: contains
      value: current   # entries holding a post at THIS record
```

- The `current` keyword matches `[[links]]` pointing to the current record.
- Array paths are plucked (`postes.institution` tests every post).
- The parent scope can be re-expressed explicitly with `{property: parent, type: equals, value: current}`.

## Columns

```yaml
columns:
  - name: "Name"           # column header
    propertyName: nom       # entry field
  - name: "Post"
    propertyName: postes[0].poste   # path into arrays/objects
```

`propertyName` supports nested paths and array indexing (`postes[0].poste`), resolved with the same navigator as table columns.

## Rendering and lifecycle

- Entries render in a table with a **"Data" badge**, dotted borders and muted rows — clearly distinct from file tables.
- An entry is **omitted** when a record already exists for it (resolvable by link) or when a record carries it in its `dataMerged` marker.

### Create record

The **Create record** button materializes the entry:

1. The record is created with `createInstanceFromDataObject` — only fields defined in the class configuration are written, the entry's `parent` drives the filing (see [Filing-System](./Filing-System.md)), and `onCreate` processes run (auto-typing, class switching, renaming...).
2. The class data is merged into the new record.
3. The new record opens, and the entry leaves the dataTable (it now lives in the normal tables).

### Merge

The **Merge** button folds an entry into an **existing** record: the target is picked from the matching records of the current scope, metadata is read before any rename, the target is renamed to the entry's name if proposed, the entry's fields are written onto the record, and a `dataMerged` marker is added so the entry never reappears in dataTables.

## Remarks

- dataTables are typically placed next to a regular table of the same class: entries start in the dataTable, and migrate to the real table once created.
- Missing-parent creation also works the other way: creating a child whose parent has no file materializes the parent from data (see [Filing-System](./Filing-System.md)).
