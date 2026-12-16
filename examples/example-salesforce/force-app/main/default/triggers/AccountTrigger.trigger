trigger AccountTrigger on Account (before update) {
    AccountService service = new AccountService();
    for (Account record : Trigger.new) {
        service.rename(record.Id, record.Name);
    }
}
