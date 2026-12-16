public with sharing class AccountService extends BaseService implements Auditable {
    private final AccountRepository repository = new AccountRepository();

    public String describe() {
        return 'AccountService';
    }

    public void rename(Id accountId, String name) {
        Account record = repository.findById(accountId);
        record.Name = name;
        update record;
        log('Renamed ' + accountId);
    }
}
