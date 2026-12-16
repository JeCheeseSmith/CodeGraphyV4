# Salesforce Example

Small Salesforce DX project for checking CodeGraphy's Apex and Lightning Web Components support. Enable `codegraphy.salesforce`, then index this folder.

Relationships run between Symbol Nodes (methods, classes, and the LWC component classes), so this example's Graph Scope turns on the class, interface, enum, method, and function Symbol Nodes. File Nodes can stay on or off.

Expected Relationships:

- Inheritance: `AccountService` inherits `BaseService` and implements `Auditable`
- Calls: `AccountService.rename` calls `AccountRepository.findById`, `BaseService.log` and `ContactController.getContacts` call `AuditLogger.record`, and `AccountTrigger` calls `AccountService.rename`
- References: `AccountService` references `AccountRepository`, and `AccountTrigger` references `AccountService`
- LWC to Apex: `ContactList` calls `ContactController.getContacts` through `@salesforce/apex/ContactController.getContacts`
- LWC imports: `ContactList` and `ContactCard` import `formatName` from `c/formatHelper`
- LWC templates: `ContactList` references `ContactCard` through `<c-contact-card>`
- `contactList.js` references its sibling `.html`, `.css`, and `.js-meta.xml` bundle files (file to file)
