# Timeline Widget

## Overview

The `timeline` display item renders a chronological journal of contact events (or any dated entries) stored in an `ObjectProperty`. Beyond the local property of the current record, a timeline can **merge entries from other records** (`sources`), including read-only entries derived from other classes (e.g. completed Actions), and edit entries in place with write-back to the record that owns them.

```yaml
- type: timeline
  title: "Outreach journal"
  property: suivie
  label: "Office"
  sort: desc
  groupDisplay: names
  groupOpenTab: "Suivie"
  columns:
    - property: date
    - property: type
      title: "Contact type"
    - property: description
  sources:
    - class: Personne
      smartFilter: children
      property: suivie
```

## Options

| Option | Description |
|---|---|
| `title` | Section heading rendered above the timeline |
| `className` | CSS class added to the container |
| `property` | The `ObjectProperty` of the current record that holds the local entries |
| `label` | Display name for the current record in grouped headers (default: record name) |
| `sort` | `asc` or `desc` (entries without dates always sort last) |
| `sortProperty` | Sub-property used for sorting (default: `date`) |
| `groupDisplay` | `badge` (icon + count) or `names` (clickable stacked names) |
| `groupOpenTab` | Tab name opened when a grouped name is clicked |
| `columns` | Columns of the entry table (see below) |
| `sources` | Additional record collections to merge (see below) |
| `targets` | Explicit records into which new entries can be written (overrides the automatic list) |

## Columns

Each column maps to a sub-property of the timeline's `ObjectProperty`:

```yaml
columns:
  - property: date
  - property: _source      # special: which record owns the entry
  - property: type
    title: "Contact type"  # overrides the sub-property title
  - property: description
```

- `title` overrides the column header.
- `_source` renders the record the entry belongs to.
- `_name` renders the entry's own record name (for per-entry sources).

## Sources

Each source merges entries from a set of records:

```yaml
sources:
  # Editable: entries live in each Person's own property; write-back
  # writes to the Person, not to the current record
  - class: Personne
    smartFilter: children
    property: suivie

  # Read-only: entries DERIVED from Actions, never copied into the
  # property — remapped, given fixed values, styled differently
  - class: Action
    smartFilter: children
    conditions:
      - property: etat
        type: equalsAny
        values: ["Réalisé", "Facturé", "Payé"]
    mapping:
      interlocuteur: commercial
    defaults:
      type: "Action"
    rowClass: timeline-action-row
```

| Source option | Description |
|---|---|
| `class` | Class of the records to scan |
| `smartFilter` | `children`, `parent`, `siblings`, `roots` or `all` (like tables) |
| `conditions` / `groups` | Filter the scanned records (see [Condition-System](./Condition-System.md)) |
| `property` | ObjectProperty of each record holding its entries. **With it:** entries are editable with write-back to their owner. **Without it:** each record contributes one read-only derived row |
| `entryConditions` | Filter individual entries inside each record's property |
| `addTemplate` | Template for new entries added to this source |
| `label` | Display name of the source (grouped headers) |
| `mapping` | Column → property remap: read `commercial` from the record when the column asks for `interlocuteur` |
| `defaults` | Fixed values per column (e.g. `type: "Action"`) |
| `rowClass` | CSS class for derived rows (default: `timeline-derived-row`) |

### Editable vs derived

- **Editable source** (`property` set): the entries are shown as regular editable rows; changes are written back to the record that owns them. New entries can be added to any listed record.
- **Derived source** (no `property`): each matching record contributes one read-only row — its own fields remapped through `mapping`/`defaults`. Useful for surfacing completed Actions inside a contact journal without duplicating data.

## Grouped display

When several records own entries for the same date, entries collapse into a group:

```yaml
groupDisplay: names    # clickable stacked names instead of a badge
groupOpenTab: "Suivie" # clicking a name opens that record on this tab
```

## Remarks

- The timeline is rendered inside a tabs item in most configurations (see [Display-Configuration](./Display-Configuration.md)).
- `mapping` and `defaults` only apply to derived rows; editable rows read the sub-properties directly.
- Write-back requires the record to expose `updatePropertyValue` (standard Classe instances do).
