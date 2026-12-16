public with sharing class ContactController {
    @AuraEnabled(cacheable=true)
    public static List<Contact> getContacts(Id accountId) {
        AuditLogger.record('Loading contacts for ' + accountId);
        return [SELECT Id, Name, Email FROM Contact WHERE AccountId = :accountId];
    }
}
