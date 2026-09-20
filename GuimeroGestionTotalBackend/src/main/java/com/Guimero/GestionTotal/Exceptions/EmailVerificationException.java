package com.Guimero.GestionTotal.Exceptions;

public class EmailVerificationException extends RuntimeException {

    public EmailVerificationException() {
        super("El enlace de confirmación no es válido o ya venció");
    }
}
