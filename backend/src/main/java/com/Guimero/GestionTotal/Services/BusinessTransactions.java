package com.Guimero.GestionTotal.Services;

import java.util.function.Supplier;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/** Starts business work only after the non-transactional admission boundary has returned. */
@Component
public class BusinessTransactions {
    private final TransactionTemplate template;
    public BusinessTransactions(PlatformTransactionManager manager) { template = new TransactionTemplate(manager); }
    public <T> T execute(Supplier<T> work) { return template.execute(status -> work.get()); }
}
