# CodeGraphy Salesforce

Adds Salesforce Apex and Lightning Web Components (LWC) analysis to [CodeGraphy](https://marketplace.visualstudio.com/items?itemName=codegraphy.codegraphy).

- Package: [`@codegraphy-dev/plugin-salesforce`](https://www.npmjs.com/package/@codegraphy-dev/plugin-salesforce)
- Plugin API: [`@codegraphy-dev/plugin-api`](https://www.npmjs.com/package/@codegraphy-dev/plugin-api)

## Install

This package requires Node.js `^22.14.0 || >=23.6.0`. Node.js 20 is not supported.

Install `@codegraphy-dev/core` first if the `codegraphy` CLI is not already available.

```bash
npm i -g @codegraphy-dev/plugin-salesforce
codegraphy plugins register @codegraphy-dev/plugin-salesforce
codegraphy plugins enable @codegraphy-dev/plugin-salesforce
codegraphy index
```

## What It Provides

### Apex (`.cls`, `.trigger`)

Classes resolve by file name, so `AccountService.cls` is the class `AccountService`. Apex names are case-insensitive.

| Relationship | Evidence |
|---|---|
| `inherit` | `extends` on a class, or `extends` on an interface. Runs from the class to the base class |
| `implements` | `implements` on a class. Runs from the class to the interface |
| `call` | Method to method: `Util.format(...)` (static), `repo.load(...)` (a variable declared with a project class), and `helper()` or `this.helper()` in the same class |
| `reference` | `new Repo()` and type usage in fields, parameters, generics, and variables. Runs from the enclosing method or class |

Each Relationship starts at the method, class, or trigger that contains it and ends at the target method or class. This gives a call graph, an inheritance graph, and a reference graph. Turn on the class, interface, enum, and method Symbol Nodes in Graph Scope, plus the `call`, `inherit`, `implements`, and `reference` Edge Types.

Symbol Nodes cover classes, interfaces, enums, methods, constructors, and triggers. Triggers have their own `Apex Trigger` Node Type.

### Lightning Web Components (`lwc/<name>/`)

| Relationship | Evidence |
|---|---|
| `import` | `import { formatName } from 'c/formatHelper'` runs from the component class to that function. A default import runs to the component class |
| `import` | `import template from './alt.html'` and `./styles.css` inside the bundle |
| `call` | `import getContacts from '@salesforce/apex/ContactController.getContacts'` runs from the component class to the Apex method |
| `reference` | `<c-child-card>` in a template runs from the parent component class to the `childCard` class |
| `reference` | `<name>.js` to its sibling `.html`, `.css`, and `.js-meta.xml` bundle files |

LWC Relationships start at the component's class Symbol Node (`export default class ...`), so they stay visible when File Nodes are hidden. The bundle-file references remain file to file.

Only `.js` and `.html` files inside an `lwc/<name>/` folder are treated as LWC. Other JavaScript and HTML files are left to the rest of CodeGraphy.

## Limits

- Imports from managed-package namespaces (`ns/component`) and `@salesforce/schema`, `@salesforce/label`, and other metadata modules do not resolve to files.
- Aura components (`.cmp`), Flows, and object metadata are not analyzed.
- Calls are matched by name, not by type checking. Calls on method results (`a.b().c()`), inherited methods called without a qualifier, and standard-library classes are not linked. Overloaded methods link to the file when the name is not unique.
- A variable that shares a class name, ignoring case, can add a reference.
- LWC TypeScript (`.ts`) is not analyzed.

## More

- [Plugin guide](https://github.com/joesobo/CodeGraphyV4/blob/main/docs/PLUGINS.md)
- [Repository](https://github.com/joesobo/CodeGraphyV4/tree/main/packages/plugin-salesforce)
