package com.Guimero.GestionTotal.Exceptions;

public class EmailNotVerifiedException extends RuntimeException {

    public EmailNotVerifiedException() {
        super("La dirección de email todavía no fue confirmada");
    }
}
