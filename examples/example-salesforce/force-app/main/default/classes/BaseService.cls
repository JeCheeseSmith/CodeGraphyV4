public virtual class BaseService {
    protected void log(String message) {
        AuditLogger.record(message);
    }
}
