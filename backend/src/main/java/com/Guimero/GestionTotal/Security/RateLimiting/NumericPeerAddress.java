package com.Guimero.GestionTotal.Security.RateLimiting;

import java.net.InetAddress;
import java.net.UnknownHostException;
import java.util.ArrayList;
import java.util.List;

/** Literal byte parser. getByAddress does not perform name resolution; no getByName path exists. */
final class NumericPeerAddress {
    private NumericPeerAddress() { }

    static String normalize(String peer) {
        if (peer == null || peer.isEmpty()) return "unknown";
        String[] scoped = peer.split("%", -1);
        if (scoped.length > 2 || (scoped.length == 2 &&
                (!scoped[0].contains(":") || !scoped[1].matches("[0-9]+")))) return "unknown";
        String literal = scoped[0];
        byte[] bytes = literal.contains(":") ? ipv6(literal) : ipv4(literal);
        if (bytes == null) return "unknown";
        try { return InetAddress.getByAddress(bytes).getHostAddress(); }
        catch (UnknownHostException impossibleLength) { return "unknown"; }
    }

    private static byte[] ipv4(String value) {
        String[] parts = value.split("\\.", -1);
        if (parts.length != 4) return null;
        byte[] result = new byte[4];
        for (int i = 0; i < 4; i++) {
            if (!parts[i].matches("0|[1-9][0-9]{0,2}")) return null;
            int octet = Integer.parseInt(parts[i]);
            if (octet > 255) return null;
            result[i] = (byte) octet;
        }
        return result;
    }

    private static byte[] ipv6(String value) {
        String[] halves = value.split("::", -1);
        if (halves.length > 2) return null;
        List<Integer> left = groups(halves[0], halves.length == 1);
        List<Integer> right = halves.length == 2 ? groups(halves[1], true) : List.of();
        if (left == null || right == null) return null;
        int missing = 8 - left.size() - right.size();
        if ((halves.length == 1 && missing != 0) || (halves.length == 2 && missing < 1)) return null;
        byte[] bytes = new byte[16];
        int offset = 0;
        for (int group : left) { bytes[offset++] = (byte) (group >>> 8); bytes[offset++] = (byte) group; }
        offset += missing * 2;
        for (int group : right) { bytes[offset++] = (byte) (group >>> 8); bytes[offset++] = (byte) group; }
        return bytes;
    }

    private static List<Integer> groups(String side, boolean mayEndWithIpv4) {
        if (side.isEmpty()) return List.of();
        String[] parts = side.split(":", -1);
        List<Integer> result = new ArrayList<>();
        for (int i = 0; i < parts.length; i++) {
            if (parts[i].contains(".")) {
                if (!mayEndWithIpv4 || i != parts.length - 1) return null;
                byte[] v4 = ipv4(parts[i]);
                if (v4 == null) return null;
                result.add((v4[0] & 255) << 8 | (v4[1] & 255));
                result.add((v4[2] & 255) << 8 | (v4[3] & 255));
            } else {
                if (!parts[i].matches("[0-9a-fA-F]{1,4}")) return null;
                result.add(Integer.parseInt(parts[i], 16));
            }
        }
        return result;
    }
}
