public with sharing class AccountRepository {
    public Account findById(Id accountId) {
        return [SELECT Id, Name FROM Account WHERE Id = :accountId LIMIT 1];
    }
}
