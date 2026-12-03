package com.Guimero.GestionTotal;

import com.Guimero.GestionTotal.Exceptions.GlobalExceptionHandler;
import java.sql.SQLException;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataIntegrityViolationException;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class BusinessIntegrityErrorTest {
    @Test void knownUniqueAndForeignKeyFailuresReturnConflictWithoutDatabaseDiagnostics() {
        var handler=new GlobalExceptionHandler();
        for(int code:new int[]{1062,1451,1452}) {
            var result=handler.handleIntegrityConflict(new DataIntegrityViolationException("private outer diagnostic",new SQLException("private database value","23000",code)));
            assertEquals(409,result.getStatusCode().value());assertEquals(409,result.getBody().status());
            assertEquals("BUSINESS_CONFLICT",result.getBody().code());assertTrue(result.getBody().errors().isEmpty());
            assertFalse(result.getBody().message().contains("private"));
        }
        for(String state:new String[]{"23505","23503","23506"})assertEquals(409,handler.handleIntegrityConflict(
                new DataIntegrityViolationException("private",new SQLException("private",state,0))).getStatusCode().value());
    }
    @Test void unknownPersistenceFailuresRemainInternalErrorsWithoutLeakingDiagnostics() {
        var handler=new GlobalExceptionHandler();
        for(var exception:new DataIntegrityViolationException[]{new DataIntegrityViolationException("private"),
                new DataIntegrityViolationException("private",new SQLException("private","23000",1048)),
                new DataIntegrityViolationException("private",new SQLException("private",null,0)),
                new DataIntegrityViolationException("private",new SQLException("private","22001",1406))}) {
            var result=handler.handleIntegrityConflict(exception);assertEquals(500,result.getStatusCode().value());
            assertEquals("INTERNAL_ERROR",result.getBody().code());assertFalse(result.getBody().message().contains("private"));
        }
    }
}
