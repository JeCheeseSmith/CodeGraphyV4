public with sharing class AuditLogger {
    public static void record(String message) {
        System.debug(LoggingLevel.INFO, message);
    }
}
