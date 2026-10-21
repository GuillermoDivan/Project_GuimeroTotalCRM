package com.Guimero.GestionTotal.Observability;

import java.nio.file.Path;
import java.time.Clock;

/** Offline owner-only maintenance, exclusive against the live writer. Never prints file contents/paths. */
public final class OperationalLogMaintenance {
    public static void main(String[] args){
        int code=1;
        try{
            if(args.length!=2||!args[0].equals("purge")||Runtime.version().feature()!=21)throw new IllegalArgumentException();
            try(var files=new PrivateLogFiles(Path.of(args[1]),Clock.systemUTC(),false)){int count=files.purgedAtOpen()+files.purgeExpired();System.out.println("OPERATIONAL_LOG_PURGE deleted="+count);}
            code=0;
        }catch(Exception failure){System.err.println("OPERATIONAL_LOG_PURGE_UNAVAILABLE_OR_UNSAFE");}
        System.exit(code);
    }
}
